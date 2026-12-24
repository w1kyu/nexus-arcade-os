// @ts-check
// Standardized Game UI: Pause Menu, Game Over Modal, and HUD components

import { h } from '../../ui/dom.js';
import de from './i18n/de.json';
import en from './i18n/en.json';
import { activeGamepads } from './input.js';
import './styles.css';

/** The shared engine texts in the OS language. @param {import('../../kernel/types').AppContext} [ctx] */
export const engineLabels = (ctx) => (ctx?.i18n?.locale === 'de' ? de : en);

/**
 * Shows an overlay over a game and shuts off everything behind it, also for the keyboard, until it is removed.
 * The focus goes to the overlay and not to a button: a key of the game must not press "Play Again".
 * @param {HTMLElement} root of the game
 * @param {HTMLElement} overlay
 */
export function openModal(root, overlay) {
  const before = document.activeElement;
  // Not when the player works in another window
  const own = root.contains(before) || (before === document.body && !root.closest('.nx-window:not(.is-focused)'));
  const behind = [...root.children].filter((el) => !el.hasAttribute('inert'));
  for (const el of behind) el.setAttribute('inert', '');
  overlay.tabIndex = -1;
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', overlay.querySelector('.nx-game-modal-title')?.textContent ?? '');
  overlay.addEventListener('keydown', (e) => e.stopPropagation()); // the game behind does not get them
  root.append(overlay);
  if (own) overlay.focus({ preventScroll: true });
  const observer = new MutationObserver(() => {
    if (overlay.isConnected) return;
    observer.disconnect();
    for (const el of behind) el.removeAttribute('inert');
    // The focus is on body when it was in the overlay
    if (own && document.activeElement === document.body)
      /** @type {HTMLElement} */ (before)?.focus?.({ preventScroll: true });
  });
  observer.observe(root, { childList: true });
}

/**
 * Creates a standardized arcade pause overlay.
 * @param {object} options
 * @param {() => void} options.onResume
 * @param {() => void} options.onRestart
 * @param {() => void} [options.onQuit]
 * @param {import('./audio.js').GameAudio} [options.audio]
 * @param {string} [options.title]
 * @param {Partial<typeof en>} [options.labels] Localized texts
 * @returns {HTMLElement}
 */
export function createPauseModal({ onResume, onRestart, onQuit, audio, title, labels }) {
  const L = { ...en, ...labels };
  let soundMuted = audio ? audio.muted : false;

  const overlay = h('div', { class: 'nx-game-modal-overlay', 'data-testid': 'game-pause' });
  const modal = h('div', { class: 'nx-game-modal' });

  const titleEl = h('h2', { class: 'nx-game-modal-title' }, title ?? L.paused);
  const btnResume = h('button', { class: 'nx-game-btn nx-btn-primary', 'data-testid': 'game-resume' }, L.resume);
  const btnRestart = h('button', { class: 'nx-game-btn' }, L.restart);
  const btnMute = h('button', { class: 'nx-game-btn nx-game-btn-toggle' }, soundMuted ? L.soundOff : L.soundOn);
  const btnQuit = onQuit ? h('button', { class: 'nx-game-btn nx-btn-danger' }, L.quit) : null;

  btnResume.addEventListener('click', () => {
    overlay.remove();
    onResume();
  });

  overlay.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.repeat) return;
    e.stopPropagation(); // the same key press must not open the menu again
    overlay.remove();
    onResume();
  });

  btnRestart.addEventListener('click', () => {
    overlay.remove();
    onRestart();
  });

  btnMute.addEventListener('click', () => {
    if (audio) {
      soundMuted = !soundMuted;
      audio.setMuted(soundMuted);
      btnMute.textContent = soundMuted ? L.soundOff : L.soundOn;
    }
  });

  if (btnQuit) {
    btnQuit.addEventListener('click', () => {
      overlay.remove();
      onQuit();
    });
  }

  // Start on a gamepad opens this menu, so it closes it too: on release, or the game would see a new press
  let wasDown = true;
  let armed = false;
  const poll = () => {
    if (!overlay.isConnected) return;
    const pads = activeGamepads(overlay);
    if (!pads.length) [wasDown, armed] = [true, false]; // another window is active: that is not a release
    const down = pads.some((pad) => pad?.buttons[9]?.pressed);
    if (down && !wasDown) armed = true;
    if (!down && armed) {
      overlay.remove();
      onResume();
      return;
    }
    if (pads.length) wasDown = down;
    requestAnimationFrame(poll);
  };
  requestAnimationFrame(poll);

  const actions = h('div', { class: 'nx-game-modal-actions' }, btnResume, btnRestart, btnMute, btnQuit || '');

  modal.append(titleEl, actions);
  overlay.append(modal);
  return overlay;
}

