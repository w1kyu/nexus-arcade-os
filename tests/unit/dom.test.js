// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { h, isForeignKey, replace, replaceLong } from '../../src/ui/dom.js';

it('h() attaches a listener in any case and gives a textarea its value', () => {
  const click = vi.fn();
  h('button', { onclick: click }).click();
  h('button', { onClick: click }).click();
  expect(click).toHaveBeenCalledTimes(2);
  expect(h('textarea', { value: '1, 2' }).value).toBe('1, 2');
});

it('replace() leaves an empty child out', () => {
  expect(replace(h('p', {}, 'old'), 'new', null, undefined).textContent).toBe('new');
});

it('replaceLong() adds rows only near the end of the list, and none after the list was replaced', () => {
  const list = h('div');
  let scrollTop = 0;
  Object.defineProperties(list, {
    clientHeight: { value: 100 },
    scrollHeight: { get: () => list.childNodes.length * 10 },
    scrollTop: { get: () => scrollTop },
  });
  const items = Array.from({ length: 500 }, (_, i) => String(i));
  const scroll = (top) => ((scrollTop = top), list.dispatchEvent(new Event('scroll')));
  const row = (/** @type {string} */ text) => h('p', { text });
  replaceLong(list, list, items, row);
  expect(list.childNodes).toHaveLength(200);
  scroll(500);
  expect(list.childNodes).toHaveLength(200);
  scroll(1900);
  expect(list.childNodes).toHaveLength(400);
  scroll(3900);
  expect([...list.childNodes].map((p) => p.textContent)).toEqual(items);
  replaceLong(list, list, items, row, 450);
  expect(list.childNodes).toHaveLength(450);
  list.replaceChildren('empty');
  scroll(0);
  expect(list.textContent).toBe('empty');
});

it('isForeignKey() knows the keys of another window and of a dialog or a text field outside all windows', () => {
  const app = h('div', {}, h('input'));
  const button = h('button');
  const other = h('div', { class: 'nx-window' }, h('p'));
  const field = h('input', { type: 'password' });
  const dialog = h('div', { role: 'dialog' }, h('button'));
  document.body.append(h('div', { class: 'nx-window' }, button, app), other, field, dialog);
  const foreign = (/** @type {Element} */ target) => isForeignKey(/** @type {any} */ ({ target }), app);
  expect([app.firstElementChild, button, document.body].map(foreign)).toEqual([false, false, false]);
  expect([other.firstElementChild, field, dialog.firstElementChild].map(foreign)).toEqual([true, true, true]);
});

it('replace() skips empty children', () => {
  expect(replace(h('div', {}, 'old'), 'a', null, undefined, false, 'b').textContent).toBe('ab');
});
