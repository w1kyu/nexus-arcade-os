// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { runVisualMemory } from '../../src/apps/reaction/tests.js';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function start() {
  const done = vi.fn();
  const box = document.createElement('div');
  runVisualMemory(box, /** @type {any} */ ({ play: () => {} }), done);
  const cells = () => /** @type {HTMLButtonElement[]} */ ([...box.querySelectorAll('.nx-visual-cell')]);
  /** Waits until the pattern is hidden and returns its cells. */
  const targets = () => {
    const flashing = cells().filter((c) => c.classList.contains('flash'));
    vi.advanceTimersByTime(1200);
    return flashing;
  };
  return { box, done, cells, targets };
}

it('visual memory goes on after level 23', () => {
  const { box, targets } = start();
  for (let level = 1; level <= 40; level++) {
    expect(box.querySelector('h3')?.textContent).toContain(`Level ${level} `);
    const cells = targets();
    expect(cells).toHaveLength(level + 2);
    for (const cell of cells) cell.click();
    vi.advanceTimersByTime(600);
  }
});

it('visual memory: a wrong round costs one life', () => {
  const { box, done, cells, targets } = start();
  const right = targets();
  for (const cell of cells()) if (!right.includes(cell)) cell.click();
  vi.advanceTimersByTime(800);
  expect(box.querySelector('h3')?.textContent).toBe('Level 1 — Lives: 2');
  expect(done).not.toHaveBeenCalled();
});