/**
 * Creates a standardized arcade Game Over overlay.
 * @param {object} options
 * @param {number} options.score
 * @param {boolean} [options.isNewHigh]
 * @param {number} [options.rank]
 * @param {number} [options.xpEarned]
 * @param {() => void} options.onRestart
 * @param {() => void} [options.onQuit]
 * @param {() => void} [options.onLeaderboard]
 * @param {string} [options.title] Replaces "GAME OVER" (e.g. "You win")
 * @param {boolean} [options.won] Uses the positive title color
 * @param {string} [options.scoreLabel] Replaces "FINAL SCORE"
 * @param {string} [options.scoreText] Shown instead of the raw score (e.g. a time)
 * @param {Partial<typeof en>} [options.labels] Localized texts
 * @returns {HTMLElement}
 */
export function createGameOverModal({
  score,
  isNewHigh = false,
  rank = 0,
  xpEarned = 15,
  onRestart,
  onQuit,
  onLeaderboard,
  title,
  won = false,
  scoreLabel,
  scoreText,
  labels,
}) {
  const L = { ...en, ...labels };
  const overlay = h('div', { class: 'nx-game-modal-overlay', 'data-testid': 'game-over' });
  const modal = h('div', { class: 'nx-game-modal' });

  const titleEl = h(
    'h2',
    { class: `nx-game-modal-title ${won ? '' : 'nx-text-danger'}` },
    title ?? (won ? L.youWin : L.gameOver),
  );

  const scoreBox = h(
    'div',
    { class: 'nx-game-score-box' },
    h('div', { class: 'nx-game-score-label' }, scoreLabel ?? L.finalScore),
    h('div', { class: 'nx-game-score-num' }, scoreText ?? String(score)),
    isNewHigh
      ? h('div', { class: 'nx-game-badge nx-badge-high' }, L.newHigh)
      : rank > 0
        ? h('div', { class: 'nx-game-badge' }, L.rank.replace('{rank}', String(rank)))
        : '',
    xpEarned > 0 ? h('div', { class: 'nx-game-xp-badge' }, L.xp.replace('{xp}', String(xpEarned))) : '',
  );

  const btnRestart = h('button', { class: 'nx-game-btn nx-btn-primary', 'data-testid': 'game-again' }, L.playAgain);
  const btnLeaderboard = onLeaderboard ? h('button', { class: 'nx-game-btn' }, L.leaderboard) : null;
  const btnQuit = onQuit ? h('button', { class: 'nx-game-btn' }, L.menu) : null;

  btnRestart.addEventListener('click', () => {
    overlay.remove();
    onRestart();
  });

  if (btnLeaderboard) {
    btnLeaderboard.addEventListener('click', () => {
      onLeaderboard();
    });
  }

  if (btnQuit) {
    btnQuit.addEventListener('click', () => {
      overlay.remove();
      onQuit();
    });
  }

  const actions = h('div', { class: 'nx-game-modal-actions' }, btnRestart, btnLeaderboard || '', btnQuit || '');

  modal.append(titleEl, scoreBox, actions);
  overlay.append(modal);
  return overlay;
}
