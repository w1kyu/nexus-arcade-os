// @ts-check
// Nexus Clock: World clock (analog + digital), multiple named timers,
// stopwatch with lap recording and export, and time-zone meeting planner.
import { button, h, released, replace } from '../../ui/dom.js';
import { DEFAULT_CITIES, exportLapsText, formatStopwatchTime, getCityTime, planMeetingOverlap } from './model.js';
import './styles.css';

/**
 * Terminal command: `clock [world | meeting <city1> <city2> ...]`.
 * @type {Record<string, (ctx: import('../../kernel/types').HeadlessContext, io: import('../../kernel/types').TerminalIo) => Promise<number>>}
 */
export const terminal = {
  async clock(ctx, io) {
    const sub = io.args[0] ?? 'world';

    if (sub === 'world') {
      const now = new Date();
      io.out(`${ctx.i18n.t('cli.world', { count: DEFAULT_CITIES.length })}\n`);
      for (const c of DEFAULT_CITIES) {
        const { timeStr, dateStr } = getCityTime(now, c.timeZone, ctx.i18n.locale);
        io.out(`• ${c.name} (${c.country[ctx.i18n.locale]}): ${timeStr} · ${dateStr}\n`);
      }
      return 0;
    }

    if (sub === 'meeting') {
      let cities = DEFAULT_CITIES.filter((c) => ['berlin', 'new_york', 'tokyo'].includes(c.id));
      let names = io.args.slice(1).join(' ').toLowerCase();
      if (names) {
        cities = DEFAULT_CITIES.filter((c) => names.includes(c.name.toLowerCase()));
        for (const c of cities) names = names.replaceAll(c.name.toLowerCase(), '');
        const unknown = names.replaceAll(',', ' ').trim();
        if (unknown) {
          io.err(
            `${ctx.i18n.t('cli.unknownCity', { city: unknown, cities: DEFAULT_CITIES.map((c) => c.name).join(', ') })}\n`,
          );
          return 1;
        }
      }
      const chosenTzs = cities.map((c) => c.timeZone);
      const overlap = planMeetingOverlap(chosenTzs);
      const ideal = overlap.filter((o) => o.isIdeal);

      io.out(`${ctx.i18n.t('cli.meeting', { cities: cities.map((c) => c.name).join(', ') })}\n`);
      if (ideal.length === 0) {
        io.out(`${ctx.i18n.t('cli.noOverlap', { count: cities.length })}\n`);
      } else {
        io.out(`${ctx.i18n.t('cli.ideal', { hours: ideal.map((i) => `${i.utcHour}:00`).join(', ') })}\n`);
      }
      return 0;
    }

    io.err(`Unknown subcommand "${sub}". Try: clock [world | meeting]\n`);
    return 1;
  },
};

/** @type {import('../../kernel/types').AppModule['commands']} */
export const commands = {
  'clock.timer': (ctx) => ctx.commands.execute('shell.launchApp', { appId: 'nexus.clock', args: { tab: 'timers' } }),
  'clock.stopwatch': (ctx) =>
    ctx.commands.execute('shell.launchApp', { appId: 'nexus.clock', args: { tab: 'stopwatch' } }),
};

/**
 * @typedef {object} Timer
 * @property {string} id
 * @property {string} name
 * @property {number} totalSec
 * @property {number} remSec      seconds left while it does not run
 * @property {number} [endsAt]    set while it runs
 * @property {string} [jobId]     the scheduler job that reports the end
 */

const timerSeconds = (/** @type {Timer} */ t) =>
  t.endsAt ? Math.max(0, Math.ceil((t.endsAt - Date.now()) / 1000)) : t.remSec;

/**
 * @param {HTMLElement} root
 * @param {import('../../kernel/types').AppContext} ctx
 * @param {import('../../kernel/types').LaunchArgs} [args]
 */
