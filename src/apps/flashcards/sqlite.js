// @ts-check
// Reads the rows of one table from an SQLite file. sql.js cannot do it here: it needs WebAssembly,
// which our Content Security Policy blocks. Format: https://www.sqlite.org/fileformat2.html
// shortcut: UTF-8 text only and no WITHOUT ROWID tables (Anki has neither for notes), add them when a file needs it.

/**
 * @param {Uint8Array} bytes
 * @param {string} table
 * @returns {(string | number | Uint8Array | null)[][]} the values of each row, in column order (null for the row id)
 */
export function readTable(bytes, table) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const text = new TextDecoder();
  if (text.decode(bytes.subarray(0, 15)) !== 'SQLite format 3') throw new Error('Not an SQLite database');
  const pageSize = view.getUint16(16) === 1 ? 65536 : view.getUint16(16);
  const usable = pageSize - bytes[20];
  let at = 0;

  /** A number of 1 to 9 bytes at `at`; moves `at`. @param {Uint8Array} from */
  function varint(from) {
    let value = 0;
    for (let i = 0; i < 8; i++) {
      const byte = from[at++];
      value = value * 128 + (byte & 127);
      if (byte < 128) return value;
    }
    return value * 256 + from[at++];
  }

  /** The content of the cell at `at`, joined from its overflow pages. @param {number} size */
  function payload(size) {
    const min = Math.floor(((usable - 12) * 32) / 255) - 23;
    const fit = min + ((size - min) % (usable - 4));
    const local = size <= usable - 35 ? size : fit <= usable - 35 ? fit : min;
    const out = new Uint8Array(size);
    out.set(bytes.subarray(at, at + local));
    let next = local < size ? view.getUint32(at + local) : 0;
    for (let done = local; done < size; done += usable - 4) {
      const start = (next - 1) * pageSize;
      out.set(bytes.subarray(start + 4, start + 4 + Math.min(usable - 4, size - done)), done);
      next = view.getUint32(start);
    }
    return out;
  }

  /** @param {Uint8Array} record */
  function values(record) {
    const data = new DataView(record.buffer);
    const types = [];
    at = 0;
    const end = varint(record);
    while (at < end) types.push(varint(record));
    let pos = end;
    return types.map((type) => {
      const start = pos;
      if (type >= 12) {
        pos += (type - (type % 2 ? 13 : 12)) / 2;
        return type % 2 ? text.decode(record.subarray(start, pos)) : record.subarray(start, pos);
      }
      if (type === 0) return null;
      if (type > 7) return type - 8; // the constants 0 and 1
      pos += [0, 1, 2, 3, 4, 6, 8, 8][type];
      if (type === 7) return data.getFloat64(start);
      let value = data.getInt8(start);
      for (let i = start + 1; i < pos; i++) value = value * 256 + record[i];
      return value;
    });
  }

  /** All rows below a page of a table. @param {number} page @returns {(string | number | Uint8Array | null)[][]} */
  function rows(page) {
    const start = (page - 1) * pageSize;
    const head = page === 1 ? 100 : start; // the first page begins with the file header
    const leaf = bytes[head] === 13;
    if (!leaf && bytes[head] !== 5) throw new Error('Damaged SQLite database');
    const cells = Array.from(
      { length: view.getUint16(head + 3) },
      (_, i) => start + view.getUint16(head + (leaf ? 8 : 12) + 2 * i),
    );
    if (!leaf) return [...cells.map((cell) => view.getUint32(cell)), view.getUint32(head + 8)].flatMap(rows);
    return cells.map((cell) => {
      at = cell;
      const size = varint(bytes);
      varint(bytes); // the row id
      return values(payload(size));
    });
  }

  const root = rows(1).find((row) => row[0] === 'table' && row[1] === table)?.[3];
  if (!root) throw new Error(`No table "${table}" in the database`);
  return rows(Number(root));
}
