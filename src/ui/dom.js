// @ts-check
// Small DOM helpers shared by the shell and apps: element creation, icons and controls.
import './controls.css';
import { iconSvg } from './icons/icons.js';

/**
 * Escapes text for use inside an HTML string.
 * @param {string} s
 */
export const escapeHtml = (s) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);

/**
 * True for a key pressed in another window (an editor) or in a dialog of the shell (a question, the command
 * palette, the lock screen). It belongs there; for listeners on `window`.
 * @param {KeyboardEvent} event
 * @param {Element} container of the app that listens
 */
export const isForeignKey = (event, container) => {
  if (!(event.target instanceof Element)) return false;
  const win = event.target.closest('.nx-window');
  return win ? !win.contains(container) : !!event.target.closest('[role="dialog"], input, textarea, [contenteditable]');
};

/**
 * Creates an element. Props: `class`, `text`, `html` (trusted markup only), `on*` listeners (any case),
 * `style` (object), `dataset` (object), and any attribute (true → empty, false/null → skipped).
 * @template {keyof HTMLElementTagNameMap} K
 * @param {K} tag
 * @param {Record<string, any>} [props]
 * @param {...(Node | string | null | undefined | false)} children
 * @returns {HTMLElementTagNameMap[K]}
 */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key === 'text') el.textContent = value;
    else if (key === 'html') el.innerHTML = value;
    else if (key === 'style' && typeof value === 'object') Object.assign(el.style, value);
    else if (key === 'style' && typeof value === 'string') el.style.cssText = value;
    else if (key === 'dataset') Object.assign(el.dataset, value);
    // A textarea has no value attribute: its text would stay empty.
    else if (key === 'value' && tag === 'textarea') /** @type {any} */ (el).value = value;
    // As an attribute it only counts in a page's HTML: a camera preview would play its own sound.
    else if (key === 'muted') /** @type {any} */ (el).muted = value;
    else if (key.startsWith('on') && typeof value === 'function')
      el.addEventListener(key.slice(2).toLowerCase(), value);
    else el.setAttribute(key, value === true ? '' : String(value));
  }
  for (const child of children.flat(Infinity))
    if (child !== null && child !== undefined && child !== false) el.append(child);
  return el;
}

/**
 * An icon element (decorative unless a label is given).
 * @param {string} name
 * @param {{ size?: number, label?: string }} [options]
 */
export function icon(name, options) {
  const span = document.createElement('span');
  span.className = 'nx-icon-wrap';
  span.style.display = 'inline-flex';
  span.innerHTML = iconSvg(name, options);
  return span;
}

/**
 * Button. Variants: secondary (default), `primary` (one per view), `ghost`, `danger`.
 * Without a label it is icon-only and `title` becomes its accessible name.
 * @param {{ label?: string, icon?: string, variant?: 'primary' | 'danger' | 'ghost', size?: 'sm' | 'lg', onClick?: (e: MouseEvent) => void, type?: string, title?: string }} options
 */
export function button({ label, icon: iconName, variant, size, onClick, type = 'button', title }) {
  const iconOnly = !label && !!iconName;
  // Only the design-system sizes; older callers pass other values ('small'), which stay default size.
  const sizeClass = size === 'sm' || size === 'lg' ? `is-${size}` : '';
  const cls = ['nx-btn', variant && `is-${variant}`, sizeClass, iconOnly && 'is-icon'].filter(Boolean);
  return h(
    'button',
    {
      class: cls.join(' '),
      type,
      onclick: onClick,
      title: iconOnly ? undefined : title,
      'aria-label': iconOnly ? title : undefined,
      'data-tooltip': iconOnly ? title : undefined,
    },
    iconName ? icon(iconName, { size: 16 }) : null,
    label ?? null,
  );
}

/**
 * Icon-only button with an accessible label (also shown as tooltip).
 * @param {{ icon: string, label: string, onClick?: (e: MouseEvent) => void, pressed?: boolean }} options
 */
export function iconButton({ icon: iconName, label, onClick, pressed }) {
  return h(
    'button',
    {
      class: 'nx-icon-btn',
      type: 'button',
      'aria-label': label,
      'data-tooltip': label,
      'aria-pressed': pressed === undefined ? undefined : String(pressed),
      onclick: onClick,
    },
    icon(iconName, { size: 18 }),
  );
}

/**
 * Accessible switch (checkbox with role="switch").
 * @param {{ label: string, checked: boolean, onChange: (checked: boolean) => void }} options
 */
