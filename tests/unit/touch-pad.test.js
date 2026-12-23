// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { InputManager, createTouchPad } from '../../src/games/engine/index.js';

it('a finger on an on-screen key does not start the touch joystick of the game', () => {
  const root = document.createElement('div');
  const input = new InputManager(root);
  root.append(createTouchPad(root, 'en', ['left']));
  const touch = () =>
    Object.assign(new Event('touchstart', { bubbles: true }), {
      touches: [{ identifier: 1, clientX: -1, clientY: 0 }],
      changedTouches: [{ identifier: 1, clientX: -1, clientY: 0 }],
    });
  root.querySelector('button')?.dispatchEvent(touch());
  expect(input.touchJoystick.active).toBe(false);
  root.dispatchEvent(touch());
  expect(input.touchJoystick.active).toBe(true);
});
