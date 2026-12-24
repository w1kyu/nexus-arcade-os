// @ts-check
// Login and lock screens.
//   loginScreen()      before a profile is opened: pick a profile, enter its PIN/password,
//                      or create a new profile. Used at boot when the last profile is locked
//                      or the user chose "Switch profile" / "Log out".
//   createLockScreen() during a session: Mod+L, the profile menu or the idle timer cover the
//                      desktop; shortcuts are off until it is unlocked.
// A profile PIN is a privacy lock for shared devices, not encryption — the screen says so.
import { identiconSvg } from '../../services/profiles/identicon.js';
import { focusedElement, h, icon, replace } from '../../ui/dom.js';
import { trapFocus } from '../../ui/overlay.js';
import { registerCommand } from '../util.js';
import './lock.css';

const LOGIN_FLAG = 'nexus:login';
const TAB_PROFILE = 'nexus:profile';
const ATTEMPTS_KEY = 'nexus:attempts';
const MAX_ATTEMPTS = 5;
const COOLDOWN_MS = 30_000;

/** Ask for the login screen on the next start (switch profile / log out). */
export function requestLoginOnNextStart() {
  try {
    sessionStorage.setItem(LOGIN_FLAG, '1');
  } catch {
    // ignore
  }
}

/** @returns {boolean} true until somebody signs in: a reload of the login screen must not open a profile */
export function loginRequested() {
  try {
    return sessionStorage.getItem(LOGIN_FLAG) === '1';
  } catch {
    return false;
  }
}

/**
 * The profile of this tab: a reload must not open the one that another tab used last.
 * @param {string} [id]  stores it
 */
export function tabProfile(id) {
  try {
    if (id) sessionStorage.setItem(TAB_PROFILE, id);
    return sessionStorage.getItem(TAB_PROFILE);
  } catch {
    return null;
  }
}

/** @type {Record<string, { count: number, until: number }>} for a browser without localStorage */
const wrongAttempts = {};

/**
 * Wrong attempts of a profile, kept on the device: "Switch profile" or a reload must not give new ones.
 * @param {string} id
 * @param {{ count: number, until: number }} [value]  stores it
 */
function attempts(id, value) {
  try {
    Object.assign(wrongAttempts, JSON.parse(localStorage.getItem(ATTEMPTS_KEY) ?? '{}'));
  } catch {
    // Blocked or damaged: the copy in memory counts.
  }
  if (value) {
    wrongAttempts[id] = value;
    try {
      localStorage.setItem(ATTEMPTS_KEY, JSON.stringify(wrongAttempts));
    } catch {
      // See above.
    }
  }
  return wrongAttempts[id] ?? { count: 0, until: 0 };
}

/**
 * Translator over a raw messages object (before i18n exists).
 * @param {Record<string, any>} messages
 */
export function translator(messages) {
  return (/** @type {string} */ key, /** @type {Record<string, unknown>} */ vars = {}) => {
    let value = key.split('.').reduce((/** @type {any} */ o, k) => o?.[k], messages);
    if (value && typeof value === 'object' && typeof vars.count === 'number') {
      value = value[`=${vars.count}`] ?? value[vars.count === 1 ? 'one' : 'other'];
    }
    if (typeof value !== 'string') return key;
    return value.replace(/\{(\w+)\}/g, (m, n) => (n in vars ? String(vars[n]) : m));
  };
}

/** @param {import('../../services/profiles/profiles.js').PublicProfile} p @param {number} size */
export function avatar(p, size) {
  const el = h('span', { class: 'nx-lock-avatar', style: { width: `${size}px`, height: `${size}px` } });
  if (p.avatar.kind === 'image') {
    // Every lock makes a new avatar: release its object URL once the image has loaded.
    const src = URL.createObjectURL(p.avatar.image);
    const release = () => URL.revokeObjectURL(src);
    el.append(h('img', { src, alt: '', onload: release, onerror: release }));
  } else el.innerHTML = identiconSvg(p.avatar.seed, p.accent, '#0b0e1a');
  return el;
}

/** Big clock + date. @param {string} locale */
function clock(locale) {
  const time = h('div', { class: 'nx-lock-time' });
  const date = h('div', { class: 'nx-lock-date' });
  const render = () => {
    const now = new Date();
    time.textContent = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(now);
    date.textContent = new Intl.DateTimeFormat(locale, { dateStyle: 'full' }).format(now);
  };
  render();
  const timer = setInterval(render, 10_000);
  return { el: h('div', { class: 'nx-lock-clock' }, time, date), stop: () => clearInterval(timer) };
}