export function toggle({ label, checked, onChange }) {
  const input = h('input', { type: 'checkbox', role: 'switch' });
  input.checked = checked;
  input.addEventListener('change', () => onChange(input.checked));
  return h('label', { class: 'nx-toggle' }, input, h('span'), label);
}

/**
 * The element that really has focus, looking into shadow roots (the code editor lives in one).
 * Use it to remember focus before an overlay and give it back afterwards.
 * @returns {HTMLElement | null}
 */
export function focusedElement() {
  let el = /** @type {Element | null} */ (document.activeElement);
  while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
  return /** @type {HTMLElement | null} */ (el);
}

/**
 * Removes all children and appends new ones; skips empty ones as `h` does.
 * @param {Element} el @param {...(Node | string | null | undefined | false)} children
 */
export function replace(el, ...children) {
  el.replaceChildren(.../** @type {Node[]} */ (children.filter((c) => c !== null && c !== undefined && c !== false)));
  return el;
}

/** @type {Node | null} */
let pressed = null;
const press = (/** @type {Event} */ e) => {
  pressed =
    e.type === 'pointerdown' && !(/** @type {PointerEvent} */ (e).button) ? /** @type {Node} */ (e.target) : null;
};
for (const type of ['pointerdown', 'pointerup', 'pointercancel'])
  globalThis.window?.addEventListener(type, press, true);
globalThis.window?.addEventListener('blur', press); // the button may come up outside the browser

/**
 * True while the mouse button or a finger is down on something in `el`. `:active` alone is not enough: Firefox
 * does not set it on a checkbox or radio button when another control had the focus.
 * @param {Element} el
 */
export const isPressed = (el) => el.matches(':active') || el.contains(pressed);

/**
 * Waits until nothing in `el` is pressed. A redraw the user did not start calls this first: when a control
 * is replaced between pointerdown and pointerup, the browser sends no click.
 * @param {Element} el @returns {Promise<boolean>} true if it had to wait: data read before may be old now
 */
export async function released(el) {
  if (!isPressed(el)) return false;
  do await new Promise((resolve) => setTimeout(resolve, 50));
  while (isPressed(el));
  return true;
}

/**
 * Like `replace` for a list that can have thousands of rows: shows the first 200 (or `shown`), and as many
 * again each time `scroller` comes near its end.
 * @template T
 * @param {HTMLElement} scroller @param {Element} el @param {T[]} items @param {(item: T) => Node} row
 * @param {number} [shown]
 */
export function replaceLong(scroller, el, items, row, shown = 0) {
  el.replaceChildren(...items.slice(0, Math.max(200, shown)).map(row));
  let last = el.lastChild;
  scroller.onscroll = () => {
    const count = el.childNodes.length;
    if (el.lastChild !== last || count >= items.length) return; // the list shows something else, or everything
    if (scroller.scrollHeight - scroller.scrollTop > scroller.clientHeight * 3) return;
    el.append(...items.slice(count, count * 2).map(row));
    last = el.lastChild;
  };
}

/**
 * Like `replace` for a list of buttons: the keyboard focus stays on the button with the same `data-key`,
 * or goes to the one in its place when it has no key or is gone.
 * @param {Element} el @param {...(Node | string)} children
 */
export function replaceKeepFocus(el, ...children) {
  const buttons = () => /** @type {HTMLElement[]} */ ([...el.querySelectorAll('button')]);
  const focused = /** @type {HTMLElement} */ (document.activeElement);
  const index = buttons().indexOf(focused);
  replace(el, ...children);
  if (index === -1) return;
  const now = buttons();
  const { key } = focused.dataset;
  ((key && now.find((b) => b.dataset.key === key)) || (now[index] ?? now.at(-1)))?.focus({ preventScroll: true });
}

/** Keeps a box inside the viewport. @param {number} x @param {number} y @param {number} w @param {number} h @param {number} [margin] */
export function clampToViewport(x, y, w, h, margin = 4) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  return {
    x: Math.max(margin, Math.min(x, vw - w - margin)),
    y: Math.max(margin, Math.min(y, vh - h - margin)),
  };
}

/**
 * Captures a pointer for a drag. Ignores pointers that are already gone (released before the
 * handler ran, or synthetic events), which would otherwise throw.
 * @param {Element} el
 * @param {number} pointerId
 */
export function capturePointer(el, pointerId) {
  try {
    el.setPointerCapture(pointerId);
  } catch {
    // No active pointer with this id: nothing to capture.
  }
}