export async function mount(root, ctx, args = {}) {
  /** @type {'world' | 'timers' | 'stopwatch' | 'meeting'} */
  let activeTab = args.tab === 'timers' || args.tab === 'stopwatch' ? args.tab : 'world';
  /** Updates the times on screen. The elements stay, so focus, scroll position and clicks are not lost. */
  let tick = () => {};

  // Stopwatch state
  const restored = /** @type {any} */ (args.restoredState ?? {});
  let swRunning = /** @type {boolean} */ (restored.running ?? false);
  let swElapsed = /** @type {number} */ (restored.elapsed ?? 0);
  let swLastTimestamp = /** @type {number} */ (restored.at ?? 0);
  /** @type {Array<{ lapIndex: number, lapTimeMs: number, overallTimeMs: number }>} */
  const swLaps = restored.laps ?? [];

  // Multi-timer state
  const timersCol = /** @type {import('../../kernel/types').Collection<Timer>} */ (ctx.storage.collection('timers'));
  /** @type {Timer[]} */
  let timers = await timersCol.all();
  if (!(await ctx.storage.kv.get('samplesAdded', false))) {
    await ctx.storage.kv.set('samplesAdded', true);
    if (!timers.length) {
      await timersCol.put({ id: '1', name: 'Pomodoro', totalSec: 25 * 60, remSec: 25 * 60 });
      await timersCol.put({ id: '2', name: ctx.i18n.t('timerTea'), totalSec: 3 * 60, remSec: 3 * 60 });
    }
    timers = await timersCol.all();
  }
  timersCol.onChange(async () => {
    timers = await timersCol.all();
    await released(container);
    if (activeTab === 'timers') render();
  });

  /** Starts, pauses or resets a timer. The system reports its end, also with the window closed. */
  async function setTimer(/** @type {Timer} */ t, /** @type {number} */ remSec, /** @type {boolean} */ running) {
    if (t.jobId) await ctx.scheduler.cancel(t.jobId);
    const endsAt = running ? Date.now() + remSec * 1000 : undefined;
    const jobId = endsAt
      ? await ctx.scheduler.schedule({ title: t.name, body: ctx.i18n.t('timerDone'), kind: 'alarm', at: endsAt })
      : undefined;
    await timersCol.put({ ...t, remSec, endsAt, jobId });
  }

  const container = h('div', { class: 'nx-clock' });
  replace(root, container);

  ctx.timers.setInterval(() => tick(), 1000);

  /** Stops the stopwatch tick (ctx.timers ends it with the window too). */
  /** @type {(() => void) | null} */
  let swInterval = null;
  let showStopwatch = () => {};
  /** Adds the time since the last tick, also the time that a reload took. */
  function runStopwatch() {
    swInterval = ctx.timers.setInterval(() => {
      const now = Date.now();
      swElapsed += now - swLastTimestamp;
      swLastTimestamp = now;
      showStopwatch();
    }, 50);
  }
  if (swRunning) runStopwatch();

  function render() {
    tick = () => {};
    const nav = h(
      'header',
      { class: 'nx-clock-nav' },
      h(
        'div',
        { style: { display: 'flex', flexWrap: 'wrap', gap: '6px' } },
        button({
          label: ctx.i18n.t('tabWorld'),
          variant: activeTab === 'world' ? 'primary' : 'secondary',
          size: 'small',
          onClick: () => {
            activeTab = 'world';
            render();
          },
        }),
        button({
          label: ctx.i18n.t('tabTimers'),
          variant: activeTab === 'timers' ? 'primary' : 'secondary',
          size: 'small',
          onClick: () => {
            activeTab = 'timers';
            render();
          },
        }),
        button({
          label: ctx.i18n.t('tabStopwatch'),
          variant: activeTab === 'stopwatch' ? 'primary' : 'secondary',
          size: 'small',
          onClick: () => {
            activeTab = 'stopwatch';
            render();
          },
        }),
        button({
          label: ctx.i18n.t('tabMeeting'),
          variant: activeTab === 'meeting' ? 'primary' : 'secondary',
          size: 'small',
          onClick: () => {
            activeTab = 'meeting';
            render();
          },
        }),
      ),
    );

    const body = h('div', { class: 'nx-clock-body' });

    if (activeTab === 'world') {
      renderWorldClock(body);
    } else if (activeTab === 'timers') {
      renderTimers(body);
    } else if (activeTab === 'stopwatch') {
      renderStopwatch(body);
    } else if (activeTab === 'meeting') {
      renderMeetingPlanner(body);
    }

    replace(container, nav, body);
  }

  function renderWorldClock(host) {
    const updates = [];
    const cards = DEFAULT_CITIES.map((city) => {
      const hands = ['hour', 'min', 'sec'].map((name) => h('div', { class: `nx-analog-hand nx-hand-${name}` }));
      const digital = h('div', { class: 'nx-clock-digital' });
      const date = h('div', { class: 'nx-clock-date' });
      updates.push(() => {
        const { timeStr, dateStr, hour, minute, second } = getCityTime(new Date(), city.timeZone, ctx.i18n.locale);
        [(hour % 12) * 30 + minute * 0.5, minute * 6, second * 6].forEach((deg, i) => {
          hands[i].style.transform = `rotate(${deg}deg)`;
        });
        digital.textContent = timeStr;
        date.textContent = dateStr;
      });

      return h(
        'div',
        { class: 'nx-clock-card' },
        h('div', { class: 'nx-analog-clock' }, ...hands, h('div', { class: 'nx-analog-center-dot' })),
        h('div', { class: 'nx-clock-city', text: city.name }),
        digital,
        date,
      );
    });
    tick = () => updates.forEach((update) => update());
    tick();

    const grid = h(
      'div',
      { class: 'nx-clock-grid', tabindex: '0', role: 'region', 'aria-label': ctx.i18n.t('tabWorld') },
      ...cards,
    );
    replace(host, grid);
  }

  function renderTimers(host) {
    const updates = [];
    const items = timers.map((t) => {
      const running = timerSeconds(t) > 0 && Boolean(t.endsAt);
      const time = h('span', {
        style: { fontSize: '24px', fontWeight: '700', fontFamily: 'monospace', color: '#ff8a3d' },
      });
      const update = () => {
        const left = timerSeconds(t);
        time.textContent = `${String(Math.floor(left / 60)).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}`;
        if (running && !left) renderTimers(host);
      };
      update();
      if (running) updates.push(update);

      return h(
        'div',
        {
          style: {
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '12px 16px',
            background: 'var(--nx-bg-surface, #1a1d26)',
            borderRadius: '8px',
            border: '1px solid var(--nx-border, #2d3342)',
          },
        },
        h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: '2px' } },
          h('strong', { text: t.name }),
          time,
        ),
        h(
          'div',
          { style: { display: 'flex', gap: '8px' } },
          button({
            label: running ? ctx.i18n.t('pause') : ctx.i18n.t('start'),
            variant: running ? 'secondary' : 'primary',
            onClick: () => setTimer(t, timerSeconds(t) || t.totalSec, !running),
          }),
          button({
            label: ctx.i18n.t('reset'),
            variant: 'secondary',
            onClick: () => setTimer(t, t.totalSec, false),
          }),
          button({
            icon: 'trash',
            title: ctx.i18n.t('deleteTimer'),
            onClick: async () => {
              if (t.jobId) await ctx.scheduler.cancel(t.jobId);
              await timersCol.delete(t.id);
            },
          }),
        ),
      );
    });

    tick = () => updates.forEach((update) => update());

    const addTimerBtn = button({
      label: ctx.i18n.t('newTimer'),
      icon: 'plus',
      variant: 'primary',
      onClick: async () => {
        const title = ctx.i18n.t('newTimer');
        const name = await ctx.dialog.prompt(ctx.i18n.t('timerName'), 'Timer', { title });
        if (name === null) return;
        const minutes = await ctx.dialog.prompt(ctx.i18n.t('timerMinutes'), '5', { title });
        if (minutes === null) return;
        const totalSec = Math.round(Number(minutes.replace(',', '.')) * 60);
        if (!(totalSec > 0)) {
          await ctx.dialog.alert(ctx.i18n.t('timerInvalid'), { title });
          return;
        }
        await timersCol.put({ id: crypto.randomUUID(), name: name.trim() || 'Timer', totalSec, remSec: totalSec });
      },
    });

    const wrap = h(
      'div',
      {
        style: { flex: '1', display: 'flex', flexDirection: 'column', padding: '20px', gap: '14px', overflowY: 'auto' },
      },
      h(
        'div',
        { style: { display: 'flex', justifyContent: 'space-between' } },
        h('strong', { text: ctx.i18n.t('tabTimers') }),
        addTimerBtn,
      ),
      ...items,
    );

    replace(host, wrap);
  }

  function renderStopwatch(host) {
    const timeDisplay = h('div', { class: 'nx-stopwatch-display', text: formatStopwatchTime(swElapsed) });
    showStopwatch = () => {
      timeDisplay.textContent = formatStopwatchTime(swElapsed);
    };

    const startBtn = button({
      label: swRunning ? ctx.i18n.t('pause') : ctx.i18n.t('start'),
      variant: swRunning ? 'secondary' : 'primary',
      onClick: () => {
        swRunning = !swRunning;
        if (swRunning) {
          swLastTimestamp = Date.now();
          runStopwatch();
        } else {
          swInterval?.();
        }
        ctx.window?.stateChanged();
        renderStopwatch(host);
      },
    });

    const lapBtn = button({
      label: ctx.i18n.t('lap'),
      onClick: () => {
        const prevTotal = swLaps.reduce((acc, l) => acc + l.lapTimeMs, 0);
        const lapTime = swElapsed - prevTotal;
        swLaps.unshift({
          lapIndex: swLaps.length + 1,
          lapTimeMs: lapTime,
          overallTimeMs: swElapsed,
        });
        ctx.window?.stateChanged();
        renderStopwatch(host);
      },
    });

    const resetBtn = button({
      label: ctx.i18n.t('reset'),
      variant: 'secondary',
      onClick: () => {
        swRunning = false;
        swInterval?.();
        swElapsed = 0;
        swLaps.length = 0;
        ctx.window?.stateChanged();
        renderStopwatch(host);
      },
    });

    const exportBtn = button({
      label: ctx.i18n.t('exportLaps'),
      onClick: async () => {
        await ctx.clipboard.writeText(exportLapsText(swLaps, ctx.i18n));
        ctx.notify({ title: ctx.i18n.t('lapsCopied'), level: 'success' });
      },
    });
    lapBtn.disabled = !swRunning;
    exportBtn.disabled = swLaps.length === 0;

    const lapsList = h(
      'div',
      { class: 'nx-stopwatch-laps' },
      ...swLaps.map((l) =>
        h(
          'div',
          {
            style: {
              display: 'flex',
              justifyContent: 'space-between',
              padding: '6px 12px',
              borderBottom: '1px solid var(--nx-border-subtle, #212631)',
              fontSize: '13px',
              fontFamily: 'monospace',
            },
          },
          h('span', { text: `${ctx.i18n.t('lap')} ${l.lapIndex}` }),
          h('span', { style: { color: '#ff8a3d' }, text: formatStopwatchTime(l.lapTimeMs) }),
          h('span', { style: { color: 'var(--nx-text-muted, #7d8590)' }, text: formatStopwatchTime(l.overallTimeMs) }),
        ),
      ),
    );

    const controls = h(
      'div',
      { style: { display: 'flex', flexWrap: 'wrap', gap: '10px' } },
      startBtn,
      lapBtn,
      resetBtn,
      exportBtn,
    );

    const wrap = h('div', { class: 'nx-stopwatch-wrap' }, timeDisplay, controls, lapsList);
    replace(host, wrap);
  }

  function renderMeetingPlanner(host) {
    const selectedTzs = ['Europe/Berlin', 'America/New_York', 'Asia/Tokyo'];
    const overlap = planMeetingOverlap(selectedTzs);
    const ideal = overlap.filter((o) => o.isIdeal);

    const header = h(
      'div',
      { class: 'nx-meeting-row' },
      h('strong', { text: ctx.i18n.t('city') }),
      ...Array.from({ length: 24 }, (_, i) =>
        h('div', {
          style: { textAlign: 'center', fontSize: '10px', color: 'var(--nx-text-muted, #7d8590)' },
          text: `${i}h`,
        }),
      ),
    );

    const rows = selectedTzs.map((tz) => {
      const cityName = tz.split('/')[1].replace(/_/g, ' ');
      const cells = overlap.map((item) => {
        const localH = item.cityHours[tz];
        const isWork = localH >= 9 && localH < 18;
        const isNight = localH >= 22 || localH < 7;
        return h('div', {
          class: `nx-meeting-cell${isWork ? ' is-work' : isNight ? ' is-night' : ''}`,
          text: String(localH),
          title: `${cityName}: ${localH}:00`,
        });
      });
      return h(
        'div',
        { class: 'nx-meeting-row' },
        h('span', { style: { fontSize: '11px', fontWeight: '600' }, text: cityName }),
        ...cells,
      );
    });

    const idealBanner = h(
      'div',
      {
        style: { padding: '12px', background: 'var(--nx-bg-surface, #1a1d26)', borderRadius: '6px', fontSize: '13px' },
      },
      ideal.length > 0
        ? h('span', {
            style: { color: '#4ade80' },
            text: `${ctx.i18n.t('idealTime')} ${ideal.map((i) => `${i.utcHour}:00 UTC`).join(', ')}`,
          })
        : h('span', { style: { color: '#ff8a3d' }, text: ctx.i18n.t('noIdealTime') }),
    );

    const grid = h('div', { class: 'nx-meeting-grid' }, idealBanner, header, ...rows);
    replace(host, grid);
  }

  render();

  return {
    saveState: () => ({ running: swRunning, elapsed: swElapsed, at: swLastTimestamp, laps: swLaps }),
  };
}
