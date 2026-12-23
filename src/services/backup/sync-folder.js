// @ts-check
// File System Access API Sync Folder mirror (Chromium) with honest fallback on Firefox/Safari.
// Mirrors the user's VFS home directory with a chosen local folder and detects two-way conflicts.

const SYNC_STATE_FILE = '.nexus-sync-state.json';

/**
 * Checks whether File System Access API directory picking is available.
 * @param {any} [win]
 */
export function isSyncFolderSupported(win = globalThis.window) {
  return Boolean(win && typeof win.showDirectoryPicker === 'function');
}

/**
 * @param {any} rootDirHandle
 * @param {string} relPath
 * @param {boolean} [create]
 */
async function resolveFileHandle(rootDirHandle, relPath, create = false) {
  const parts = relPath.split('/').filter(Boolean);
  const name = parts.pop();
  if (!name) throw new Error('Invalid relative path');
  let dir = rootDirHandle;
  for (const part of parts) {
    dir = await dir.getDirectoryHandle(part, { create });
  }
  return dir.getFileHandle(name, { create });
}

/**
 * Deletes one file from the folder; a file that is already gone is fine.
 * @param {any} rootDirHandle
 * @param {string} relPath
 */
async function removeFile(rootDirHandle, relPath) {
  const parts = relPath.split('/').filter(Boolean);
  const name = /** @type {string} */ (parts.pop());
  try {
    let dir = rootDirHandle;
    for (const part of parts) dir = await dir.getDirectoryHandle(part);
    await dir.removeEntry(name);
  } catch (error) {
    if (/** @type {Error} */ (error)?.name !== 'NotFoundError') throw error;
  }
}

/**
 * Recursively lists files in a FileSystemDirectoryHandle. It skips the sync metadata, .DS_Store
 * and top-level dot entries: the VFS side skips those too, or a pulled dotfile would look
 * deleted in the VFS on the next sync.
 * @param {any} dirHandle
 * @param {string} [prefix]
 * @param {Map<string, unknown>} [unreadable] gets the files and subfolders that cannot be read
 * @returns {Promise<Map<string, { handle: any, lastModified: number, size: number }>>}
 */
export async function scanDirectoryHandle(dirHandle, prefix = '', unreadable = new Map()) {
  /** @type {Map<string, { handle: any, lastModified: number, size: number }>} */
  const out = new Map();
  for await (const [name, entry] of dirHandle.entries()) {
    if (name === SYNC_STATE_FILE || name === '.DS_Store' || (!prefix && name.startsWith('.'))) continue;
    const rel = prefix ? `${prefix}/${name}` : name;
    try {
      if (entry.kind === 'directory') {
        const sub = await scanDirectoryHandle(entry, rel, unreadable);
        for (const [k, v] of sub) out.set(k, v);
      } else if (entry.kind === 'file') {
        const file = await entry.getFile();
        out.set(rel, { handle: entry, lastModified: file.lastModified ?? 0, size: file.size ?? 0 });
      }
    } catch (error) {
      unreadable.set(rel, error);
    }
  }
  return out;
}

/**
 * True if the disk takes "Note.md" and "note.md" for the same file (macOS and Windows).
 * @param {any} dirHandle
 */
async function ignoresCase(dirHandle) {
  try {
    await dirHandle.getFileHandle(SYNC_STATE_FILE, { create: true });
    await dirHandle.getFileHandle(SYNC_STATE_FILE.toUpperCase());
    return true;
  } catch {
    return false;
  }
}