/**
 * PIN / password form with attempt limiting.
 * @param {{ profile: import('../../services/profiles/profiles.js').PublicProfile, t: (k: string, v?: any) => string, verify: (secret: string) => Promise<boolean>, onSuccess: () => void }} options
 */
function unlockForm({ profile, t, verify, onSuccess }) {
  const isPin = profile.locked === 'pin';
  const input = h('input', {
    class: 'nx-input nx-lock-secret',
    type: 'password',
    inputmode: isPin ? 'numeric' : undefined,
    autocomplete: 'current-password',
    'aria-label': t(isPin ? 'lock.pin' : 'lock.password'),
    placeholder: t(isPin ? 'lock.pin' : 'lock.password'),
  });
  const error = h('p', { class: 'nx-lock-error', role: 'alert' });
  const submit = h(
    'button',
    { class: 'nx-btn is-primary', type: 'submit' },
    icon('unlock', { size: 16 }),
    t('lock.unlock'),
  );
  /** @returns {boolean} true while no attempt is allowed */
  const coolingDown = () => {
    const { until } = attempts(profile.id);
    const left = Math.min(until - Date.now(), COOLDOWN_MS);
    if (!(left > 0)) return false;
    // The clock was set back: without this, each wait would start the next one.
    if (left < until - Date.now()) attempts(profile.id, { count: 0, until: Date.now() + left });
    error.textContent = t('lock.tooMany', { seconds: Math.ceil(left / 1000) });
    input.value = '';
    input.readOnly = true; // a disabled field would drop the focus
    submit.disabled = true;
    setTimeout(() => {
      input.readOnly = false;
      submit.disabled = false;
      error.textContent = '';
      input.focus();
    }, left);
    return true;
  };
  const form = h(
    'form',
    { class: 'nx-lock-form' },
    h('div', { class: 'nx-lock-row' }, input, submit),
    error,
    h('p', { class: 'nx-lock-notice', text: t('lock.privacyNotice') }),
  );
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!input.value || coolingDown()) return;
    submit.disabled = true;
    let ok;
    try {
      ok = await verify(input.value);
    } catch (err) {
      // The check itself failed: this is no wrong attempt.
      error.textContent = /** @type {Error} */ (err).message;
      submit.disabled = false;
      input.focus(); // the disabled button dropped it
      return;
    }
    if (ok) {
      attempts(profile.id, { count: 0, until: 0 });
      return onSuccess();
    }
    const count = attempts(profile.id).count + 1;
    attempts(profile.id, count < MAX_ATTEMPTS ? { count, until: 0 } : { count: 0, until: Date.now() + COOLDOWN_MS });
    input.value = '';
    form.classList.remove('is-shaking');
    void form.offsetWidth;
    form.classList.add('is-shaking');
    if (coolingDown()) return input.focus();
    error.textContent = t(isPin ? 'lock.wrongPin' : 'lock.wrongPassword');
    submit.disabled = false;
    input.focus();
  });
  coolingDown();
  return { form, focus: () => input.focus() };
}

/**
 * The login screen before any profile is open. Resolves with the unlocked profile.
 * @param {object} options
 * @param {HTMLElement} options.parent
 * @param {Awaited<ReturnType<typeof import('../../kernel/system.js').bootKernel>>} options.kernel
 * @returns {Promise<import('../../services/profiles/profiles.js').PublicProfile>}
 */
