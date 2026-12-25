// @ts-check
// Shared by the apps that open and save files (Write, Whiteboard, Mind Map, Paint, Edit, Code, …).

/**
 * Checks the JSON of a document file and returns it. The apps' parsers turn anything they cannot
 * read into a blank document, and the next save would then wipe the file: so a damaged or foreign
 * file must throw here first. An empty file counts as a new document.
 * @param {string} text
 * @param {string} key  a property every document of the app has
 */
export function checkDocument(text, key) {
  if (text.trim() && (JSON.parse(text)?.[key] ?? null) === null) throw new Error(`Not a document: "${key}" is missing`);
  return text;
}

/**
 * The text of a file, or null if its bytes are not UTF-8: such text would be damaged by the next save.
 * @param {Blob} blob
 */
export async function readUtf8(blob) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(await blob.arrayBuffer());
  } catch {
    return null;
  }
}

/** The text of a file; one that is not UTF-8 is read as an old Windows file. @param {Blob} blob */
export async function readAnyText(blob) {
  return (await readUtf8(blob)) ?? new TextDecoder('windows-1252').decode(await blob.arrayBuffer());
}

/** Tells two versions of a file apart, short enough for the session. @param {Blob} blob */
async function markOf(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let hash = 0x811c9dc5; // FNV-1a: Web Crypto is missing on plain http
  // An index, not for…of: that takes eight times as long, and every save reads the file several times.
  for (let i = 0; i < bytes.length; i++) hash = Math.imul(hash ^ bytes[i], 0x01000193);
  return `${bytes.length}:${hash >>> 0}`;
}

/**
 * Keeps the window of a document and its file together: the window follows a rename (also of a folder
 * above the file), an unchanged document follows a change by another window, a document whose file was
 * deleted or can no longer be opened counts as unsaved, and `write` asks before it replaces the change of
 * another window.
 * @param {any} ctx  the app's context
 * @param {object} doc
 * @param {() => string | null} doc.path
 * @param {() => boolean} doc.isDirty
 * @param {(name: string) => string} doc.askReplace  the question before the change of another window is replaced
 * @param {(path: string) => void} doc.moved
 * @param {() => void} doc.removed  the document is in no file now
 * @param {(path: string) => unknown} doc.reload  resolves to false if the new version cannot be opened
 * @param {{ path?: string | null, fileMark?: string } | null} [doc.restored]  the saved state of the window
 */
