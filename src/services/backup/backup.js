// @ts-check
// Backup and restore of a whole profile as one `.nexus-backup` file.
//
// Format (version 1): a zip containing
//   nexus-backup.json        manifest: format, versions, profile, record counts per store
//   stores/<store>.json      [[key, value], …] encoded with serialize.js
//   blobs/<n>                raw binary content (files, images) referenced from the JSON
// With a password, the zip bytes are encrypted (AES-GCM, PBKDF2 600k) and wrapped in a small
// JSON envelope; nothing but the format name is readable without the password.
//
// Restore modes: 'replace' (wipe the profile's stores, then load — atomic) or 'merge' (add and
// overwrite records; records that would clash, e.g. a different file at the same path, are
// skipped and counted). Both are one transaction: a failure changes nothing. Stores unknown to this
// version are reported, not created. Migrations run on the next boot (the caller reloads), so old
// backups load into new versions.
//
// Paths in the data start with the home folder of the profile that made the backup. 'replace' takes
// its user name over (see `USERNAME_KEY`), 'merge' moves the paths to the home folder here.
import { decrypt, encrypt } from '../crypto.js';
import { decode, encode } from '../storage/serialize.js';
import { unzip } from './unzip.js';

export const BACKUP_FORMAT = 'nexus-backup';
const ENCRYPTED_FORMAT = 'nexus-backup-encrypted';
const FORMAT_VERSION = 1;
const MANIFEST = 'nexus-backup.json';
/** Never exported: transient or device-specific. */
const SKIP_STORES = new Set(['quarantine']);
const NODES = 'vfs-nodes';
const CONTENT = 'vfs-content';
/** Where the permissions service keeps what the user allowed, in the `kv` store. */
const PERMISSIONS_KEY = ['system:permissions', 'decisions'];
const AI_SCOPE = 'system:ai';
const XP_SCOPE = 'system:xp';
/** The user name of the restored data in the `kv` store; it goes before the one of the profile. */
export const USERNAME_KEY = ['system:profile-meta', 'username'];

/**
 * A backup without a password holds no AI API keys: the device key would be next to them in the file.
 * @param {[any, any][]} entries   of the `kv` store
 * @returns {[any, any][]}
 */
const withoutApiKeys = (entries) =>
  entries
    .filter(([key]) => !(key?.[0] === AI_SCOPE && key[1] === 'device_key'))
    .map(([key, record]) => {
      const profiles = key?.[0] === AI_SCOPE && record?.value?.profiles;
      if (!Array.isArray(profiles)) return [key, record];
      return [key, { ...record, value: { ...record.value, profiles: profiles.map((p) => ({ ...p, apiKey: '' })) } }];
    });

/**
 * Backed-up data with every path in the home folder `from` moved to `to`, also in object keys.
 * shortcut: paths in the middle of a text (and encoded ones, as in Code's history keys) stay as they are,
 * parse those formats here if a merge between two user names has to keep them.
 * @template T
 * @param {T} value @param {string} from @param {string} to
 * @returns {T}
 */
function moveHome(value, from, to) {
  /** @param {any} v @returns {any} */
  const move = (v) => {
    if (typeof v === 'string') {
      const start = v.startsWith('image:') ? 6 : 0; // the wallpaper setting
      const rest = v.startsWith(from, start) ? v.slice(start + from.length) : null;
      return rest === '' || rest?.[0] === '/' ? v.slice(0, start) + to + rest : v;
    }
    if (Array.isArray(v)) return v.map(move);
    if (v instanceof Map) return new Map([...v].map(move));
    if (v instanceof Set) return new Set([...v].map(move));
    if (v && Object.getPrototypeOf(v) === Object.prototype)
      return Object.fromEntries(Object.entries(v).map(([key, item]) => [move(key), move(item)]));
    return v;
  };
  return move(value);
}

/**
 * Merges backed-up VFS nodes into the local tree. Nodes point at their parent by id, and two
 * profiles give the same folder different ids, so the merge matches nodes by path and maps each
 * backup id to the local id: a folder that exists here keeps its local id, its incoming
 * children point at it, and local-only children stay in place. A new node keeps its backup id
 * unless that id is already in use here (a renamed or trashed node), then it gets a fresh one.
 * Content is stored under the node id, so it follows the same map.
 * @param {import('../storage/types.js').StoreOps} db
 * @param {[any, any][]} nodes
 * @param {[any, any][]} contents
 * @param {'keep' | 'overwrite'} conflictStrategy
 */
