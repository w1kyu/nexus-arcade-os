// @ts-check
// iCalendar text for every app that writes .ics files.

/**
 * Folds a line after 75 octets (RFC 5545), never inside of a character.
 * @param {string} line
 */
export function foldICSLine(line) {
  const encoder = new TextEncoder();
  let folded = '';
  let octets = 0;
  for (const char of line) {
    const { length } = encoder.encode(char);
    if (octets + length > 75) {
      folded += '\r\n ';
      octets = 1;
    }
    folded += char;
    octets += length;
  }
  return folded;
}
