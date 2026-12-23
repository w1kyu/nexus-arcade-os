// @ts-check
// Reads CSV text, and keeps the texts of an export from running as formulas.
// A field in quotes can hold the delimiter, line breaks and "" for one quote.

/**
 * @param {string} text
 * @param {string} [delimiter]
 * @returns {string[][]} the fields of each row that is not empty
 */
export function parseCsv(text, delimiter = ',') {
  /** @type {string[][]} */
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  const endRow = () => {
    row.push(field);
    if (row.some((f) => f.trim())) rows.push(row);
    row = [];
    field = '';
  };
  for (let i = text.startsWith('\uFEFF') ? 1 : 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') field += text[i++];
      else quoted = false;
    } else if (c === '"' && !field.trim()) {
      quoted = true;
      field = '';
    } else if (c === delimiter) {
      row.push(field);
      field = '';
    } else if (c === '\n') endRow();
    else if (c !== '\r') field += c;
  }
  endRow();
  return rows;
}

/**
 * A text that starts like a formula runs when a spreadsheet opens the file: `'` in front makes it a text.
 * @param {string} text
 */
export const guardFormula = (text) => (/^'*[=+\-@\t\r]/.test(text) && isNaN(Number(text)) ? `'${text}` : text);

/** Takes the `'` of guardFormula off again. @param {string} text */
export const unguardFormula = (text) => text.replace(/^'(?='*[=+\-@\t\r])/, '');