export function followFile(ctx, doc) {
  /** What the files had when this window last read or wrote them: path → mark. @type {Map<string, string>} */
  const known = new Map();
  if (doc.restored?.path && doc.restored.fileMark) known.set(doc.restored.path, doc.restored.fileMark);
  const readBlob = (/** @type {string} */ path) => ctx.fs.readFile(path, { as: 'blob' });
  let changes = 0;
  /** The reloads run one after the other: a slow one must not end after a newer one. @type {Promise<unknown>} */
  let reloading = Promise.resolve();
  /** The file during a reload, which ends with the old path as a saved document. @type {{ from: string, path: string, gone: boolean, typed: boolean, giveUp: () => void } | null} */
  let during = null;
  /** The version that `mayWrite` allows to replace. @type {{ path: string, modified: number } | null} */
  let allowed = null;
  /** The running write. The apps count the document as saved during it. @type {Promise<unknown>} */
  let writing = Promise.resolve();
  /** False: the window got another document during the reload. */
  const sameFile = (/** @type {{ from: string, path: string }} */ { from, path }) =>
    [from, path].includes(doc.path() ?? '');
  /** Ends the reload of `path` when the user has typed since it began: the text stays, and the next save asks. */
  const keepTyped = (/** @type {string} */ path) => {
    // A deletion makes the document unsaved too.
    if (during?.from !== path || !(during.gone ? during.typed : doc.isDirty())) return undefined;
    during.giveUp();
    return new Promise(() => {}); // the app's reload goes no further
  };

  const stop = ctx.fs.watch(
    '/',
    async (/** @type {any} */ change) => {
      const reloaded = during && sameFile(during) ? during : null;
      const path = reloaded?.path ?? doc.path();
      const from = change.oldPath ?? change.path;
      if (!path || (path !== from && !path.startsWith(`${from}/`))) return;
      if (change.type === 'moved') {
        const to = change.path + path.slice(from.length);
        const mark = known.get(path);
        if (mark) known.set(to, mark);
        doc.moved(to);
        if (reloaded) reloaded.path = to;
      } else if (change.type === 'trashed' || change.type === 'deleted') {
        if (reloaded && !reloaded.gone) [reloaded.gone, reloaded.typed] = [true, doc.isDirty()];
        doc.removed();
      } else if (change.type === 'modified' && path === from && !doc.isDirty()) {
        const change = ++changes;
        const reload = reloading.then(async () => {
          await writing; // if it fails, the document is unsaved again
          const path = doc.path(); // it may have moved during the reload before
          if (!path || change !== changes) return; // the newer change reloads
          const mark = await readBlob(path).then(markOf, () => null);
          if (!mark || mark === known.get(path) || path !== doc.path() || doc.isDirty()) return;
          let giveUp = () => {};
          const typed = new Promise((resolve) => (giveUp = () => resolve(true)));
          const now = (during = { from: path, path, gone: false, typed: false, giveUp });
          try {
            if ((await Promise.race([doc.reload(path), typed])) === false && change === changes) now.gone = true;
          } finally {
            during = null;
            if (sameFile(now)) {
              if (now.path !== path) {
                known.set(now.path, /** @type {string} */ (known.get(path)));
                doc.moved(now.path);
              }
              if (now.gone) doc.removed();
            }
          }
        });
        reloading = reload.catch(() => {});
        await reload;
      }
    },
    { recursive: true },
  );

  return {
    /** Ends the following before the app's window closes. */
    stop,
    /** `fileMark` of the saved state: a restored unsaved document still knows which version it is based on. */
    mark: () => known.get(doc.path() ?? ''),
    /**
     * Reads a file that is no UTF-8 text. The version is remembered only when `accept` does not throw: `write`
     * must ask before it replaces one that the app could not open.
     * @template [T=Blob]
     * @param {string} path
     * @param {(blob: Blob) => T | Promise<T>} [accept]  makes the document
     * @returns {Promise<T>}
     */
    async readBytes(path, accept = (blob) => /** @type {any} */ (blob)) {
      const blob = await readBlob(path);
      const mark = await markOf(blob);
      await keepTyped(path);
      const accepted = await accept(blob);
      known.set(path, mark);
      return accepted;
    },
    /**
     * `readBytes` for text. Throws if it is not UTF-8.
     * @template [T=string]
     * @param {string} path
     * @param {(text: string) => T | Promise<T>} [accept]
     * @returns {Promise<T>}
     */
    read(path, accept = (text) => /** @type {any} */ (text)) {
      return this.readBytes(path, async (blob) => {
        const text = await readUtf8(blob);
        if (text === null) throw new Error('Not UTF-8 text');
        await keepTyped(path);
        return accept(text);
      });
    },
    /** False: another window changed the file and the user wants to keep that. @param {string} path */
    async mayWrite(path) {
      allowed = null;
      const mark = path === doc.path() && known.get(path); // the Save dialog has asked about another file
      if (!mark) return true;
      let node, changed;
      do {
        node = await ctx.fs.stat(path);
        if (!node) return true; // deleted: nothing to replace
        changed = (await markOf(await readBlob(path))) !== mark;
      } while ((await ctx.fs.stat(path))?.modified !== node.modified); // saved in between: `write` would ask again
      if (changed && !(await ctx.dialog.confirm(doc.askReplace(path.split('/').pop() ?? '')))) return false;
      allowed = { path, modified: node.modified };
      return true;
    },
    /**
     * Throws if the file could not be written, or if another window saved it after `mayWrite` and the user wants
     * to keep that.
     * @param {string} path
     * @param {string | Blob} data
     * @param {object} [options]  those of `ctx.fs.writeFile`
     */
    async write(path, data, options) {
      const run = async () => {
        const mark = await markOf(new Blob([data]));
        for (;;) {
          const before = known.get(path);
          const ifModified = allowed?.path === path ? allowed.modified : undefined;
          known.set(path, mark); // first: the change is announced during the write
          try {
            return await ctx.fs.writeFile(path, data, { ...options, ifModified });
          } catch (error) {
            if (before) known.set(path, before);
            else known.delete(path);
            if (/** @type {any} */ (error).code !== 'ECHANGED' || !(await this.mayWrite(path))) throw error;
          }
        }
      };
      const write = run();
      writing = write.catch(() => {});
      await write;
    },
  };
}
