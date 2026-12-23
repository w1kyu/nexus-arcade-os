// @ts-check
// On-screen keys for the games that are played with the keyboard. styles.css shows them on touch devices only.

import { h, icon } from '../../ui/dom.js';
import de from './i18n/de.json';
import en from './i18n/en.json';

/** Pad key → keyboard key. Keys without an icon show their label. */
const KEYS = {
  left: { key: 'ArrowLeft', code: 'ArrowLeft', icon: 'arrow-left' },
  right: { key: 'ArrowRight', code: 'ArrowRight', icon: 'arrow-right' },
  up: { key: 'ArrowUp', code: 'ArrowUp', icon: 'arrow-up' },
  down: { key: 'ArrowDown', code: 'ArrowDown', icon: 'arrow-down' },
  rotate: { key: 'ArrowUp', code: 'ArrowUp', icon: 'rotate-cw' },
  hold: { key: 'c', code: 'KeyC', icon: null },
  jump: { key: ' ', code: 'Space', icon: null },
  fire: { key: ' ', code: 'Space', icon: null },
  launch: { key: ' ', code: 'Space', icon: null },
  drop: { key: ' ', code: 'Space', icon: null },
};

/**
 * A row of keys to put below the game. A key is down as long as a finger is on it.
 * @param {HTMLElement} target gets the key events (they bubble up to `window`)
 * @param {string | undefined} locale
 * @param {(keyof typeof KEYS)[]} names
 */
export function createTouchPad(target, locale, names) {
  const labels = (locale === 'de' ? de : en).pad;
  return h(
    'div',
    { class: 'nx-touchpad', 'data-testid': 'touchpad' },
    ...names.map((name) => {
      const { key, code, icon: iconName } = KEYS[name];
      const send = (/** @type {'keydown' | 'keyup'} */ type) =>
        target.dispatchEvent(new KeyboardEvent(type, { key, code, bubbles: true, cancelable: true }));
      const button = h(
        'button',
        { type: 'button', class: 'nx-touchpad-key', 'aria-label': labels[name], dataset: { key: name } },
        iconName ? icon(iconName, { size: 22 }) : labels[name],
      );
      button.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        event.stopPropagation(); // the game must not take the finger for its own pointer
        button.setPointerCapture(event.pointerId);
        send('keydown');
      });
      // nor start its touch joystick
      button.addEventListener('touchstart', (event) => event.stopPropagation(), { passive: true });
      button.addEventListener('lostpointercapture', () => send('keyup')); // finger up or canceled
      return button;
    }),
  );
}