export async function loginScreen({ parent, kernel }) {
  const t = translator(await kernel.preLoginMessages());
  const locale = kernel.preLoginLocale();
  const { profiles } = kernel;
  /** @type {(p: import('../../services/profiles/profiles.js').PublicProfile) => void} */
  let resolve = () => {};
  const result = new Promise((r) => (resolve = r));
  {
    const time = clock(locale);
    const panel = h('div', { class: 'nx-lock-panel' });
    const screen = h(
      'div',
      {
        class: 'nx-lock is-login',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': t('lock.title'),
        tabindex: '-1',
      },
      time.el,
      panel,
    );
    parent.append(screen);
    trapFocus(screen);
    const finish = (/** @type {any} */ p) => {
      try {
        sessionStorage.removeItem(LOGIN_FLAG);
      } catch {
        // ignore
      }
      time.stop();
      screen.classList.add('is-leaving');
      setTimeout(() => screen.remove(), 300);
      resolve(p);
    };

    let creating = false;
    /**
     * Opens the profile that `create` makes; a second click or Enter meanwhile makes no second one.
     * @param {HTMLElement} error
     * @param {() => Promise<import('../../services/profiles/profiles.js').PublicProfile>} create
     */
    async function openNew(error, create) {
      if (creating) return;
      creating = true;
      try {
        finish(await create());
      } catch (err) {
        const { code, message } = /** @type {Error & { code?: string }} */ (err);
        error.textContent = code === 'nameEmpty' ? t('lock.nameEmpty') : message;
        creating = false;
      }
    }

    async function pick() {
      const list = await profiles.list();
      if (!list.length) return create();
      // The profile of this tab: another tab may have used a different one last.
      const mine = list.find((p) => p.id === tabProfile());
      const last = mine ?? (await kernel.lastProfile());
      const error = h('p', { class: 'nx-lock-error', role: 'alert' });
      replace(
        panel,
        h('h1', { class: 'nx-visually-hidden', text: t('lock.title') }),
        h(
          'div',
          { class: 'nx-lock-profiles' },
          ...list.map((p) =>
            h(
              'button',
              {
                class: 'nx-lock-profile',
                type: 'button',
                onclick: () => choose(p.id),
                dataset: { profile: p.id },
              },
              avatar(p, 72),
              h('span', { text: p.name }),
              p.demo ? h('small', {}, icon('sparkles', { size: 12 }), t('lock.demoBadge')) : null,
              p.locked
                ? h('small', {}, icon('lock', { size: 12 }), t(p.locked === 'pin' ? 'lock.pin' : 'lock.password'))
                : null,
            ),
          ),
        ),
        h(
          'div',
          { class: 'nx-lock-row' },
          h(
            'button',
            { class: 'nx-btn is-ghost', type: 'button', onclick: create },
            icon('user-plus', { size: 16 }),
            t('lock.createProfile'),
          ),
          h(
            'button',
            {
              class: 'nx-btn is-ghost',
              type: 'button',
              onclick: () => openNew(error, () => profiles.create({ name: t('demo.profileName'), demo: true })),
            },
            icon('sparkles', { size: 16 }),
            t('lock.tryDemo'),
          ),
        ),
        error,
      );
      /** @type {HTMLElement | null} */ (
        panel.querySelector(`[data-profile="${last?.id}"]`) ?? panel.querySelector('.nx-lock-profile')
      )?.focus();
    }

    /** @param {string} id */
    async function choose(id) {
      const p = await profiles.get(id); // another tab may have locked or deleted it since the list was made
      if (!p) return pick();
      if (!p.locked) return finish(p);
      const form = unlockForm({ profile: p, t, verify: (s) => profiles.unlock(p.id, s), onSuccess: () => finish(p) });
      replace(
        panel,
        avatar(p, 96),
        h('h1', { class: 'nx-lock-name', text: p.name }),
        form.form,
        h(
          'button',
          { class: 'nx-btn is-ghost', type: 'button', onclick: pick },
          icon('users', { size: 16 }),
          t('lock.switchProfile'),
        ),
      );
      form.focus();
    }

    function create() {
      const name = h('input', {
        class: 'nx-input',
        type: 'text',
        maxlength: '64',
        required: true,
        autocomplete: 'nickname',
        'aria-label': t('lock.name'),
      });
      const pin = h('input', {
        class: 'nx-input',
        type: 'password',
        inputmode: 'numeric',
        pattern: '\\d{4,12}',
        autocomplete: 'new-password',
        'aria-label': t('lock.optionalPin'),
      });
      const error = h('p', { class: 'nx-lock-error', role: 'alert' });
      const form = h(
        'form',
        { class: 'nx-lock-form nx-lock-create' },
        h('label', { class: 'nx-field' }, h('span', { text: t('lock.name') }), name),
        h('label', { class: 'nx-field' }, h('span', { text: t('lock.optionalPin') }), pin),
        h('p', { class: 'nx-lock-notice', text: t('lock.privacyNotice') }),
        error,
        h(
          'div',
          { class: 'nx-lock-row' },
          h('button', { class: 'nx-btn', type: 'button', onclick: pick, text: t('dialog.cancel') }),
          h('button', { class: 'nx-btn is-primary', type: 'submit', text: t('lock.create') }),
        ),
      );
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        void openNew(error, async () => {
          const p = await profiles.create({ name: name.value });
          if (!pin.value) return p;
          try {
            await profiles.setLock(p.id, { kind: 'pin', secret: pin.value });
          } catch (err) {
            await profiles.remove(p.id).catch(() => {}); // not a profile without the PIN the user asked for
            throw err;
          }
          return (await profiles.get(p.id)) ?? p;
        });
      });
      replace(panel, h('h1', { class: 'nx-lock-name', text: t('lock.createProfile') }), form);
      name.focus();
    }

    await pick();
  }
  return result;
}

