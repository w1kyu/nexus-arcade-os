// @ts-check
// Shared by the document apps (Write, Whiteboard, Mind Map, Pixel Art, Paint, Sheets).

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
