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

/**
 * Keeps the window of a document and its file together: the window follows a rename (also of a folder
 * above the file), an unchanged document follows a change by another window, a document whose file was
 * deleted counts as unsaved, and `write` asks before it replaces the change of another window.
 * @param {any} ctx  the app's context
 * @param {object} doc
 * @param {() => string | null} doc.path
 * @param {() => boolean} doc.isDirty
 * @param {(name: string) => string} doc.askReplace  the question before the change of another window is replaced
 * @param {(path: string) => void} doc.moved
 * @param {() => void} doc.removed
 * @param {(path: string) => unknown} doc.reload
 */
export function followFile(ctx, doc) {
  // shortcut: a restored unsaved document does not know its last file text and does not ask, keep it in the session if that hurts
  /** What the file had when this window last read or wrote it. */
  let known = { path: '', text: /** @type {string | null} */ (null) };
  const textOf = async (/** @type {string} */ path) => readUtf8(await ctx.fs.readFile(path, { as: 'blob' }));

  ctx.fs.watch(
    '/',
    async (/** @type {any} */ change) => {
      const path = doc.path();
      const from = change.oldPath ?? change.path;
      if (!path || (path !== from && !path.startsWith(`${from}/`))) return;
      if (change.type === 'moved') {
        const to = change.path + path.slice(from.length);
        if (known.path === path) known.path = to;
        doc.moved(to);
      } else if (change.type === 'trashed' || change.type === 'deleted') {
        doc.removed();
      } else if (change.type === 'modified' && path === from && !doc.isDirty()) {
        const text = await textOf(path).catch(() => null);
        if (text !== null && text !== known.text && path === doc.path() && !doc.isDirty()) await doc.reload(path);
      }
    },
    { recursive: true },
  );

  return {
    /** Reads the text of a file and remembers it. Throws if it is not UTF-8. @param {string} path */
    async read(path) {
      const text = await textOf(path);
      if (text === null) throw new Error('Not UTF-8 text');
      known = { path, text };
      return text;
    },
    /** False: another window changed the file and the user wants to keep that. @param {string} path */
    async mayWrite(path) {
      if (path !== known.path || !(await ctx.fs.exists(path)) || (await textOf(path)) === known.text) return true;
      return ctx.dialog.confirm(doc.askReplace(path.split('/').pop() ?? ''));
    },
    /** @param {string} path @param {string} text */
    async write(path, text) {
      const before = known;
      known = { path, text }; // first: the change is announced during the write
      try {
        await ctx.fs.writeFile(path, text);
      } catch (error) {
        known = before;
        throw error;
      }
    },
  };
}
