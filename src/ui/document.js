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