/** @param {import('../shell.js').ShellContext} shell */
export function createLockScreen(shell) {
  const sys = shell.system();
  const { t } = shell;
  /** @type {HTMLElement | null} */
  let screen = null;
  let idleTimer = 0;
  let locking = false;

  async function lock() {
    if (screen || locking) return;
    locking = true;
    sys.shortcuts.setEnabled(false, 'lock');
    // Without an answer from the storage the screen must still come.
    const profile = /** @type {any} */ ((await sys.profiles.get(sys.profile.id).catch(() => null)) ?? sys.profile);
    locking = false;
    const time = clock(sys.i18n.region ?? sys.i18n.locale);
    const panel = h(
      'div',
      { class: 'nx-lock-panel' },
      avatar(profile, 96),
      h('h1', { class: 'nx-lock-name', text: profile.name }),
    );
    screen = h(
      'div',
      // tabindex: a click on the background keeps the focus in here, so Shift+Tab cannot leave the screen.
      { class: 'nx-lock', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('lock.title'), tabindex: '-1' },
      time.el,
      panel,
    );
    const previousFocus = focusedElement();
    document.body.append(screen);
    trapFocus(screen);
    // Nobody sees the apps now: a game must not go on.
    for (const { id } of sys.lifecycle.list()) sys.lifecycle.suspend(id, 'locked');
    const unlock = () => {
      time.stop();
      screen?.classList.add('is-leaving');
      const el = screen;
      setTimeout(() => el?.remove(), 300);
      screen = null;
      sys.shortcuts.setEnabled(true, 'lock');
      for (const { id } of sys.lifecycle.list()) sys.lifecycle.resume(id, 'locked');
      previousFocus?.focus?.({ preventScroll: true });
      resetIdle();
    };
    if (profile.locked) {
      const form = unlockForm({ profile, t, verify: (s) => sys.profiles.unlock(profile.id, s), onSuccess: unlock });
      panel.append(form.form);
      form.focus();
    } else {
      const btn = h(
        'button',
        { class: 'nx-btn is-primary', type: 'button', onclick: unlock },
        icon('unlock', { size: 16 }),
        t('lock.unlock'),
      );
      panel.append(btn);
      btn.focus();
    }
    panel.append(
      h(
        'button',
        { class: 'nx-btn is-ghost', type: 'button', onclick: switchProfile },
        icon('users', { size: 16 }),
        t('lock.switchProfile'),
      ),
    );
  }

  async function switchProfile() {
    await shell.session.save();
    requestLoginOnNextStart();
    location.reload();
  }

  async function logOut() {
    await shell.session.save();
    const profile = sys.profile;
    if (profile.guest) {
      // Guest profiles wipe themselves on sign-out.
      await sys.profiles.remove(profile.id).catch(() => {});
    }
    requestLoginOnNextStart();
    location.reload();
  }

  function resetIdle() {
    clearTimeout(idleTimer);
    const minutes = Number(sys.settings.get('system', 'idleLockMinutes'));
    if (minutes > 0 && !screen) idleTimer = window.setTimeout(lock, minutes * 60_000);
  }
  for (const type of ['pointerdown', 'keydown', 'wheel', 'touchstart'])
    addEventListener(type, resetIdle, { passive: true, capture: true });
  sys.settings.onChange('system', 'idleLockMinutes', resetIdle);
  resetIdle();

  registerCommand(sys, { id: 'shell.lock', title: 'lock.lockCommand', icon: 'lock', shortcut: 'Mod+L', run: lock });
  registerCommand(sys, { id: 'shell.switchProfile', title: 'lock.switchProfile', icon: 'users', run: switchProfile });
  registerCommand(sys, { id: 'shell.logOut', title: 'shell.logOut', icon: 'log-out', run: logOut });
  return {
    lock,
    switchProfile,
    logOut,
    get locked() {
      return !!screen;
    },
  };
}