async function mergeVfs(db, nodes, contents, conflictStrategy) {
  /** @type {Map<string, any>} local nodes by path */
  const localByPath = new Map();
  /** @type {Set<string>} */
  const localIds = new Set();
  await db.iterate(NODES, undefined, (node) => {
    if (node && typeof node.path === 'string') localByPath.set(node.path, node);
    if (node?.id) localIds.add(node.id);
  });
  /** @type {Map<string, string>} backup id → local id, for nodes whose content is merged */
  const contentIds = new Map();
  /** @type {Map<string, string>} backup id → local id */
  const idMap = new Map();
  /**
   * Backup ids whose children have no place here: every file (older versions could leave nodes under one),
   * a folder where a local file is, and the contents of that folder.
   * @type {Set<string>}
   */
  const blocked = new Set(nodes.filter(([, node]) => node?.type === 'file').map(([, node]) => node.id));
  let merged = 0;
  let skipped = 0;
  // Parents before children, so every parent id is already mapped.
  const ordered = nodes
    .map(([, node]) => node)
    .filter((node) => node && typeof node.path === 'string')
    .sort((a, b) => depth(a.path) - depth(b.path));
  for (const node of ordered) {
    const local = localByPath.get(node.path);
    if (blocked.has(node.parent) || (local && local.type !== node.type)) {
      blocked.add(node.id);
      skipped++;
      continue;
    }
    const parent = node.parent == null ? node.parent : (idMap.get(node.parent) ?? node.parent);
    if (local) {
      idMap.set(node.id, local.id);
      if (conflictStrategy === 'keep') {
        skipped++;
        continue;
      }
      await db.put(NODES, { ...node, id: local.id, parent, name: local.name });
      contentIds.set(node.id, local.id);
      merged++;
      continue;
    }
    const id = localIds.has(node.id) ? crypto.randomUUID() : node.id;
    idMap.set(node.id, id);
    localIds.add(id);
    localByPath.set(node.path, { ...node, id }); // two homes in one backup can meet in the one here
    await db.put(NODES, { ...node, id, parent });
    contentIds.set(node.id, id);
    merged++;
  }
  let content = 0;
  for (const [key, value] of contents) {
    const id = contentIds.get(key);
    if (id === undefined) continue;
    await db.put(CONTENT, value, id);
    content++;
  }
  return { nodes: merged, content, skipped };
}

/** @param {string} path */
const depth = (path) => (path === '/' ? 0 : path.split('/').length - 1);

export class InvalidBackupError extends Error {
  name = 'InvalidBackupError';
  /** @param {string} message @param {'damaged' | 'newer'} [code] what the UI tells the user */
  constructor(message, code = 'damaged') {
    super(message);
    this.code = code;
  }
}

/**
 * @typedef {object} BackupManifest
 * @property {typeof BACKUP_FORMAT} format
 * @property {number} formatVersion
 * @property {string} nexusVersion
 * @property {string} createdAt            ISO date
 * @property {{ name: string, username: string, accent: string }} profile
 * @property {Record<string, number>} stores   record count per store
 * @property {number} blobs
 * @property {number} bytes                   uncompressed size of all stores + blobs
 * @property {boolean} [includesLog]           system log attached as log.json (diagnostics only)
 */

/**
 * @param {object} options
 * @param {import('../storage/types.js').Database} options.db   the profile database
 * @param {() => { name: string, username: string, accent: string }} options.profile
 * @param {string} options.nexusVersion
 * @param {{ iterations?: number }} [options.cryptoOptions]   lower only in tests
 * @param {() => Date} [options.now]
 * @param {() => unknown[]} [options.logEntries]  system log, attached only if the user asks
 */
