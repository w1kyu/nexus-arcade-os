// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { h } from '../../src/ui/dom.js';

it('h() attaches a listener in any case and gives a textarea its value', () => {
  const click = vi.fn();
  h('button', { onclick: click }).click();
  h('button', { onClick: click }).click();
  expect(click).toHaveBeenCalledTimes(2);
  expect(h('textarea', { value: '1, 2' }).value).toBe('1, 2');
});