/** @param {any} dirHandle */
async function readSyncState(dirHandle) {
  try {
    const fh = await dirHandle.getFileHandle(SYNC_STATE_FILE);
    const file = await fh.getFile();
    const parsed = JSON.parse(await file.text());
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

/** @param {any} dirHandle @param {Record<string, unknown>} state */
async function writeSyncState(dirHandle, state) {
  try {
    const fh = await dirHandle.getFileHandle(SYNC_STATE_FILE, { create: true });
    const w = await fh.createWritable();
    await w.write(JSON.stringify(state, null, 2));
    await w.close();
  } catch {
    // Ignore if folder became read-only
  }
}

/**
 * Creates a Sync Folder service mirroring `vfs.home` to a chosen local directory.
 * @param {object} deps
 * @param {import('../vfs/vfs.js').Vfs} deps.vfs
 * @param {() => Promise<any>} [deps.pickDirectory]
 */
export function createSyncFolder({ vfs, pickDirectory }) {
  /** @type {any} */
  let currentHandle = null;
  /** @type {{ at: number, folderName: string, pushed: number, pulled: number, deleted: number, conflicts: { path: string, vfsModified: number, diskModified: number }[], failed: { path: string, error: string | null }[] } | null} */
  let lastSummary = null;

  const pick =
    pickDirectory ??
    (async () => {
      if (!isSyncFolderSupported()) {
        throw new Error('File System Access API is not supported in this browser.');
      }
      return /** @type {any} */ (window).showDirectoryPicker({ mode: 'readwrite' });
    });

  return {
    get supported() {
      return isSyncFolderSupported() || typeof pickDirectory === 'function';
    },
    get connected() {
      return currentHandle !== null;
    },
    get folderName() {
      return currentHandle?.name ?? null;
    },
    get lastSummary() {
      return lastSummary;
    },

    async chooseFolder() {
      currentHandle = await pick();
      return { name: String(currentHandle?.name ?? 'Sync Folder') };
    },

    disconnect() {
      currentHandle = null;
      lastSummary = null;
    },

    /**
     * Synchronizes VFS `vfs.home` with the connected folder. A file that cannot be synced does not
     * stop the others; it is listed in `failed` (error null: the disk cannot hold it next to a file
     * whose name differs only in case).
     * @param {{ conflictStrategy?: 'skip' | 'keep-local' | 'keep-remote' | 'newest', dirHandle?: any }} [options]
     */
    async sync({ conflictStrategy = 'skip', dirHandle } = {}) {
      const target = dirHandle ?? currentHandle;
      if (!target) throw new Error('No sync folder selected.');
      currentHandle = target;

      const base = vfs.home.endsWith('/') ? vfs.home : `${vfs.home}/`;
      // The state file lives in the folder, so another profile or browser may have written it.
      // Only state written by this VFS (same home folder id) proves a delete or an unchanged
      // side; a state file from before owners were recorded still counts for changes only.
      const owner = (await vfs.stat(vfs.home))?.id ?? null;
      const saved = await readSyncState(target);
      const sameOwner = owner !== null && saved.owner === owner;
      const legacy = !('owner' in saved) && !('files' in saved);
      const foldCase = await ignoresCase(target);
      const keyOf = (/** @type {string} */ rel) => (foldCase ? rel.toLowerCase() : rel);
      const prevFiles = Object.entries(sameOwner ? (saved.files ?? {}) : legacy ? saved : {});
      const prevState = new Map(prevFiles.map(([rel, prev]) => [keyOf(rel), prev]));
      const nextState = /** @type {Record<string, { vfsModified: number, diskModified: number, size: number }>} */ ({});

      /** @type {{ path: string, error: string | null }[]} */
      const failed = [];
      const fail = (/** @type {string} */ path, /** @type {any} */ error) =>
        failed.push({ path, error: String(error?.message || error) });
      /** @type {Map<string, unknown>} */
      const unreadable = new Map();
      const onDisk = await scanDirectoryHandle(target, '', unreadable);
      for (const [rel, error] of unreadable) fail(`${base}${rel}`, error);
      const unreadableKeys = [...unreadable.keys()].map(keyOf);
      // What cannot be read is not gone: leave it alone on both sides.
      const isUnreadable = (/** @type {string} */ key) =>
        unreadableKeys.some((k) => key === k || key.startsWith(`${k}/`));
      for (const [rel, prev] of prevFiles) if (isUnreadable(keyOf(rel))) nextState[rel] = prev;

      /** @type {Map<string, { path: string, modifiedAt: number, size: number }>} */
      const inVfs = new Map();
      const nodes = await vfs.walk(vfs.home);
      for (const n of nodes) {
        if (n.type !== 'file') continue;
        if (!n.path.startsWith(base)) continue;
        const rel = n.path.slice(base.length);
        if (!rel || rel.startsWith('.')) continue;
        inVfs.set(rel, { path: n.path, modifiedAt: n.modified ?? n.created ?? 0, size: n.size ?? 0 });
      }

      /**
       * Two names of one side can be the same file for the disk. Only one takes part: the one that is
       * spelled as on the other side.
       * @template T
       * @param {Map<string, T>} files
       * @param {Map<string, unknown>} otherSide
       * @returns {Map<string, T & { rel: string }>}
       */
      function byKey(files, otherSide) {
        const out = new Map();
        for (const [rel, file] of files) {
          const key = keyOf(rel);
          const same = out.get(key);
          const wins = !same || otherSide.has(rel);
          if (same) failed.push({ path: `${base}${wins ? same.rel : rel}`, error: null });
          if (wins) out.set(key, { ...file, rel });
        }
        return out;
      }
      const vfsFiles = byKey(inVfs, onDisk);
      const diskFiles = byKey(onDisk, inVfs);

      let pushed = 0;
      let pulled = 0;
      let deleted = 0;
      /** @type {{ path: string, vfsModified: number, diskModified: number }[]} */
      const conflicts = [];

      /** @param {string} rel @param {{ path: string, modifiedAt: number, size: number }} vf */
      async function pushFile(rel, vf) {
        const bytes = await /** @type {Blob} */ (await vfs.readFile(vf.path, { as: 'blob' })).arrayBuffer();
        const fh = await resolveFileHandle(target, rel, true);
        /** @type {any} */
        let w;
        try {
          w = await fh.createWritable();
          await w.write(bytes);
          await w.close();
        } catch (error) {
          await w?.abort().catch(() => {});
          // The empty file made above would replace the real one at the next sync.
          const isNew = !diskFiles.has(keyOf(rel)) && (await fh.getFile().catch(() => null))?.size === 0;
          if (isNew) await removeFile(target, rel).catch(() => {});
          throw error;
        }
        const fresh = await fh.getFile();
        nextState[rel] = {
          vfsModified: vf.modifiedAt,
          diskModified: fresh.lastModified ?? Date.now(),
          size: fresh.size ?? vf.size,
        };
        pushed++;
      }

      /**
       * @param {string} rel
       * @param {{ handle: any, lastModified: number, size: number }} df
       * @param {string} [targetPath] the file in the VFS, its name can be spelled differently
       */
      async function pullFile(rel, df, targetPath = `${base}${rel}`) {
        const file = await df.handle.getFile();
        const bytes = new Uint8Array(await file.arrayBuffer());
        const parent = targetPath.slice(0, targetPath.lastIndexOf('/'));
        if (parent && !(await vfs.exists(parent))) await vfs.mkdir(parent, { recursive: true });
        await vfs.writeFile(targetPath, bytes);
        const st = await vfs.stat(targetPath);
        nextState[rel] = {
          vfsModified: st?.modified ?? Date.now(),
          diskModified: df.lastModified,
          size: bytes.byteLength,
        };
        pulled++;
      }

      /** @param {string} key */
      async function syncFile(key) {
        const vf = vfsFiles.get(key);
        const df = diskFiles.get(key);
        const prev = prevState.get(key);
        const rel = /** @type {string} */ (df?.rel ?? vf?.rel);

        // A file on one side only is new there, or was deleted on the other side since the
        // last sync (it has a state entry). A delete wins unless the file changed since then.
        if (vf && !df) {
          if (sameOwner && prev && vf.modifiedAt === prev.vfsModified && vf.size === prev.size) {
            await vfs.trash(vf.path);
            deleted++;
          } else {
            await pushFile(rel, vf);
          }
          return;
        }
        if (!vf && df) {
          if (sameOwner && prev && df.lastModified === prev.diskModified && df.size === prev.size) {
            await removeFile(target, rel);
            deleted++;
          } else {
            await pullFile(rel, df);
          }
          return;
        }
        if (!vf || !df) return;

        const vfsChanged = !prev || vf.modifiedAt !== prev.vfsModified || vf.size !== prev.size;
        const diskChanged = !prev || df.lastModified !== prev.diskModified || df.size !== prev.size;

        if (!vfsChanged && !diskChanged) {
          nextState[rel] = prev;
          return;
        }
        if (vfsChanged && !diskChanged) {
          await pushFile(rel, vf);
          return;
        }
        if (!vfsChanged && diskChanged) {
          await pullFile(rel, df, vf.path);
          return;
        }

        // Both sides changed (or initial sync with different files on both sides)
        if (vf.size === df.size && Math.abs(vf.modifiedAt - df.lastModified) < 2000) {
          nextState[rel] = { vfsModified: vf.modifiedAt, diskModified: df.lastModified, size: vf.size };
          return;
        }

        if (conflictStrategy === 'keep-local' || (conflictStrategy === 'newest' && vf.modifiedAt >= df.lastModified)) {
          await pushFile(rel, vf);
        } else if (
          conflictStrategy === 'keep-remote' ||
          (conflictStrategy === 'newest' && df.lastModified > vf.modifiedAt)
        ) {
          await pullFile(rel, df, vf.path);
        } else {
          conflicts.push({ path: vf.path, vfsModified: vf.modifiedAt, diskModified: df.lastModified });
          if (prev) nextState[rel] = prev;
        }
      }

      for (const key of new Set([...vfsFiles.keys(), ...diskFiles.keys()])) {
        if (isUnreadable(key)) continue;
        try {
          await syncFile(key);
        } catch (error) {
          const rel = /** @type {string} */ ((diskFiles.get(key) ?? vfsFiles.get(key))?.rel);
          fail(vfsFiles.get(key)?.path ?? `${base}${rel}`, error);
          const prev = prevState.get(key);
          if (prev) nextState[rel] = prev;
        }
      }

      await writeSyncState(target, { owner, files: nextState });
      lastSummary = {
        at: Date.now(),
        folderName: String(target.name ?? 'Sync Folder'),
        pushed,
        pulled,
        deleted,
        conflicts,
        failed,
      };
      return lastSummary;
    },
  };
}
