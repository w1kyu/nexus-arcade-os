// @ts-check
// Top bar / system tray: launcher button, active app, workspace indicator, network state,
// volume, clock with calendar, notifications bell and the profile menu.
import { identiconSvg } from '../services/profiles/identicon.js';
import { h, icon, released, replace, replaceKeepFocus } from '../ui/dom.js';
import { openMenu } from '../ui/menu.js';
import { openPopover } from '../ui/overlay.js';
import { appName } from './util.js';
import { firstDayOfWeek } from './widgets/builtin/calendar.js';
import './topbar.css';

/** @param {import('./shell.js').ShellContext} shell */
export function createTopBar(shell) {
  const sys = shell.system();
  const { t } = shell;

  const launcherBtn = h(
    'button',
    {
      class: 'nx-tb-btn nx-tb-launcher',
      type: 'button',
      'aria-label': t('shell.launcher'),
      'data-tooltip': t('shell.launcher'),
      onclick: () => shell.ui.launcher?.toggle(),
    },
    icon('nexus-mark', { size: 18 }),
  );
  // Active app: its name opens the window menu; the app's own menus (ctx.window.setMenu) follow.
  const activeApp = h('div', { class: 'nx-tb-appmenu', role: 'group' });
  const workspaces = h('div', { class: 'nx-tb-workspaces', role: 'group', 'aria-label': t('shell.workspaces') });
  const network = h('span', { class: 'nx-tb-status' });
  const volumeBtn = h('button', { class: 'nx-tb-btn', type: 'button' });
  const bellBtn = h('button', {
    class: 'nx-tb-btn nx-tb-bell',
    type: 'button',
    onclick: () => shell.ui.center?.toggle(),
  });
  const clockBtn = h('button', { class: 'nx-tb-btn nx-tb-clock', type: 'button' });
  const profileBtn = h('button', {
    class: 'nx-tb-btn nx-tb-profile',
    type: 'button',
    'aria-haspopup': 'menu',
    'aria-label': t('shell.profileMenu'),
  });

  const bar = h(
    'header',
    { class: 'nx-topbar nx-glass', role: 'banner' },
    h('div', { class: 'nx-tb-left' }, launcherBtn, activeApp),
    h('div', { class: 'nx-tb-center' }, workspaces),
    h('div', { class: 'nx-tb-right' }, network, volumeBtn, bellBtn, clockBtn, profileBtn),
  );
  shell.layers.chrome.append(bar);

  // Active app ---------------------------------------------------------------
  /** @param {import('../kernel/types.js').AppMenuEntry[]} entries @returns {import('../ui/menu.js').MenuEntry[]} */
  const toMenu = (entries) =>
    entries.map((e) => (e === 'separator' ? e : { ...e, submenu: e.submenu ? toMenu(e.submenu) : undefined }));

  /** @param {string} id */
  const windowMenu = (id) => {
    const w = shell.wm.get(id);
    if (!w) return [];
    const manifest = sys.registry.get(w.appId);
    /** @type {import('../ui/menu.js').MenuEntry[]} */
    const entries = [];
    if (!manifest?.window?.singleInstance)
      entries.push({ label: t('shell.newWindow'), icon: 'plus', run: () => void shell.launch(w.appId) }, 'separator');
    entries.push(
      { label: t('wm.minimize'), icon: 'minimize', shortcut: 'Mod+M', run: () => shell.wm.minimize(id) },
      {
        label: t(w.state === 'maximized' ? 'wm.restore' : 'wm.maximize'),
        icon: w.state === 'maximized' ? 'restore' : 'maximize',
        run: () => shell.wm.toggleMaximize(id),
      },
      'separator',
      { label: t('shell.cmd.close'), icon: 'close', shortcut: 'Alt+W', run: () => void sys.lifecycle.close(id) },
    );
    return entries;
  };

  /** @param {HTMLElement} anchor @param {import('../ui/menu.js').MenuEntry[]} entries @param {string} label */
  const openFrom = (anchor, entries, label) => {
    anchor.setAttribute('aria-expanded', 'true');
    openMenu(entries, { anchor, label, onClose: () => anchor.setAttribute('aria-expanded', 'false') });
  };

  /** What the bar shows now. @type {unknown[]} */
  let shown = [];
  const renderActive = () => {
    const id = shell.wm.focusedId();
    const w = id ? shell.wm.get(id) : null;
    // A running timer reports its progress every second: that must not replace a pressed or focused button.
    const next = [id, w && appName(sys, w.appId), w?.menu, sys.i18n.locale];
    if (shown.length && next.every((value, i) => value === shown[i])) return;
    shown = next;
    if (!id || !w) {
      replace(activeApp, h('span', { class: 'nx-tb-app', text: t('shell.desktop') }));
      activeApp.setAttribute('aria-label', t('shell.desktop'));
      return;
    }
    const name = appName(sys, w.appId);
    activeApp.setAttribute('aria-label', t('shell.appMenu', { app: name }));
    const nameBtn = h('button', {
      class: 'nx-tb-app is-button',
      type: 'button',
      text: name,
      'aria-haspopup': 'menu',
      'aria-expanded': 'false',
      'data-tooltip': t('shell.windowMenu'),
      onclick: () => openFrom(nameBtn, windowMenu(id), name),
    });
    const menus = (w.menu ?? []).map((menu) => {
      const btn = h('button', {
        class: 'nx-tb-menu',
        type: 'button',
        text: menu.label,
        'aria-haspopup': 'menu',
        'aria-expanded': 'false',
        onclick: () => openFrom(btn, toMenu(typeof menu.items === 'function' ? menu.items() : menu.items), menu.label),
      });
      return btn;
    });
    replace(activeApp, nameBtn, ...menus);
  };
  // Left/Right move between the app name and the menus, as in a menu bar.
  activeApp.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const items = /** @type {HTMLElement[]} */ ([...activeApp.querySelectorAll('button')]);
    const i = items.indexOf(/** @type {HTMLElement} */ (document.activeElement));
    if (i < 0) return;
    e.preventDefault();
    items[(i + (e.key === 'ArrowRight' ? 1 : items.length - 1)) % items.length].focus();
  });

  // Workspaces ---------------------------------------------------------------
  const renderWorkspaces = async () => {
    await released(workspaces);
    replaceKeepFocus(
      workspaces,
      ...shell.wm.workspaces.map((ws) =>
        h(
          'button',
          {
            class: `nx-tb-ws${ws.current ? ' is-current' : ''}${ws.windows ? ' has-windows' : ''}`,
            type: 'button',
            'aria-pressed': String(ws.current),
            'aria-label': t('shell.workspaceN', { n: ws.index + 1, name: ws.name || '' }).trim(),
            'data-tooltip': ws.name || t('shell.workspaceN', { n: ws.index + 1, name: '' }).trim(),
            onclick: () => shell.wm.switchWorkspace(ws.index),
          },
          h('span'),
        ),
      ),
    );
  };

  // Network ------------------------------------------------------------------
  const renderNetwork = () => {
    const online = navigator.onLine;
    const label = t(online ? 'shell.online' : 'shell.offline');
    replace(network, icon(online ? 'online' : 'offline', { size: 16, label }));
    network.dataset.tooltip = label;
    network.classList.toggle('is-offline', !online);
  };
  addEventListener('online', renderNetwork);
  addEventListener('offline', renderNetwork);

  // Volume -------------------------------------------------------------------
  const renderVolume = () => {
    const muted = !!sys.settings.get('system', 'soundMuted');
    const level = /** @type {number} */ (sys.settings.get('system', 'soundMaster'));
    const name = muted || level === 0 ? 'volume-off' : level < 0.4 ? 'volume-low' : 'volume';
    replace(volumeBtn, icon(name, { size: 16 }));
    const label = muted ? t('shell.muted') : t('shell.volumeLevel', { level: Math.round(level * 100) });
    volumeBtn.setAttribute('aria-label', label);
    volumeBtn.dataset.tooltip = label;
  };
  volumeBtn.addEventListener('click', () => {
    const slider = h('input', {
      class: 'nx-slider',
      type: 'range',
      min: '0',
      max: '1',
      step: '0.05',
      'aria-label': t('shell.volume'),
    });
    const mute = h('input', { type: 'checkbox', role: 'switch' });
    let saving = 0;
    const sync = () => {
      if (saving) return; // an older value of a drag would pull the slider back
      slider.value = String(sys.settings.get('system', 'soundMaster'));
      mute.checked = !!sys.settings.get('system', 'soundMuted');
    };
    const save = async (/** @type {string} */ key, /** @type {number | boolean} */ value) => {
      saving++;
      try {
        await sys.settings.set('system', key, value);
      } finally {
        saving--;
        sync();
      }
    };
    sync();
    slider.addEventListener('input', () => save('soundMaster', Number(slider.value)));
    mute.addEventListener('change', () => save('soundMuted', mute.checked));
    openPopover(
      volumeBtn,
      h(
        'div',
        { class: 'nx-tb-volume' },
        h('div', { class: 'nx-tb-volume-row' }, icon('volume-low', { size: 16 }), slider, icon('volume', { size: 16 })),
        h('label', { class: 'nx-toggle' }, mute, h('span'), t('shell.mute')),
      ),
      { label: t('shell.volume'), onClose: sys.settings.onChange('system', '*', sync) },
    );
  });

  // Notifications bell -----------------------------------------------------
  const renderBell = async () => {
    const count = await sys.notifications.unreadCount();
    const dnd = sys.notifications.doNotDisturb;
    replace(
      bellBtn,
      icon(dnd ? 'bell-off' : 'bell', { size: 16 }),
      count ? h('span', { class: 'nx-badge', text: count > 99 ? '99+' : String(count) }) : '',
    );
    const label = t('shell.notificationsCount', { count });
    bellBtn.setAttribute('aria-label', label);
    bellBtn.dataset.tooltip = label;
  };

  // Clock + calendar ---------------------------------------------------------
  const renderClock = () => {
    const now = new Date();
    const label = `${sys.i18n.format.date(now, { weekday: 'short', day: 'numeric', month: 'short' })}  ${sys.i18n.format.time(now)}`;
    clockBtn.textContent = label;
    clockBtn.setAttribute('aria-label', `${label}, ${t('shell.calendar')}`);
  };
  clockBtn.addEventListener('click', () => openPopover(clockBtn, calendar(sys), { label: t('shell.calendar') }));
  const tick = () => {
    renderClock();
    setTimeout(tick, 60_000 - (Date.now() % 60_000) + 50);
  };

  // Profile ----------------------------------------------------------------
  const profile = sys.profile;
  const renderProfile = () => {
    profileBtn.innerHTML =
      profile.avatar.kind === 'identicon' ? identiconSvg(profile.avatar.seed, profile.accent, '#0b0e1a') : '';
    if (profile.avatar.kind === 'image') {
      const src = URL.createObjectURL(profile.avatar.image);
      const release = () => URL.revokeObjectURL(src);
      profileBtn.append(h('img', { src, alt: '', onload: release, onerror: release }));
    }
    profileBtn.dataset.tooltip = profile.name;
  };
  renderProfile();
  sys.bus.on('profile:updated', renderProfile);
  profileBtn.addEventListener('click', () =>
    openMenu(
      [
        { label: profile.name, icon: 'user', disabled: true },
        'separator',
        { label: t('shell.lock'), icon: 'lock', shortcut: 'Mod+L', run: () => shell.ui.lock?.lock() },
        { label: t('shell.switchProfile'), icon: 'users', run: () => shell.ui.lock?.switchProfile() },
        { label: t('shell.personalize'), icon: 'palette', run: () => shell.ui.personalize?.open() },
        'separator',
        { label: t('shell.logOut'), icon: 'log-out', run: () => shell.ui.lock?.logOut() },
      ],
      { anchor: profileBtn, label: t('shell.profileMenu') },
    ),
  );

  const renderAll = () => {
    renderActive();
    renderWorkspaces();
    renderNetwork();
    renderVolume();
    renderBell();
    renderClock();
    launcherBtn.setAttribute('aria-label', t('shell.launcher'));
    launcherBtn.dataset.tooltip = t('shell.launcher');
    workspaces.setAttribute('aria-label', t('shell.workspaces'));
    profileBtn.setAttribute('aria-label', t('shell.profileMenu'));
  };
  for (const type of ['window:focused', 'window:closed', 'window:opened', 'app:focused', 'app:blurred'])
    sys.bus.on(type, renderActive);
  // Menu changes of the focused window (setMenu) and maximize/restore re-label the window menu.
  sys.bus.on('window:changed', (/** @type {{ id?: string }} */ p) => p?.id === shell.wm.focusedId() && renderActive());
  for (const type of ['workspace:changed', 'window:opened', 'window:closed', 'window:moved'])
    sys.bus.on(type, renderWorkspaces);
  for (const type of ['notifications:history-changed', 'notification:shown', 'notifications:dnd-changed'])
    sys.bus.on(type, renderBell);
  sys.settings.onChange('system', '*', (_v, key) => {
    if (key.startsWith('sound')) renderVolume();
    if (key === 'doNotDisturb') renderBell();
  });
  sys.i18n.onChange(renderAll);
  renderAll();
  tick();
  return { element: bar, height: () => bar.offsetHeight };
}

