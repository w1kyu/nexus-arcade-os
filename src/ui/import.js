// @ts-check

/**
 * The items of an import that are not stored yet. What is twice in the file and once in the app
 * comes once more: two equal payments on one day are two payments.
 * @template T
 * @param {T[]} items
 * @param {T[]} stored
 * @param {(item: T) => string} keyOf  equal for the same item
 */
export function notStored(items, stored, keyOf) {
  /** @type {Map<string, number>} */
  const left = new Map();
  for (const item of stored) left.set(keyOf(item), (left.get(keyOf(item)) ?? 0) + 1);
  return items.filter((item) => {
    const count = left.get(keyOf(item)) ?? 0;
    left.set(keyOf(item), count - 1);
    return count <= 0;
  });
}
