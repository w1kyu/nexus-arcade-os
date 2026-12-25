// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import en from '../../src/apps/reaction/i18n/en.json';
import { runClassicTest, runNumberMemory, runSequenceMemory, runVisualMemory } from '../../src/apps/reaction/tests.js';

/** The English texts, as ctx.i18n.t gives them */
const t = (key, values = {}) =>
  key
    .split('.')
    .reduce((o, k) => o[k], /** @type {any} */ (en))
    .replace(/{(\w+)}/g, (_, name) => values[name]);

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function start() {
  const done = vi.fn();
  const box = document.createElement('div');
  runVisualMemory(box, /** @type {any} */ ({ play: () => {} }), done, t, { setTimeout });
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

it('the Classic test takes Space and Enter; a key on a button only presses that button', () => {
  const box = document.createElement('div');
  document.body.append(box);
  const stop = runClassicTest(box, /** @type {any} */ ({ play: () => {} }), () => {}, t);
  const key = (code, target = document.body, repeat = false) =>
    target.dispatchEvent(new KeyboardEvent('keydown', { code, repeat, bubbles: true, cancelable: true }));
  const color = () => box.firstElementChild?.className.split('nx-state-')[1];

  key('Space'); // too soon
  const retry = box.querySelector('button');
  expect(document.activeElement).toBe(retry);
  expect(key('Enter', /** @type {any} */ (retry))).toBe(true); // not prevented: the button gets its click
  retry?.click();
  expect(color()).toBe('red');

  vi.advanceTimersByTime(4500);
  expect(color()).toBe('green');
  key('Space');
  expect(color()).toBe('blue');
  key('Space', document.body, true); // the key is held down
  expect(color()).toBe('blue');
  key('Enter');
  expect(color()).toBe('red');
  stop();
  box.remove();
});

it('the fields of the memory tests have a name', () => {
  const box = document.createElement('div');
  const run = (test) => test(box, { play: () => {} }, () => {}, t, { setTimeout });
  const names = () => [...box.querySelectorAll('button, input')].map((el) => el.getAttribute('aria-label'));
  for (const test of [runSequenceMemory, runVisualMemory]) {
    run(test);
    expect(names()).toHaveLength(9);
    expect([names()[0], names()[5]]).toEqual(['Row 1, column 1', 'Row 2, column 3']);
  }
  run(runNumberMemory);
  vi.advanceTimersByTime(5000);
  expect(names()[0]).toBe('What was the number?');
});