/**
 * Month calendar (popover from the clock).
 * @param {import('../kernel/system.js').System} sys
 */
function calendar(sys) {
  const today = new Date();
  let view = new Date(today.getFullYear(), today.getMonth(), 1);
  const title = h('strong', { class: 'nx-tb-cal-title', 'aria-live': 'polite' });
  const grid = h('div', { class: 'nx-tb-cal-grid' });
  const nav = (/** @type {number} */ delta) => {
    view = new Date(view.getFullYear(), view.getMonth() + delta, 1);
    render();
  };
  const firstDay = () => firstDayOfWeek(sys.i18n.region ?? sys.i18n.locale) % 7; // 0 = Sunday
  function render() {
    title.textContent = sys.i18n.format.date(view, { month: 'long', year: 'numeric' });
    const cells = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(2024, 0, 7 + ((i + firstDay()) % 7)); // a week starting on Sunday
      cells.push(
        h('span', {
          class: 'nx-tb-cal-dow',
          text: sys.i18n.format.date(d, { weekday: 'narrow' }),
          title: sys.i18n.format.date(d, { weekday: 'long' }),
        }),
      );
    }
    const offset = (view.getDay() - firstDay() + 7) % 7;
    const days = new Date(view.getFullYear(), view.getMonth() + 1, 0).getDate();
    for (let i = 0; i < offset; i++) cells.push(h('span'));
    for (let d = 1; d <= days; d++) {
      const isToday =
        d === today.getDate() && view.getMonth() === today.getMonth() && view.getFullYear() === today.getFullYear();
      cells.push(
        h('span', {
          class: `nx-tb-cal-day${isToday ? ' is-today' : ''}`,
          'aria-current': isToday ? 'date' : undefined,
          text: String(d),
        }),
      );
    }
    replace(grid, ...cells);
  }
  render();
  return h(
    'div',
    { class: 'nx-tb-cal' },
    h(
      'div',
      { class: 'nx-tb-cal-head' },
      h(
        'button',
        {
          class: 'nx-icon-btn',
          type: 'button',
          'aria-label': sys.i18n.t('system', 'shell.previousMonth'),
          onclick: () => nav(-1),
        },
        icon('chevron-left', { size: 16 }),
      ),
      title,
      h(
        'button',
        {
          class: 'nx-icon-btn',
          type: 'button',
          'aria-label': sys.i18n.t('system', 'shell.nextMonth'),
          onclick: () => nav(1),
        },
        icon('chevron-right', { size: 16 }),
      ),
    ),
    grid,
    h('p', { class: 'nx-tb-cal-today', text: sys.i18n.format.date(today, { dateStyle: 'full' }) }),
  );
}
