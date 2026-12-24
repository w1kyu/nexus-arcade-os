// @ts-check
// File operations of the Explorer. Each returns an `Undo` step (or null when nothing changed),
// so the last operation can be reverted with Ctrl+Z. Permanent deletes cannot be undone and
// are confirmed by the caller.

/**
 * @typedef {object} Fs  the part of ctx.fs used here
 * @property {(path: string) => Promise<any>} stat
 * @property {(path: string, options?: { folder?: boolean }) => Promise<string>} uniquePath
 * @property {(path: string, options?: object) => Promise<any>} mkdir
 * @property {(path: string, data: any, options?: object) => Promise<any>} writeFile
 * @property {(path: string, name: string) => Promise<any>} rename
 * @property {(from: string, to: string) => Promise<any>} move
 * @property {(from: string, to: string) => Promise<any>} copy
 * @property {(path: string) => Promise<any>} trash
 * @property {(path: string) => Promise<any>} restore
 * @property {(path: string) => Promise<void>} deletePermanently
 */

/** @typedef {{ kind: string, count: number, run: () => Promise<Failure[] | void> }} Undo  `run` resolves to what stayed */
/** @typedef {{ path: string, error: Error }} Failure */

const baseName = (/** @type {string} */ p) => p.slice(p.lastIndexOf('/') + 1);
const join = (/** @type {string} */ dir, /** @type {string} */ name) => (dir === '/' ? `/${name}` : `${dir}/${name}`);
const parent = (/** @type {string} */ p) => p.slice(0, p.lastIndexOf('/')) || '/';

/**
 * Runs `fn` for each path, collecting failures instead of stopping at the first one.
 * @template T
 * @param {string[]} paths
 * @param {(path: string) => Promise<T>} fn
 */
async function each(paths, fn) {
  /** @type {T[]} */
  const done = [];
  /** @type {Failure[]} */
  const failed = [];
  for (const path of paths) {
    try {
      done.push(await fn(path));
    } catch (error) {
      failed.push({ path, error: /** @type {Error} */ (error) });
    }
  }
  return { done, failed };
}

/**
 * Like `each`, but an item goes with a chosen folder around it (search results can hold both). It gets
 * its own turn only when that folder failed.
 * @template T
 * @param {string[]} paths
 * @param {(path: string) => Promise<T>} fn
 */
async function eachTree(paths, fn) {
  const depth = (/** @type {string} */ path) => path.split('/').length;
  /** @type {Set<string>} */
  const gone = new Set();
  /** @type {T[]} */
  const done = [];
  const { failed } = await each(
    [...paths].sort((a, b) => depth(a) - depth(b)),
    async (path) => {
      for (let dir = parent(path); dir !== '/'; dir = parent(dir)) if (gone.has(dir)) return;
      done.push(await fn(path));
      gone.add(path);
    },
  );
  return { done, failed };
}

/**
 * Creates "New folder" / "New file.txt" (with " (2)" when taken).
 * @param {Fs} fs
 * @param {string} dir
 * @param {string} name
 * @param {'folder' | 'file'} kind
 */
export async function createNew(fs, dir, name, kind) {
  const { path } =
    kind === 'folder'
      ? await fs.mkdir(await fs.uniquePath(join(dir, name), { folder: true }))
      : await fs.writeFile(join(dir, name), '', { unique: true });
  // To the trash, not for good: the item may have been filled since.
  /** @type {Undo} */
  const undo = { kind: 'create', count: 1, run: async () => void (await fs.trash(path)) };
  return { path, undo };
}

/**
 * @param {Fs} fs
 * @param {string} path
 * @param {string} name
 */
export async function rename(fs, path, name) {
  const oldName = baseName(path);
  if (name === oldName) return { path, undo: null };
  const node = await fs.rename(path, name);
  /** @type {Undo} */
  const undo = { kind: 'rename', count: 1, run: async () => void (await fs.rename(node.path, oldName)) };
  return { path: /** @type {string} */ (node.path), undo };
}

/**
 * Copies or moves items into `dest`. Copies of an item into its own folder get " (2)".
 * Moving an item onto itself (same folder) does nothing.
 * @param {Fs} fs
 * @param {string[]} paths
 * @param {string} dest
 * @param {'copy' | 'move'} mode
 */
export async function transfer(fs, paths, dest, mode) {
  /** @type {Map<string, string>} new path → old path */
  const moved = new Map();
  const { failed } = await (mode === 'move' ? eachTree : each)(paths, async (from) => {
    if (mode === 'move' && parent(from) === dest) return;
    const folder = (await fs.stat(from))?.type === 'folder';
    const to = await fs.uniquePath(join(dest, baseName(from)), { folder });
    if (mode === 'move') await fs.move(from, to);
    else await fs.copy(from, to);
    moved.set(to, from);
  });
  /** @type {Undo | null} */
  const undo = moved.size
    ? {
        kind: mode,
        count: moved.size,
        run: async () => {
          const undone = await each([...moved.keys()].reverse(), (to) =>
            // A copy goes to the trash: it may have been edited since.
            mode === 'move' ? fs.move(to, /** @type {string} */ (moved.get(to))) : fs.trash(to),
          );
          return undone.failed;
        },
      }
    : null;
  return { paths: [...moved.keys()], failed, undo };
}

/**
 * Moves items to the trash.
 * @param {Fs} fs
 * @param {string[]} paths
 */
export async function trash(fs, paths) {
  const { done, failed } = await eachTree(paths, (p) => fs.trash(p));
  /** @type {Undo | null} */
  const undo = done.length
    ? {
        kind: 'trash',
        count: done.length,
        run: async () =>
          (
            await each(
              done.map((n) => n.path),
              (p) => fs.restore(p),
            )
          ).failed,
      }
    : null;
  return { failed, undo };
}

/**
 * Restores trashed items to where they came from.
 * @param {Fs} fs
 * @param {string[]} trashedPaths
 */
export async function restore(fs, trashedPaths) {
  const { done, failed } = await each(trashedPaths, (p) => fs.restore(p));
  /** @type {Undo | null} */
  const undo = done.length
    ? {
        kind: 'restore',
        count: done.length,
        run: async () =>
          (
            await each(
              done.map((n) => n.path),
              (p) => fs.trash(p),
            )
          ).failed,
      }
    : null;
  return { paths: done.map((n) => /** @type {string} */ (n.path)), failed, undo };
}

/**
 * Deletes for good (no undo).
 * @param {Fs} fs
 * @param {string[]} paths
 */
export async function deleteForever(fs, paths) {
  const { failed } = await eachTree(paths, (p) => fs.deletePermanently(p));
  return { failed };
}