export function createBackup({ db, profile, nexusVersion, cryptoOptions, now = () => new Date(), logEntries }) {
  const fflate = () => import('fflate');

  /**
   * @param {{ password?: string, includeLog?: boolean, onProgress?: (done: number, total: number) => void }} [options]
   * @returns {Promise<{ blob: Blob, filename: string, manifest: BackupManifest }>}
   */
  async function exportBackup({ password, includeLog = false, onProgress } = {}) {
    const { zipSync, strToU8 } = await fflate();
    /** @type {Record<string, Uint8Array>} */
    const files = {};
    /** @type {Record<string, number>} */
    const counts = {};
    let blobCount = 0;
    let bytes = 0;
    const put = (/** @type {Uint8Array} */ data) => {
      const ref = String(++blobCount);
      files[`blobs/${ref}`] = data;
      bytes += data.byteLength;
      return ref;
    };
    const stores = db.storeNames().filter((s) => !SKIP_STORES.has(s));
    // One transaction for all stores: a change during the export is either all in the backup or not.
    const snapshot = await db.transaction(stores, 'readonly', (tx) =>
      Promise.all(
        stores.map(async (store) => {
          /** @type {[unknown, unknown][]} */
          const entries = [];
          await tx.iterate(store, undefined, (value, _key, primaryKey) => void entries.push([primaryKey, value]));
          return entries;
        }),
      ),
    );
    for (const [i, store] of stores.entries()) {
      const entries =
        store === 'kv' && !password ? withoutApiKeys(/** @type {[any, any][]} */ (snapshot[i])) : snapshot[i];
      counts[store] = entries.length;
      const json = JSON.stringify(await encode(entries, { put }));
      bytes += json.length;
      files[`stores/${encodeURIComponent(store)}.json`] = strToU8(json);
      onProgress?.(i + 1, stores.length);
    }
    const p = profile();
    /** @type {BackupManifest} */
    const manifest = {
      format: BACKUP_FORMAT,
      formatVersion: FORMAT_VERSION,
      nexusVersion,
      createdAt: now().toISOString(),
      profile: { name: p.name, username: p.username, accent: p.accent },
      stores: counts,
      blobs: blobCount,
      bytes,
      ...(includeLog && logEntries ? { includesLog: true } : {}),
    };
    if (includeLog && logEntries) files['log.json'] = strToU8(JSON.stringify(logEntries()));
    files[MANIFEST] = strToU8(JSON.stringify(manifest, null, 2));
    // Binary content (images, audio) is usually compressed already: store it as-is.
    const zipped = zipSync(
      Object.fromEntries(
        Object.entries(files).map(([name, data]) => [name, name.startsWith('blobs/') ? [data, { level: 0 }] : data]),
      ),
    );
    const date = manifest.createdAt.slice(0, 10);
    const filename = `nexus-${p.username}-${date}.nexus-backup`;
    if (!password)
      return { blob: new Blob([/** @type {BlobPart} */ (zipped)], { type: 'application/zip' }), filename, manifest };
    const payload = await encrypt(zipped, password, cryptoOptions);
    const envelope = JSON.stringify({ format: ENCRYPTED_FORMAT, formatVersion: FORMAT_VERSION, payload });
    return { blob: new Blob([envelope], { type: 'application/json' }), filename, manifest };
  }

  /**
   * Reads a backup file. Throws InvalidBackupError, or WrongPasswordError for a wrong password.
   * @param {Blob} file
   * @param {string} [password]
   */
  async function open(file, password) {
    const { inflateSync, strFromU8 } = await fflate();
    /** @type {Uint8Array} */
    let bytes = new Uint8Array(await file.arrayBuffer());
    let encrypted = false;
    if (bytes[0] === 0x7b /* { */) {
      /** @type {any} */
      let envelope;
      try {
        envelope = JSON.parse(new TextDecoder().decode(bytes));
      } catch {
        throw new InvalidBackupError('This is not a Nexus backup file');
      }
      if (envelope?.format !== ENCRYPTED_FORMAT) throw new InvalidBackupError('This is not a Nexus backup file');
      encrypted = true;
      if (password === undefined) return { encrypted, needsPassword: true, manifest: null, files: null };
      bytes = await decrypt(envelope.payload, password);
    }
    /** @type {Record<string, Uint8Array>} */
    let files;
    try {
      files = unzip(bytes, (data) => inflateSync(data));
    } catch {
      throw new InvalidBackupError('The backup file is damaged or not a Nexus backup');
    }
    if (!files[MANIFEST]) throw new InvalidBackupError('The backup has no manifest');
    /** @type {BackupManifest} */
    const manifest = JSON.parse(strFromU8(files[MANIFEST]));
    if (manifest.format !== BACKUP_FORMAT) throw new InvalidBackupError('This is not a Nexus backup file');
    if (manifest.formatVersion > FORMAT_VERSION) {
      throw new InvalidBackupError(
        `This backup was made by a newer Nexus (format ${manifest.formatVersion}); update Nexus first`,
        'newer',
      );
    }
    return { encrypted, needsPassword: false, manifest, files };
  }

  /**
   * The records of a store as they go into this profile in a merge.
   * @param {[any, any][]} entries @param {string} store @param {BackupManifest} manifest
   */
  function forMerge(entries, store, manifest) {
    const from = `/home/${manifest.profile?.username}`;
    const to = `/home/${profile().username}`;
    // This profile keeps its own user name. The text of a file is never changed.
    const own = store === 'kv' ? entries.filter(([key]) => key?.[0] !== USERNAME_KEY[0]) : entries;
    return from === to || store === CONTENT ? own : moveHome(own, from, to);
  }

  return {
    export: exportBackup,

    /**
     * What's inside, without changing anything (for the import preview).
     * @param {Blob} file
     * @param {string} [password]
     * @returns {Promise<{ encrypted: boolean, needsPassword: boolean, manifest: BackupManifest | null, unknownStores: string[] }>}
     */
    async inspect(file, password) {
      const { encrypted, needsPassword, manifest } = await open(file, password);
      const known = new Set(db.storeNames());
      return {
        encrypted,
        needsPassword,
        manifest,
        unknownStores: manifest ? Object.keys(manifest.stores).filter((s) => !known.has(s)) : [],
      };
    },

    /**
     * Inspects merge conflicts against the current profile DB without modifying anything.
     * @param {Blob} file
     * @param {string} [password]
     */
    async inspectMerge(file, password) {
      const { needsPassword, manifest, files } = await open(file, password);
      if (needsPassword || !manifest || !files) {
        throw new InvalidBackupError('This backup is encrypted: enter its password');
      }
      const { strFromU8 } = await fflate();
      const get = (/** @type {string} */ ref) => files[`blobs/${ref}`] ?? new Uint8Array(0);
      const known = new Set(db.storeNames());
      const stores = Object.keys(manifest.stores).filter((s) => known.has(s) && !SKIP_STORES.has(s));

      /** @type {Map<string, any>} */
      const existingVfsByPath = new Map();
      if (known.has('vfs-nodes')) {
        await db.iterate('vfs-nodes', undefined, (val) => {
          if (val && typeof val === 'object' && typeof val.path === 'string') {
            existingVfsByPath.set(val.path, val);
          }
        });
      }

      /** @type {{ path: string, existingAt?: number, incomingAt?: number }[]} */
      const vfsConflicts = [];
      /** @type {Record<string, number>} */
      const byStore = {};
      let recordConflicts = 0;

      for (const store of stores) {
        const raw = files[`stores/${encodeURIComponent(store)}.json`];
        if (!raw) continue;
        const entries = forMerge(decode(JSON.parse(strFromU8(raw)), { get }), store, manifest);
        const inline = db.keyPathOf(store) !== null;
        const keyPath = db.keyPathOf(store);

        if (store === 'vfs-nodes') {
          for (const [, val] of entries) {
            if (!val || typeof val !== 'object' || typeof val.path !== 'string') continue;
            if (val.path === '/' || val.type === 'folder') continue;
            const prev = existingVfsByPath.get(val.path);
            if (prev) {
              vfsConflicts.push({
                path: val.path,
                existingAt: prev.modified ?? prev.created,
                incomingAt: val.modified ?? val.created,
              });
              byStore[store] = (byStore[store] ?? 0) + 1;
            }
          }
          continue;
        }

        for (const [key, val] of entries) {
          const lookupKey = inline && typeof keyPath === 'string' ? val?.[keyPath] : key;
          if (lookupKey === undefined) continue;
          const prev = await db.get(store, lookupKey);
          if (prev !== undefined) {
            recordConflicts++;
            byStore[store] = (byStore[store] ?? 0) + 1;
          }
        }
      }

      return {
        vfsConflicts,
        recordConflicts,
        byStore,
        totalConflicts: vfsConflicts.length + recordConflicts,
      };
    },

    /**
     * @param {Blob} file
     * @param {{ mode: 'replace' | 'merge', password?: string, conflictStrategy?: 'keep' | 'overwrite' }} options
     * @returns {Promise<{ restored: Record<string, number>, skipped: number, unknownStores: string[] }>}
     */
    async restore(file, { mode, password, conflictStrategy = 'keep' }) {
      const { needsPassword, manifest, files } = await open(file, password);
      if (needsPassword || !manifest || !files)
        throw new InvalidBackupError('This backup is encrypted: enter its password');
      const { strFromU8 } = await fflate();
      const get = (/** @type {string} */ ref) => {
        const data = files[`blobs/${ref}`];
        if (!data) throw new InvalidBackupError(`The backup is missing binary content #${ref}`);
        return data;
      };
      const known = new Set(db.storeNames());
      const stores = Object.keys(manifest.stores).filter((s) => known.has(s) && !SKIP_STORES.has(s));
      /** @type {Map<string, [any, any][]>} */
      const data = new Map();
      for (const store of stores) {
        const raw = files[`stores/${encodeURIComponent(store)}.json`];
        if (!raw) throw new InvalidBackupError(`The backup is missing the data of "${store}"`);
        data.set(store, decode(JSON.parse(strFromU8(raw)), { get }));
      }
      // A backup must not answer the permission questions of plugins for the user.
      const kvEntries = data.get('kv');
      if (kvEntries) {
        data.set(
          'kv',
          kvEntries.filter(([key]) => key?.[0] !== PERMISSIONS_KEY[0]),
        );
      }

      /** @type {Record<string, number>} */
      const restored = {};
      let skipped = 0;
      const targets = db.storeNames().filter((s) => !SKIP_STORES.has(s));
      if (mode === 'replace') {
        const username = manifest.profile?.username;
        const hasHome = data.get(NODES)?.some(([, node]) => node?.path === `/home/${username}`);
        await db.transaction(targets, 'readwrite', async (tx) => {
          for (const store of targets) await tx.clear(store);
          for (const [store, entries] of data) {
            const inline = db.keyPathOf(store) !== null;
            for (const [key, value] of entries) await tx.put(store, value, inline ? undefined : key);
            restored[store] = entries.length;
          }
          const [scope, key] = USERNAME_KEY;
          if (hasHome) await tx.put('kv', { scope, key, value: username });
        });
      } else {
        for (const [store, entries] of data) data.set(store, forMerge(entries, store, manifest));
        await db.transaction(targets, 'readwrite', async (tx) => {
          if (data.has(NODES)) {
            const vfs = await mergeVfs(tx, data.get(NODES) ?? [], data.get(CONTENT) ?? [], conflictStrategy);
            restored[NODES] = vfs.nodes;
            if (data.has(CONTENT)) restored[CONTENT] = vfs.content;
            skipped += vfs.skipped;
          }
          /** Apps with another password here than in the backup. @type {Set<string>} */
          const locked = new Set();
          for (const [store, entries] of data) {
            for (const [, value] of entries) {
              const theirs = value?.passwordHash;
              const ours = theirs && (await tx.get(store, value.id))?.passwordHash;
              if (ours && JSON.stringify(ours) !== JSON.stringify(theirs)) locked.add(store.split('/')[0]);
            }
          }
          const isRepaired = kvEntries?.some(([key]) => key[0] === XP_SCOPE && key[1] === 'bestScoreRepaired');
          const hasApiKeys = kvEntries?.some(([key]) => key[0] === AI_SCOPE && key[1] === 'device_key');
          /** Records that a merge never overwrites: nobody could read the ones here again. */
          const isOurs = (/** @type {string} */ store, /** @type {any} */ key, /** @type {any} */ value) =>
            (locked.has(store.split('/')[0]) && (value.passwordHash || value.encryptedPayload)) ||
            (store === 'kv' && key[0] === AI_SCOPE && !hasApiKeys);
          // The backup may replace a plugin: the new one must not get the permissions of the old one.
          if (kvEntries && conflictStrategy === 'overwrite') await tx.delete('kv', PERMISSIONS_KEY);
          for (const [store, entries] of data) {
            if (store === NODES || store === CONTENT) continue;
            restored[store] = 0;
            const keyPath = db.keyPathOf(store);
            const inline = keyPath !== null;
            for (const [key, value] of entries) {
              if (conflictStrategy === 'keep' || isOurs(store, key, value)) {
                const lookupKey = inline && typeof keyPath === 'string' ? value?.[keyPath] : key;
                if (lookupKey !== undefined && (await tx.get(store, lookupKey)) !== undefined) {
                  skipped++;
                  continue;
                }
              }
              await tx.put(store, value, inline ? undefined : key);
              restored[store]++;
              // Statistics from before repair-best-scores.js: the next start must repair them.
              if (store === 'kv' && key[0] === XP_SCOPE && key[1] === 'stats' && !isRepaired)
                await tx.delete('kv', [XP_SCOPE, 'bestScoreRepaired']);
            }
          }
        });
      }
      return { restored, skipped, unknownStores: Object.keys(manifest.stores).filter((s) => !known.has(s)) };
    },
  };
}

/** @typedef {ReturnType<typeof createBackup>} Backup */
