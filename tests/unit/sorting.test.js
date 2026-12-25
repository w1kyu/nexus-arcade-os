// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  SORTING_ALGORITHMS,
  bubbleSort,
  bucketSort,
  choosePivotIndex,
  countingSort,
  generateInputArray,
  inputProblem,
  heapSort,
  insertionSort,
  mergeSort,
  quickSort,
  radixSort,
  selectionSort,
  shellSort,
} from '../../src/apps/sorting/algorithms.js';

describe('Sorting Algorithms', () => {
  const testCases = [
    [5, 2, 8, 1, 9, 3, 7, 4, 6],
    [1, 2, 3, 4, 5],
    [5, 4, 3, 2, 1],
    [4, 2, 4, 2, 4, 2],
    [42],
    [10, 100, 5, 23, 77, 99, 1, 0],
  ];

  function runSort(generatorFn, arr, opts) {
    const copy = [...arr];
    const gen = generatorFn(copy, opts);
    let step = gen.next();
    let count = 0;
    while (!step.done && count < 10000) {
      step = gen.next();
      count++;
    }
    return copy;
  }

  it('verifies all 10 algorithms sort correctly', () => {
    const algos = [
      bubbleSort,
      selectionSort,
      insertionSort,
      shellSort,
      mergeSort,
      heapSort,
      countingSort,
      radixSort,
      bucketSort,
    ];

    for (const algo of algos) {
      for (const tc of testCases) {
        const sorted = runSort(algo, tc);
        const expected = [...tc].sort((a, b) => a - b);
        expect(sorted).toEqual(expected);
      }
    }
  });

  it('verifies quickSort with both Lomuto and Hoare partitions and pivot options', () => {
    for (const partition of ['lomuto', 'hoare']) {
      for (const pivot of ['first', 'last', 'middle', 'median3']) {
        for (const tc of testCases) {
          const sorted = runSort(quickSort, tc, { partition, pivot });
          const expected = [...tc].sort((a, b) => a - b);
          expect(sorted).toEqual(expected);
        }
      }
    }
  });

  it('tests pivot selector helper', () => {
    const arr = [10, 50, 30];
    expect(choosePivotIndex(arr, 0, 2, 'first')).toBe(0);
    expect(choosePivotIndex(arr, 0, 2, 'last')).toBe(2);
    expect(choosePivotIndex(arr, 0, 2, 'middle')).toBe(1);
    expect(choosePivotIndex(arr, 0, 2, 'median3')).toBe(2);
  });

  it('tests generateInputArray for all preset types', () => {
    const random = generateInputArray('random', 20);
    expect(random.length).toBe(20);

    const sorted = generateInputArray('sorted', 20);
    expect(sorted).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));

    const reversed = generateInputArray('reversed', 20);
    expect(reversed[0]).toBe(20);
    expect(reversed[19]).toBe(1);

    const custom = generateInputArray('custom', 10, '8, 3, 9, 2');
    expect(custom).toEqual([8, 3, 9, 2]);
  });

  it('has metadata and pseudocode for all 10 algorithms in EN and DE', () => {
    const keys = Object.keys(SORTING_ALGORITHMS);
    expect(keys.length).toBe(10);
    for (const key of keys) {
      const meta = SORTING_ALGORITHMS[key];
      expect(meta.name.en).toBeTruthy();
      expect(meta.name.de).toBeTruthy();
      expect(meta.pseudocode.en.length).toBeGreaterThan(0);
      expect(meta.pseudocode.de.length).toBeGreaterThan(0);
      expect(meta.complexity.worst).toBeTruthy();
    }
  });

  it('sorts every length, and numbers below zero', () => {
    for (let n = 0; n <= 20; n++) {
      const input = Array.from({ length: n }, (_, i) => ((i * 7919) % 23) - 11);
      const sorted = [...input].sort((a, b) => a - b);
      for (const [key, { generator }] of Object.entries(SORTING_ALGORITHMS)) {
        const arr = [...input];
        let steps = 0;
        for (const step of generator(arr)) if (!step || ++steps > 5000) break;
        expect([key, ...arr]).toEqual([key, ...sorted]);
      }
    }
  });

  it('names the inputs that counting and radix sort cannot take', () => {
    expect(inputProblem('radix', [1.5, 2])).toBe('errors.wholeNumbers');
    expect(inputProblem('counting', [0, 5e6])).toBe('errors.range');
    expect(inputProblem('counting', [-3, 5])).toBeFalsy();
    expect(inputProblem('quick', [1.5, 5e6])).toBeFalsy();
  });

  it('does not count comparisons for radix sort', () => {
    const steps = [...SORTING_ALGORITHMS.radix.generator([30, 2, 11])];
    expect(steps.filter((step) => step.type === 'compare')).toEqual([]);
  });

  it('a comma at the end of the own numbers adds no zero', () => {
    expect(generateInputArray('custom', 5, '3, 1, 2,')).toEqual([3, 1, 2]);
  });
});
