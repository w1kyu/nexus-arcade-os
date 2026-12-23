// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { mount } from '../../src/apps/clipboard/index.js';

const tick = () => new Promise((r) => setTimeout(r));

describe('Clipboard app window', () => {
  /** @type {HTMLElement} */
  let root;
  /** @type {{ id: string, text: string, kind: string, app: string, at: number }[]} */
  let history;
  /** @type {() => void} */
  let changed = () => {};

  beforeEach(async () => {
    const clip = (/** @type {string} */ text) => ({ id: text, text, kind: 'text', app: 'system', at: Date.now() });
    history = [clip('apple'), clip('banana')];
    root = document.createElement('div');
    document.body.replaceChildren(root);
    await mount(
      root,
      /** @type {any} */ ({
        i18n: { t: (/** @type {string} */ k) => k },
        storage: { collection: () => ({ all: async () => [], put: async () => {}, delete: async () => {} }) },
        clipboard: {
          history: () => [...history],
          onChange: (/** @type {() => void} */ fn) => (changed = fn),
          remove: async (/** @type {string} */ id) => {
            history = history.filter((h) => h.id !== id);
            changed();
          },
        },
      }),
    );
  });

  const cards = () => [...root.querySelectorAll('.nx-cb-card-content')].map((c) => c.textContent);

  it('filters while you type in the search box', () => {
    const input = /** @type {HTMLInputElement} */ (root.querySelector('input[type=search]'));
    input.value = 'ban';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(cards()).toEqual(['banana']);
  });

  it('shows the list once after an entry is deleted', async () => {
    /** @type {HTMLElement} */ (root.querySelector('.nx-cb-btn-danger[title="actions.delete"]')).click();
    await tick();
    expect(root.querySelectorAll('.nx-cb-header')).toHaveLength(1);
    expect(cards()).toEqual(['banana']);
  });

  it('keeps an open snippet editor when something is copied', async () => {
    /** @type {HTMLElement[]} */ ([...root.querySelectorAll('.nx-cb-tab')])[2].click();
    await tick();
    /** @type {HTMLElement} */ (root.querySelector('.nx-cb-subbar .nx-cb-btn-accent')).click();
    const text = /** @type {HTMLTextAreaElement} */ (root.querySelector('.nx-cb-modal textarea'));
    text.value = 'a long template';
    changed();
    await tick();
    expect(root.querySelector('.nx-cb-modal textarea')).toBe(text);
  });
});
