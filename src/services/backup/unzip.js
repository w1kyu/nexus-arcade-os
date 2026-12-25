// @ts-check
// Reads a zip file and checks the CRC-32 of every entry. fflate's `unzipSync` does not check it, and it
// trusts the entry count, which wraps at 65,536.

/** @type {Uint32Array | undefined} */
let table;

/** @param {Uint8Array} bytes */
function crc32(bytes) {
  table ??= Uint32Array.from({ length: 256 }, (_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? (n >>> 1) ^ 0xedb88320 : n >>> 1;
    return n;
  });
  let crc = -1;
  for (let i = 0; i < bytes.length; i++) crc = (crc >>> 8) ^ table[(crc ^ bytes[i]) & 255];
  return ~crc >>> 0;
}

/**
 * Throws for a file that is damaged or not a zip.
 * @param {Uint8Array} bytes
 * @param {(data: Uint8Array) => Uint8Array} inflate   raw deflate
 * @returns {Record<string, Uint8Array>}
 */
export function unzip(bytes, inflate) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (/** @type {number} */ at) => view.getUint16(at, true);
  const u32 = (/** @type {number} */ at) => view.getUint32(at, true);
  let end = bytes.length - 22;
  while (end >= 0 && u32(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error('Not a zip file');
  /** @type {Record<string, Uint8Array>} */
  const files = {};
  let at = u32(end + 16);
  while (u32(at) === 0x02014b50) {
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + u16(at + 28)));
    const method = u16(at + 10);
    if (method !== 0 && method !== 8) throw new Error(`Unknown compression in ${name}`);
    const local = u32(at + 42);
    const start = local + 30 + u16(local + 26) + u16(local + 28);
    const packed = bytes.slice(start, start + u32(at + 20));
    const data = method ? inflate(packed) : packed;
    if (crc32(data) !== u32(at + 16)) throw new Error(`Wrong checksum of ${name}`);
    files[name] = data;
    at += 46 + u16(at + 28) + u16(at + 30) + u16(at + 32);
  }
  if (at !== end) throw new Error('Damaged list of files');
  return files;
}
