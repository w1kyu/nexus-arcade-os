// @ts-check
// Nexus Calendar (4.3): Day, Week, Month, Year, and Agenda views; mini-month navigator;
// multiple calendars; pointer drag-to-create / drag-to-move / drag-edge-to-resize;
// recurring events with single-instance & this-and-following exceptions;
// overlays for Tasks, Timetable, and German public holidays; RFC 5545 .ics import/export.
import { formatLocalDate, onNewDay } from '../../ui/dates.js';
import { button, h, iconButton, released, replace } from '../../ui/dom.js';
import { createAppFrame } from '../../ui/frame/app-frame.js';
import { joinPath } from '../../ui/paths.js';
import { changedFields, updateRecord } from '../../ui/record-form.js';
import {
  addDays,
  applyRecurringEdit,
  computeGermanHolidays,
  deleteRecurringOccurrence,
  expandEventsInRange,
  fromClock,
  getISOWeekNumber,
  occursOn,
  parseEventQuickAdd,
  parseICS,
  parseLocalDate,
  serializeICS,
  sideBySide,
  startOfWeek,
  toClock,
  withValidEnd,
} from './model.js';
import './styles.css';

/** @typedef {import('./model.js').CalendarEvent} CalendarEvent */
/** @typedef {import('./model.js').CalendarSource} CalendarSource */
/** @typedef {import('./model.js').ExpandedOccurrence} ExpandedOccurrence */

const CALENDAR_COLORS = ['cyan', 'emerald', 'purple', 'amber', 'rose', 'blue'];

/**
 * Sets the reminders of an event, in place of those set before. The occurrences between two exceptions share
 * one repeating job, so that they ring also when Calendar is closed.
 * @param {import('../../kernel/types').HeadlessContext} ctx
 * @param {CalendarEvent} ev
 */
function syncEventReminders(ctx, ev) {
  // One after the other: two at once for the same event would leave the reminders of both.
  return (syncing = syncing.catch(() => {}).then(() => setEventReminders(ctx, ev)));
}
let syncing = Promise.resolve();

/** @param {import('../../kernel/types').HeadlessContext} ctx @param {CalendarEvent} ev */
async function setEventReminders(ctx, ev) {
  await cancelEventReminders(ctx, ev.id);
  const rec = ev.recurrence;
  const exceptions = [...(ev.exdates ?? []), ...Object.keys(ev.overrides ?? {})];
  // shortcut: rings for 10 years, or 24 times where `sameDay` fails; opening Calendar after that sets new jobs.
  const end = rec ? formatLocalDate(addDays(new Date(), 3660)) : '9999-12-31';
  const upcoming = expandEventsInRange([ev], formatLocalDate(), end);
  for (const mins of new Set([ev, ...Object.values(ev.overrides ?? {})].flatMap((own) => own.reminders ?? []))) {
    const fireAt = (/** @type {ExpandedOccurrence} */ occ) => {
      const at = new Date(`${occ.startDate}T${occ.startTime}`);
      return at.setMinutes(at.getMinutes() - mins); // on the clock, as the rules of the scheduler
    };
    const hasDays = rec?.byDay || rec?.byMonthDay;
    /** The scheduler rings on the last day of a month without the 31st; those months have no event. */
    const sameDay = (/** @type {ExpandedOccurrence} */ occ) => {
      const day = parseLocalDate(occ.startDate);
      const month = new Date(fireAt(occ)).getMonth();
      return (
        rec?.freq === 'weekly' ||
        (!hasDays &&
          (rec?.freq === 'daily' ||
            (month === day.getMonth() && day.getDate() <= 28) ||
            (rec?.freq === 'yearly' && month !== 1)))
      );
    };
    /** @type {Map<string, ExpandedOccurrence[]>} */
    const groups = new Map();
    for (const occ of upcoming) {
      if (occ.allDay || !occ.reminders?.includes(mins) || !(fireAt(occ) > Date.now())) continue;
      const date = occ.occurrenceDate;
      const single = !rec || (rec.interval ?? 1) > 1000 || ev.overrides?.[date] || !sameDay(occ);
      if (single && rec && !ev.overrides?.[date] && groups.size >= 24) continue;
      const weekday = rec?.freq === 'weekly' ? parseLocalDate(date).getDay() : '';
      const key = single ? date : `${exceptions.filter((d) => d < date).length}/${weekday}`;
      if (!groups.get(key)?.push(occ)) groups.set(key, [occ]);
    }
    for (const occs of groups.values()) {
      const next = occs[0];
      const at = fireAt(next);
      const days = Math.round(
        (+parseLocalDate(next.startDate) - +parseLocalDate(formatLocalDate(new Date(at)))) / 86400000,
      );
      const day =
        occs.length > 1
          ? new Intl.RelativeTimeFormat(ctx.i18n.locale, { numeric: 'auto' }).format(days, 'day')
          : next.startDate;
      await ctx.scheduler.schedule({
        at,
        title: next.title,
        body: `${day} ${next.startTime}${next.location ? ` · ${next.location}` : ''}`,
        ...(rec && occs.length > 1
          ? { rule: { freq: rec.freq, interval: rec.interval ?? 1, until: fireAt(occs[occs.length - 1]) } }
          : {}),
        command: 'shell.launchApp',
        args: {
          appId: 'nexus.calendar',
          // A job for many days has no single date.
          args: { ...(occs.length > 1 ? {} : { focusDate: next.startDate }), selectEventId: ev.id },
        },
      });
    }
  }
}

/** @param {import('../../kernel/types').HeadlessContext} ctx @param {string} eventId */
async function cancelEventReminders(ctx, eventId) {
  for (const job of /** @type {any[]} */ (await ctx.scheduler.list())) {
    if (job.args?.args?.selectEventId === eventId) await ctx.scheduler.cancel(job.id);
  }
}

/**
 * Saves a new event with its reminder, also while the Calendar window is closed.
 * @param {import('../../kernel/types').HeadlessContext} ctx
 * @param {Partial<CalendarEvent> & Pick<CalendarEvent, 'title' | 'startDate'>} fields
 */
async function addEvent(ctx, fields) {
  const now = Date.now();
  /** @type {CalendarEvent} */
  const ev = {
    id: crypto.randomUUID(),
    calendarId: 'personal',
    location: '',
    description: '',
    allDay: false,
    endDate: fields.startDate,
    startTime: '09:00',
    endTime: '10:00',
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Berlin',
    recurrence: null,
    exdates: [],
    overrides: {},
    reminders: [15],
    createdAt: now,
    updatedAt: now,
    ...fields,
  };
  await ctx.storage.collection('events').put(ev);
  await syncEventReminders(ctx, ev);
  return ev;
}

/**
 * Terminal command handler: `cal [agenda | add <text>]`.
 * @type {Record<string, (ctx: import('../../kernel/types').HeadlessContext, io: import('../../kernel/types').TerminalIo) => Promise<number>>}
 */
export const terminal = {
  async 'cal-events'(ctx, io) {
    const eventsCol = /** @type {import('../../kernel/types').Collection<CalendarEvent>} */ (
      ctx.storage.collection('events')
    );
    const sub = io.args[0] ?? 'agenda';
    if (sub === 'add') {
      const raw = io.args.slice(1).join(' ');
      if (!raw) {
        io.err('Usage: cal-events add <text>\n');
        return 1;
      }
      const created = await addEvent(ctx, parseEventQuickAdd(raw, new Date(), ctx.i18n.t('newEvent')));
      io.out(
        `${ctx.i18n.t('cli.added', { title: created.title, date: created.startDate, time: created.startTime })}\n`,
      );
      return 0;
    }
    if (sub !== 'agenda') {
      io.err('Usage: cal-events [agenda | add <text>]\n');
      return 1;
    }

    const all = await eventsCol.all();
    const today = formatLocalDate(new Date());
    const nextMonth = formatLocalDate(addDays(new Date(), 30));
    const occs = expandEventsInRange(all, today, nextMonth);
    if (!occs.length) {
      io.out(`${ctx.i18n.t('cli.none')}\n`);
      return 0;
    }
    for (const o of occs) {
      const timeLabel = o.allDay ? ctx.i18n.t('cli.allDay') : `${o.startTime}-${o.endTime}`;
      io.out(`${o.startDate} [${timeLabel}] ${o.title}${o.location ? ` @ ${o.location}` : ''}\n`);
    }
    return 0;
  },
};

/** @type {import('../../kernel/types').AppModule['commands']} */
export const commands = {
  'calendar.newEvent': (ctx) =>
    ctx.commands.execute('shell.launchApp', { appId: 'nexus.calendar', args: { createNew: true } }),
  // `duration` is in minutes; without a time the event lasts all day.
  'calendar.create': (ctx, args) => {
    const { title, date, time, duration = 60 } = /** @type {any} */ (args);
    if (!time) return addEvent(ctx, { title, startDate: date, allDay: true });
    const start = toClock(date, time);
    const [startDate, startTime] = fromClock(start);
    const [endDate, endTime] = fromClock(start + duration);
    return addEvent(ctx, { title, startDate, startTime, endDate, endTime });
  },
};

/**
 * Mounts the Calendar window.
 * @param {HTMLElement} container
 * @param {import('../../kernel/types').AppContext} ctx
 * @param {import('../../kernel/types').LaunchArgs} args
 */
export async function mount(container, ctx, args = {}) {
  const t = (/** @type {string} */ k, /** @type {Record<string, unknown>} */ v) => ctx.i18n.t(k, v);
  const eventsCol = /** @type {import('../../kernel/types').Collection<CalendarEvent>} */ (
    ctx.storage.collection('events')
  );
  const calendarsCol = /** @type {import('../../kernel/types').Collection<CalendarSource>} */ (
    ctx.storage.collection('calendars')
  );

  /** @type {CalendarSource[]} */
  let calendars = [];
  /** @type {CalendarEvent[]} */
  let events = [];
  /** @type {Array<{ id: string, title: string, dueDate: string, dueTime: string | null, completed: boolean }>} */
  let taskOverlayItems = [];
  /** @type {Array<{ id: string, title: string, dayOfWeek: number, startTime: string, endTime: string, room: string, biweeklyFrom?: string }>} */
  let timetableOverlayItems = [];

  const restored = /** @type {any} */ (args.restoredState ?? {});
  const state = {
    view: /** @type {'day' | 'week' | 'month' | 'year' | 'agenda'} */ (restored.view ?? 'week'),
    cursorDate: /** @type {string} */ (restored.cursorDate ?? formatLocalDate(new Date())),
    miniMonthDate: /** @type {string} */ (restored.miniMonthDate ?? formatLocalDate(new Date())),
    searchQuery: /** @type {string} */ (restored.searchQuery ?? ''),
    showTasksOverlay: /** @type {boolean} */ (restored.showTasksOverlay ?? true),
    showTimetableOverlay: /** @type {boolean} */ (restored.showTimetableOverlay ?? true),
    showHolidaysOverlay: /** @type {boolean} */ (restored.showHolidaysOverlay ?? true),
    holidayState: /** @type {string} */ (ctx.settings.get('holidayState') || 'HE'),
    weekStart: /** @type {0 | 1} */ (ctx.settings.get('weekStart') === 'sunday' ? 0 : 1),
    selectedOccurrence: /** @type {ExpandedOccurrence | null} */ (null),
  };

  async function loadExternalOverlays() {
    try {
      const snapPath = joinPath(String(ctx.fs.home), '.config/tasks-snapshot.json');
      if (await ctx.fs.exists(snapPath)) {
        const parsed = JSON.parse(await ctx.fs.readText(snapPath));
        taskOverlayItems = Array.isArray(parsed.tasks) ? parsed.tasks.filter((tk) => tk.dueDate && !tk.completed) : [];
      }
    } catch {
      taskOverlayItems = [];
    }

    try {
      const ttPath = joinPath(String(ctx.fs.home), '.config/timetable-snapshot.json');
      if (await ctx.fs.exists(ttPath)) {
        const parsed = JSON.parse(await ctx.fs.readText(ttPath));
        timetableOverlayItems = Array.isArray(parsed.slots) ? parsed.slots : [];
      }
    } catch {
      timetableOverlayItems = [];
    }
  }

  async function loadData() {
    calendars = await calendarsCol.all();
    events = await eventsCol.all();

    const firstRun = !calendars.length;
    if (firstRun) {
      /** @type {CalendarSource[]} */
      const defaults = [
        { id: 'personal', name: ctx.i18n.locale === 'de' ? 'Persönlich' : 'Personal', color: 'cyan', visible: true },
        { id: 'uni', name: ctx.i18n.locale === 'de' ? 'Studium' : 'University', color: 'emerald', visible: true },
        { id: 'work', name: ctx.i18n.locale === 'de' ? 'Arbeit' : 'Work', color: 'purple', visible: true },
      ];
      for (const c of defaults) await calendarsCol.put(c);
      calendars = defaults;
    }

    if (firstRun && !events.length) {
      const todayStr = formatLocalDate(new Date());
      const tomorrowStr = formatLocalDate(addDays(new Date(), 1));
      const now = Date.now();
      /** @type {CalendarEvent[]} */
      const seeded = [
        {
          id: crypto.randomUUID(),
          calendarId: 'uni',
          title: ctx.i18n.locale === 'de' ? 'Vorlesung Betriebssysteme' : 'Operating Systems Lecture',
          location: 'H1',
          description: 'Kernel scheduling & virtual memory.',
          allDay: false,
          startDate: todayStr,
          endDate: todayStr,
          startTime: '10:00',
          endTime: '11:30',
          timeZone: 'Europe/Berlin',
          recurrence: { freq: 'weekly', interval: 1 },
          exdates: [],
          overrides: {},
          reminders: [15],
          createdAt: now,
          updatedAt: now,
        },
        {
          id: crypto.randomUUID(),
          calendarId: 'personal',
          title: ctx.i18n.locale === 'de' ? 'Lerngruppe in der Bibliothek' : 'Study group at Library',
          location: 'Room 2.04',
          description: '',
          allDay: false,
          startDate: tomorrowStr,
          endDate: tomorrowStr,
          startTime: '14:00',
          endTime: '16:00',
          timeZone: 'Europe/Berlin',
          recurrence: null,
          exdates: [],
          overrides: {},
          reminders: [30],
          createdAt: now,
          updatedAt: now,
        },
      ];
      for (const ev of seeded) await eventsCol.put(ev);
      events = seeded;
    }

    await loadExternalOverlays();
  }

  /**
   * Computes all occurrences (calendar events + enabled overlays) in `[startStr, endStr]`.
   * @param {string} startStr
   * @param {string} endStr
   * @returns {ExpandedOccurrence[]}
   */
  function getOccurrencesInRange(startStr, endStr) {
    /** @type {Record<string, { color: string, visible: boolean }>} */
    const calMap = {};
    for (const c of calendars) {
      calMap[c.id] = { color: c.color, visible: c.visible };
    }
    const list = expandEventsInRange(events, startStr, endStr, calMap);

    // Holidays overlay
    if (state.showHolidaysOverlay) {
      const y1 = Number.parseInt(startStr.slice(0, 4), 10);
      const y2 = Number.parseInt(endStr.slice(0, 4), 10);
      for (let y = y1; y <= y2; y++) {
        for (const hol of computeGermanHolidays(y, state.holidayState)) {
          if (hol.date >= startStr && hol.date <= endStr) {
            list.push({
              occurrenceId: `holiday:${hol.date}:${hol.titleDe}`,
              eventId: `holiday:${hol.date}`,
              occurrenceDate: hol.date,
              calendarId: 'holidays',
              title: `🎉 ${ctx.i18n.locale === 'de' ? hol.titleDe : hol.titleEn}`,
              location: state.holidayState,
              description: '',
              allDay: true,
              startDate: hol.date,
              endDate: hol.date,
              startTime: '00:00',
              endTime: '23:59',
              color: 'amber',
              isRecurring: false,
              kind: 'holiday',
            });
          }
        }
      }
    }

    // Tasks overlay
    if (state.showTasksOverlay) {
      for (const tk of taskOverlayItems) {
        if (tk.dueDate >= startStr && tk.dueDate <= endStr) {
          const hasTime = Boolean(tk.dueTime);
          const st = tk.dueTime || '09:00';
          const [hr, mn] = st.split(':').map((n) => Number.parseInt(n, 10));
          const endHr = String(Math.min(23, (hr || 9) + 1)).padStart(2, '0');
          list.push({
            occurrenceId: `task:${tk.id}`,
            eventId: `task:${tk.id}`,
            occurrenceDate: tk.dueDate,
            calendarId: 'tasks',
            title: `☑ ${tk.title}`,
            location: '',
            description: '',
            allDay: !hasTime,
            startDate: tk.dueDate,
            endDate: tk.dueDate,
            startTime: st,
            endTime: `${endHr}:${String(mn || 0).padStart(2, '0')}`,
            color: 'rose',
            isRecurring: false,
            kind: 'task',
          });
        }
      }
    }

    // Timetable overlay
    if (state.showTimetableOverlay && timetableOverlayItems.length) {
      let cur = parseLocalDate(startStr);
      const endD = parseLocalDate(endStr);
      while (cur <= endD) {
        const dStr = formatLocalDate(cur);
        const dow = cur.getDay();
        for (const slot of timetableOverlayItems) {
          const weeks = slot.biweeklyFrom ? Math.round((+cur - +parseLocalDate(slot.biweeklyFrom)) / 604800000) : 0;
          if (slot.dayOfWeek === dow && weeks % 2 === 0) {
            list.push({
              occurrenceId: `tt:${slot.id}@${dStr}`,
              eventId: `tt:${slot.id}`,
              occurrenceDate: dStr,
              calendarId: 'timetable',
              title: `🎓 ${slot.title}`,
              location: slot.room || '',
              description: '',
              allDay: false,
              startDate: dStr,
              endDate: dStr,
              startTime: slot.startTime || '08:00',
              endTime: slot.endTime || '09:30',
              color: 'blue',
              isRecurring: true,
              kind: 'timetable',
            });
          }
        }
        cur = addDays(cur, 1);
      }
    }

    const q = state.searchQuery.trim().toLowerCase();
    const filtered = q
      ? list.filter(
          (o) =>
            o.title.toLowerCase().includes(q) ||
            o.location.toLowerCase().includes(q) ||
            o.description.toLowerCase().includes(q),
        )
      : list;

    return filtered.sort((a, b) => {
      if (a.startDate !== b.startDate) return a.startDate.localeCompare(b.startDate);
      if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
      return a.startTime.localeCompare(b.startTime);
    });
  }

  // DOM skeleton
  const sidebarEl = h('aside', { class: 'nx-cal-sidebar' });
  const mainEl = h('main', { class: 'nx-cal-main' });
  /**
   * The open form. `save` returns the ids of the stored events (two when it cut a series), or null when that failed.
   * @type {{ occ: ExpandedOccurrence, isDirty(): boolean, save(): Promise<string[] | null>, draft(): object } | null}
   */
  let form = null;
  const inspectorEl = h('aside', { class: 'nx-cal-inspector', oninput: () => ctx.window?.stateChanged() });
  // App frame (phase 14.5): the sidebar becomes a sheet in narrow windows and on phones.
  const frame = createAppFrame({
    label: ctx.i18n.t('appTitle'),
    locale: () => ctx.i18n.locale,
    sidebar: sidebarEl,
    content: mainEl,
    bare: true,
  });
  const rootEl = h('div', { class: 'nx-cal' }, frame.root);
  container.append(rootEl);

  /**
   * Makes the element of an event a button for the keyboard. Not a <button>: the cards contain a drag handle.
   * @param {ExpandedOccurrence} occ
   */
  const keyboardButton = (occ) =>
    occ.kind === 'event'
      ? {
          tabindex: '0',
          role: 'button',
          'data-occurrence': occ.occurrenceId,
          onkeydown: (/** @type {KeyboardEvent} */ e) => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            e.preventDefault();
            void openOccurrence(occ, true);
          },
        }
      : {};
  const focusedOccurrence = () =>
    /** @type {HTMLElement | null} */ (mainEl.querySelector('[data-occurrence]:focus'))?.dataset.occurrence;
  /** @param {string} [id] */
  const focusOccurrence = (id) =>
    id && /** @type {HTMLElement | null} */ (mainEl.querySelector(`[data-occurrence="${CSS.escape(id)}"]`))?.focus();

  /**
   * Shows an event in the form at once; input in the form is lost. @see openOccurrence
   * @param {ExpandedOccurrence | null} occ @param {Record<string, any>} [draft]  input from before a reload
   */
  function selectOccurrence(occ, draft) {
    const closed = inspectorEl.contains(document.activeElement) ? state.selectedOccurrence : null;
    state.selectedOccurrence = occ;
    form = null;
    ctx.window?.stateChanged();
    if (occ && occ.kind === 'event') {
      rootEl.classList.add('has-inspector');
      if (!inspectorEl.parentElement) rootEl.append(inspectorEl);
      renderInspector(draft);
    } else {
      rootEl.classList.remove('has-inspector');
      inspectorEl.remove();
      focusOccurrence(closed?.occurrenceId);
    }
  }

  /**
   * An occurrence as it is stored now.
   * @param {Pick<ExpandedOccurrence, 'occurrenceDate' | 'startDate' | 'endDate'>} occ
   * @param {string[]} ids  the event, or both parts of a series that was cut
   */
  const findOccurrence = ({ occurrenceDate, startDate, endDate }, ids) =>
    expandEventsInRange(
      events.filter((e) => ids.includes(e.id)),
      startDate,
      endDate,
    ).find((o) => o.occurrenceDate === occurrenceDate);

  /** Opens an event. Stores the input of the form before. @param {ExpandedOccurrence} occ @param {boolean} [focus] */
  async function openOccurrence(occ, focus) {
    if (form?.isDirty()) {
      if (form.occ.occurrenceId !== occ.occurrenceId) {
        const { eventId } = form.occ;
        const saved = await form.save();
        if (!saved) return;
        selectOccurrence(
          occ.kind === 'event' ? (findOccurrence(occ, occ.eventId === eventId ? saved : [occ.eventId]) ?? null) : occ,
        );
      }
    } else {
      selectOccurrence(occ);
    }
    if (focus) inspectorEl.querySelector('input')?.focus();
  }

  /**
   * Creates a new event and opens it in the inspector.
   * @param {Partial<CalendarEvent>} [defaults]
   */
  async function createAndSelectEvent(defaults = {}) {
    const ev = await addEvent(ctx, {
      calendarId: calendars.find((c) => c.visible)?.id ?? 'personal',
      title: ctx.i18n.t('newEvent'),
      startDate: state.cursorDate,
      ...defaults,
    });
    events = [...events.filter((e) => e.id !== ev.id), ev]; // a reload may have it already
    renderMain();
    const occs = expandEventsInRange([ev], ev.startDate, ev.endDate);
    if (occs[0]) await openOccurrence(occs[0]);
  }

  function renderMiniMonth() {
    const cur = parseLocalDate(state.miniMonthDate);
    const year = cur.getFullYear();
    const month = cur.getMonth();
    const monthLabel = cur.toLocaleDateString(ctx.i18n.locale === 'de' ? 'de-DE' : 'en-US', {
      month: 'short',
      year: 'numeric',
    });

    const firstOfMonth = new Date(year, month, 1, 12, 0, 0, 0);
    const gridStart = startOfWeek(firstOfMonth, state.weekStart);
    const todayStr = formatLocalDate(new Date());

    const dowLabels =
      state.weekStart === 1
        ? ctx.i18n.locale === 'de'
          ? ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']
          : ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']
        : ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

    const cells = [];
    for (const dl of dowLabels) {
      cells.push(h('div', { class: 'nx-cal-mini-dow', text: dl }));
    }

    for (let i = 0; i < 42; i++) {
      const d = addDays(gridStart, i);
      const dStr = formatLocalDate(d);
      const isOutside = d.getMonth() !== month;
      const isToday = dStr === todayStr;
      const isSelected = dStr === state.cursorDate;
      cells.push(
        h('button', {
          type: 'button',
          class: `nx-cal-mini-day${isOutside ? ' is-outside' : ''}${isToday ? ' is-today' : ''}${isSelected ? ' is-selected' : ''}`,
          text: String(d.getDate()),
          onclick: () => {
            state.cursorDate = dStr;
            state.miniMonthDate = dStr;
            renderSidebar();
            renderMain();
          },
        }),
      );
    }

    return h(
      'div',
      { class: 'nx-cal-mini' },
      h(
        'div',
        { class: 'nx-cal-mini-head' },
        iconButton({
          icon: 'chevron-left',
          label: t('previousMonth'),
          onClick: () => {
            const prev = new Date(year, month - 1, 1, 12, 0, 0, 0);
            state.miniMonthDate = formatLocalDate(prev);
            ctx.window?.stateChanged();
            renderSidebar();
          },
        }),
        h('span', { text: monthLabel }),
        iconButton({
          icon: 'chevron-right',
          label: t('nextMonth'),
          onClick: () => {
            const next = new Date(year, month + 1, 1, 12, 0, 0, 0);
            state.miniMonthDate = formatLocalDate(next);
            ctx.window?.stateChanged();
            renderSidebar();
          },
        }),
      ),
      h('div', { class: 'nx-cal-mini-grid' }, ...cells),
    );
  }

  /** @param {CalendarSource} cal */
  async function renameCalendar(cal) {
    const name = await ctx.dialog.prompt(t('calendarNamePrompt'), cal.name, { title: t('renameCalendar') });
    if (!name?.trim()) return;
    cal.name = name.trim();
    await calendarsCol.update(cal.id, { name: cal.name });
    renderSidebar();
  }

  /** Puts stored events into the list of this window. @param {CalendarEvent[]} stored */
  function showEvents(stored) {
    const added = stored.filter(({ id }) => !events.some((ev) => ev.id === id));
    events = [...events.map((ev) => stored.find(({ id }) => id === ev.id) ?? ev), ...added];
  }

  /**
   * Applies `change` to the event as it is stored now, and tells the user when that fails.
   * @param {CalendarEvent} event
   * @param {(ev: CalendarEvent) => ReturnType<typeof applyRecurringEdit>} change
   * @param {string} name
   * @returns {Promise<CalendarEvent[] | null>}  the event, and the new one when a series was cut; null: not saved
   */
  async function editEvent(event, change, name) {
    for (;;) {
      const found = await eventsCol.get(event.id);
      const before = found ?? event; // updateRecord reports a deleted one
      const { updated, created: added } = change(before);
      const created = found && added;
      let isCurrent = false;
      let stored;
      try {
        // First the new part of a cut series: a stop between the two must not lose events.
        if (created) await eventsCol.put(created);
        stored = await updateRecord(ctx, eventsCol, event.id, (ev) => {
          isCurrent = JSON.stringify(ev) === JSON.stringify(before);
          return isCurrent ? updated : {};
        });
      } catch (error) {
        ctx.log.warn('Could not save the event', error);
        if (created) await eventsCol.delete(created.id).catch(() => {});
        void ctx.dialog.alert(t('saveFailed', { name }));
        return null;
      }
      if (stored && isCurrent) return created ? [stored, created] : [stored];
      if (created) await eventsCol.delete(created.id);
      if (!stored) return null;
    }
  }

  /** Deletes a calendar; its events move to the calendar "personal". @param {CalendarSource} cal */
  async function deleteCalendar(cal) {
    // One occurrence of a series can be in another calendar.
    const own = (/** @type {CalendarEvent} */ ev) =>
      [ev, ...Object.values(ev.overrides ?? {})].some((part) => part.calendarId === cal.id);
    const move = (/** @type {any} */ part) => (part.calendarId === cal.id ? { ...part, calendarId: 'personal' } : part);
    const target = calendars.find((c) => c.id === 'personal')?.name ?? '';
    const question = t('confirmDeleteCalendar', { name: cal.name, target, count: events.filter(own).length });
    if (!(await ctx.dialog.confirm(question))) return;
    if (form?.isDirty() && !(await form.save())) return;
    // Also the events that another window has just added.
    for (const { id } of (await eventsCol.all()).filter(own)) {
      await updateRecord(ctx, eventsCol, id, (ev) => ({
        ...move(ev),
        overrides: Object.fromEntries(Object.entries(ev.overrides ?? {}).map(([date, part]) => [date, move(part)])),
        updatedAt: Date.now(),
      }));
    }
    await calendarsCol.delete(cal.id);
    events = await eventsCol.all();
    calendars = calendars.filter((c) => c.id !== cal.id);
    selectOccurrence(null); // the form still lists the calendar
    renderSidebar();
    renderMain();
  }

  function renderSidebar() {
    const stateSelect = /** @type {HTMLSelectElement} */ (
      h(
        'select',
        {
          class: 'nx-select',
          'aria-label': t('holidayState'),
          onchange: () => {
            state.holidayState = stateSelect.value;
            void ctx.settings.set('holidayState', state.holidayState);
            renderMain();
          },
        },
        ...['HE', 'BW', 'BY', 'BE', 'NW', 'HH', 'SN'].map((code) =>
          h('option', { value: code, selected: state.holidayState === code, text: code }),
        ),
      )
    );

    replace(
      sidebarEl,
      button({
        label: t('newEvent'),
        icon: 'plus',
        variant: 'primary',
        onClick: () => void createAndSelectEvent(),
      }),
      renderMiniMonth(),
      h(
        'div',
        { class: 'nx-cal-section-head' },
        h('span', { text: t('calendars') }),
        iconButton({
          icon: 'plus',
          label: t('newCalendar'),
          onClick: async () => {
            const name = await ctx.dialog.prompt(t('calendarNamePrompt'), '', { title: t('newCalendar') });
            if (!name || !name.trim()) return;
            /** @type {CalendarSource} */
            const cal = {
              id: crypto.randomUUID(),
              name: name.trim(),
              color: CALENDAR_COLORS[calendars.length % CALENDAR_COLORS.length],
              visible: true,
            };
            await calendarsCol.put(cal);
            calendars.push(cal);
            renderSidebar();
            renderMain();
          },
        }),
      ),
      h(
        'div',
        { class: 'nx-cal-source-list' },
        ...calendars.map((cal) =>
          h(
            'div',
            { class: 'nx-cal-source-row' },
            h(
              'label',
              { class: 'nx-cal-source-item' },
              h('input', {
                type: 'checkbox',
                checked: cal.visible,
                onchange: async () => {
                  cal.visible = !cal.visible;
                  await updateRecord(ctx, calendarsCol, cal.id, { visible: cal.visible });
                  renderMain();
                },
              }),
              h('span', { class: 'nx-cal-dot', dataset: { color: cal.color } }),
              h('span', { text: cal.name }),
            ),
            iconButton({ icon: 'edit', label: t('renameCalendar'), onClick: () => void renameCalendar(cal) }),
            // Quick add, import and the events of a deleted calendar need this one.
            cal.id === 'personal'
              ? null
              : iconButton({ icon: 'trash', label: t('deleteCalendar'), onClick: () => void deleteCalendar(cal) }),
          ),
        ),
      ),
      h('div', { class: 'nx-cal-section-head' }, h('span', { text: t('overlays') })),
      h(
        'div',
        { class: 'nx-cal-source-list' },
        h(
          'label',
          { class: 'nx-cal-source-item' },
          h('input', {
            type: 'checkbox',
            checked: state.showTasksOverlay,
            onchange: () => {
              state.showTasksOverlay = !state.showTasksOverlay;
              renderMain();
            },
          }),
          h('span', { class: 'nx-cal-dot', dataset: { color: 'rose' } }),
          h('span', { text: t('overlayTasks') }),
        ),
        h(
          'label',
          { class: 'nx-cal-source-item' },
          h('input', {
            type: 'checkbox',
            checked: state.showTimetableOverlay,
            onchange: () => {
              state.showTimetableOverlay = !state.showTimetableOverlay;
              renderMain();
            },
          }),
          h('span', { class: 'nx-cal-dot', dataset: { color: 'blue' } }),
          h('span', { text: t('overlayTimetable') }),
        ),
        h(
          'label',
          { class: 'nx-cal-source-item' },
          h('input', {
            type: 'checkbox',
            checked: state.showHolidaysOverlay,
            onchange: () => {
              state.showHolidaysOverlay = !state.showHolidaysOverlay;
              renderMain();
            },
          }),
          h('span', { class: 'nx-cal-dot', dataset: { color: 'amber' } }),
          h('span', { text: t('overlayHolidays') }),
        ),
        stateSelect,
      ),
      h(
        'div',
        { class: 'nx-cal-source-list' },
        button({
          label: t('importICS'),
          icon: 'upload',
          onClick: () => void handleImportICS(),
        }),
        button({
          label: t('exportICS'),
          icon: 'download',
          onClick: () => void handleExportICS(),
        }),
        button({
          label: t('print'),
          icon: 'file',
          onClick: () => globalThis.print?.(),
        }),
      ),
    );
  }

  async function handleImportICS() {
    const path = await ctx.dialog.openFile({
      title: t('importICS'),
      accept: ['.ics'],
    });
    if (path) await importICS(path);
  }

  /** @param {string} path */
  async function importICS(path) {
    /** One line for each kind of problem. @param {import('./model.js').ICSProblem[]} problems */
    const problemLines = (problems) =>
      Object.entries({
        rule: 'importRules',
        date: 'importDates',
        cancelled: 'importCancelled',
        zone: 'importZones',
        alarm: 'importReminders',
      }).flatMap(([kind, key]) => {
        const names = [...new Set(problems.filter((problem) => problem.kind === kind).map(({ name }) => name))];
        const more = names.length > 5 ? ` +${names.length - 5}` : '';
        return names.length ? [t(key, { names: names.slice(0, 5).join(', ') + more })] : [];
      });
    try {
      const text = await ctx.fs.readText(path);
      /** @type {import('./model.js').ICSProblem[]} */
      const problems = [];
      const imported = parseICS(text, 'personal', problems, t('untitledEvent'));
      if (!imported.length && !/^BEGIN:VCALENDAR/im.test(text)) throw new Error('Not a calendar file');
      for (const ev of imported) {
        const known = await eventsCol.get(ev.id);
        if (known) ev.calendarId = known.calendarId; // the user may have moved it since the last import
        const occurrences = Object.values(ev.overrides);
        const isKnown = (/** @type {string} */ id) => calendars.some((cal) => cal.id === id);
        if (!isKnown(ev.calendarId)) ev.calendarId = 'personal';
        for (const own of occurrences) if (own.calendarId && !isKnown(own.calendarId)) delete own.calendarId;
        await eventsCol.put(ev);
        if (known || [ev, ...occurrences].some((part) => part.reminders?.length)) await syncEventReminders(ctx, ev);
      }
      events = await eventsCol.all();
      const count = t('importedCount', { count: imported.length });
      if (problems.length)
        void ctx.dialog.alert([count, ...problemLines(problems)].join('\n'), { title: t('importICS') });
      else ctx.notify({ title: t('appTitle'), body: count });
    } catch (error) {
      ctx.log.warn('Could not import the file', error);
      void ctx.dialog.alert(t('openFailed', { name: path.split('/').pop() }));
    }
    renderMain();
  }

  async function handleExportICS() {
    const icsText = serializeICS(events);
    const savePath = await ctx.dialog.saveFile({
      title: t('exportICS'),
      suggestedName: 'nexus-calendar.ics',
    });
    if (!savePath) return;
    try {
      await ctx.fs.writeFile(savePath, icsText, { createParents: true });
    } catch (error) {
      ctx.log.warn('Could not export the events', error);
      void ctx.dialog.alert(t('saveFailed', { name: savePath.split('/').pop() }));
      return;
    }
    ctx.fs.downloadBlob(new Blob([icsText], { type: 'text/calendar;charset=utf-8' }), 'nexus-calendar.ics');
  }

  function stepPeriod(/** @type {number} */ dir) {
    const cur = parseLocalDate(state.cursorDate);
    if (state.view === 'day') {
      state.cursorDate = formatLocalDate(addDays(cur, dir));
    } else if (state.view === 'week' || state.view === 'agenda') {
      state.cursorDate = formatLocalDate(addDays(cur, dir * 7));
    } else if (state.view === 'month') {
      state.cursorDate = formatLocalDate(new Date(cur.getFullYear(), cur.getMonth() + dir, 1, 12, 0, 0, 0));
    } else if (state.view === 'year') {
      state.cursorDate = formatLocalDate(new Date(cur.getFullYear() + dir, cur.getMonth(), 1, 12, 0, 0, 0));
    }
    state.miniMonthDate = state.cursorDate;
    renderSidebar();
    renderMain();
  }

  function renderMain() {
    const focused = focusedOccurrence();
    ctx.window?.stateChanged();
    const cur = parseLocalDate(state.cursorDate);
    const locale = ctx.i18n.locale === 'de' ? 'de-DE' : 'en-US';
    const periodLabel =
      state.view === 'year'
        ? String(cur.getFullYear())
        : state.view === 'day'
          ? cur.toLocaleDateString(locale, { weekday: 'short', month: 'long', day: 'numeric', year: 'numeric' })
          : cur.toLocaleDateString(locale, { month: 'long', year: 'numeric' });
    const isoWeek = getISOWeekNumber(cur);

    const quickInput = /** @type {HTMLInputElement} */ (
      h('input', {
        class: 'nx-input nx-cal-quick-input',
        type: 'text',
        placeholder: t('quickAddPlaceholder'),
        onkeydown: (e) => {
          if (e.key === 'Enter' && quickInput.value.trim()) {
            e.preventDefault();
            const parsed = parseEventQuickAdd(quickInput.value.trim(), cur, t('newEvent'));
            quickInput.value = '';
            void createAndSelectEvent(parsed);
          }
        },
      })
    );

    const searchInput = /** @type {HTMLInputElement} */ (
      h('input', {
        class: 'nx-input',
        type: 'search',
        placeholder: t('searchPlaceholder'),
        value: state.searchQuery,
        oninput: () => {
          state.searchQuery = searchInput.value;
          ctx.window?.stateChanged();
          renderViewBody(bodyEl);
        },
      })
    );

    const headerEl = h(
      'header',
      { class: 'nx-cal-header' },
      h(
        'div',
        { class: 'nx-cal-toolbar' },
        h(
          'div',
          { class: 'nx-cal-nav-row' },
          iconButton({ icon: 'chevron-left', label: t('previous'), onClick: () => stepPeriod(-1) }),
          button({
            label: t('today'),
            onClick: () => {
              state.cursorDate = formatLocalDate(new Date());
              state.miniMonthDate = state.cursorDate;
              renderSidebar();
              renderMain();
            },
          }),
          iconButton({ icon: 'chevron-right', label: t('next'), onClick: () => stepPeriod(1) }),
          h('span', { class: 'nx-cal-period-title', text: periodLabel }),
          h('span', { class: 'nx-cal-week-badge', text: `${t('weekPrefix')} ${isoWeek}` }),
        ),
        h(
          'div',
          { class: 'nx-cal-nav-row' },
          searchInput,
          h(
            'div',
            { class: 'nx-btn-group', role: 'group' },
            .../** @type {const} */ (['day', 'week', 'month', 'year', 'agenda']).map((v) =>
              h('button', {
                type: 'button',
                class: `nx-btn${state.view === v ? ' is-primary' : ''}`,
                text: t(`view${v.charAt(0).toUpperCase()}${v.slice(1)}`),
                onclick: () => {
                  state.view = v;
                  renderMain();
                },
              }),
            ),
          ),
        ),
      ),
      h(
        'div',
        { class: 'nx-cal-quickbar' },
        quickInput,
        button({
          label: t('add'),
          icon: 'plus',
          variant: 'primary',
          onClick: () => {
            if (!quickInput.value.trim()) {
              void createAndSelectEvent();
              return;
            }
            const parsed = parseEventQuickAdd(quickInput.value.trim(), cur, t('newEvent'));
            quickInput.value = '';
            void createAndSelectEvent(parsed);
          },
        }),
      ),
    );

    const bodyEl = h('div', { class: 'nx-cal-body' });
    renderViewBody(bodyEl);
    replace(mainEl, headerEl, bodyEl);
    focusOccurrence(focused);
  }

  function renderViewBody(/** @type {HTMLElement} */ bodyEl) {
    if (state.view === 'month') {
      replace(bodyEl, renderMonthView());
    } else if (state.view === 'week') {
      replace(bodyEl, renderTimeGridView(7));
    } else if (state.view === 'day') {
      replace(bodyEl, renderTimeGridView(1));
    } else if (state.view === 'year') {
      replace(bodyEl, renderYearView());
    } else {
      replace(bodyEl, renderAgendaView());
    }
  }

  function renderMonthView() {
    const cur = parseLocalDate(state.cursorDate);
    const year = cur.getFullYear();
    const month = cur.getMonth();
    const firstOfMonth = new Date(year, month, 1, 12, 0, 0, 0);
    const gridStart = startOfWeek(firstOfMonth, state.weekStart);
    const gridEnd = addDays(gridStart, 41);
    const occs = getOccurrencesInRange(formatLocalDate(gridStart), formatLocalDate(gridEnd));
    const todayStr = formatLocalDate(new Date());

    const dowNames =
      state.weekStart === 1
        ? ctx.i18n.locale === 'de'
          ? ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']
          : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
        : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

    const cells = [];
    for (let i = 0; i < 42; i++) {
      const d = addDays(gridStart, i);
      const dStr = formatLocalDate(d);
      const dayOccs = occs.filter((o) => occursOn(o, dStr));
      const openDay = () => {
        state.cursorDate = dStr;
        state.view = 'day';
        renderMain();
      };
      cells.push(
        h(
          'div',
          {
            class: `nx-cal-day-cell${d.getMonth() !== month ? ' is-outside' : ''}${dStr === todayStr ? ' is-today' : ''}`,
            dataset: { date: dStr },
            onclick: (e) => {
              if (e.target === e.currentTarget) {
                state.cursorDate = dStr;
                void createAndSelectEvent({ startDate: dStr, endDate: dStr });
              }
            },
          },
          h('div', { class: 'nx-cal-day-num' }, h('span', { text: String(d.getDate()) })),
          ...dayOccs.slice(0, 4).map((o) =>
            h('div', {
              class: 'nx-cal-pill',
              ...keyboardButton(o),
              dataset: { color: o.color },
              text: `${o.allDay ? '' : `${o.startTime} `}${o.title}`,
              onclick: (e) => {
                e.stopPropagation();
                void openOccurrence(o);
              },
            }),
          ),
          dayOccs.length > 4
            ? button({
                label: t('moreEvents', { count: dayOccs.length - 4 }),
                variant: 'ghost',
                size: 'sm',
                onClick: openDay,
              })
            : null,
        ),
      );
    }

    return h(
      'div',
      { class: 'nx-cal-month' },
      h('div', { class: 'nx-cal-month-dow' }, ...dowNames.map((n) => h('div', { text: n }))),
      h('div', { class: 'nx-cal-month-grid' }, ...cells),
    );
  }

  /**
   * Follows a held pointer until its release. A cancelled one (a finger that scrolls the grid) must not change events.
   * @param {(e: PointerEvent) => void} onMove @param {() => void} onUp @param {() => void} [onCancel]
   */
  function followPointer(onMove, onUp, onCancel) {
    const end = (/** @type {PointerEvent} */ e) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      if (e.type === 'pointerup') onUp();
      else onCancel?.();
    };
    window.addEventListener('pointermove', onMove, { signal: ctx.signal });
    window.addEventListener('pointerup', end, { signal: ctx.signal });
    window.addEventListener('pointercancel', end, { signal: ctx.signal });
  }

  /**
   * Renders the Day (`numDays = 1`) or Week (`numDays = 7`) 24-hour time grid with pointer drag-to-create,
   * drag-to-move, and drag-edge-to-resize.
   * @param {1 | 7} numDays
   */
  function renderTimeGridView(numDays) {
    const cur = parseLocalDate(state.cursorDate);
    const startD = numDays === 7 ? startOfWeek(cur, state.weekStart) : cur;
    const days = Array.from({ length: numDays }, (_, i) => addDays(startD, i));
    const startStr = formatLocalDate(days[0]);
    const endStr = formatLocalDate(days[days.length - 1]);
    const occs = getOccurrencesInRange(startStr, endStr);
    const todayStr = formatLocalDate(new Date());
    const locale = ctx.i18n.locale === 'de' ? 'de-DE' : 'en-US';
    const colTemplate = `56px repeat(${numDays}, minmax(0, 1fr))`;

    const headEl = h(
      'div',
      { class: 'nx-cal-timegrid-head', style: { gridTemplateColumns: colTemplate } },
      h('div'),
      ...days.map((d) => {
        const dStr = formatLocalDate(d);
        return h(
          'div',
          {
            style: {
              padding: '6px 8px',
              textAlign: 'center',
              fontWeight: dStr === todayStr ? '700' : '500',
              color: dStr === todayStr ? 'var(--accent)' : 'inherit',
            },
          },
          d.toLocaleDateString(locale, { weekday: 'short', day: 'numeric' }),
        );
      }),
    );

    const allDayEl = h(
      'div',
      { class: 'nx-cal-timegrid-allday', style: { gridTemplateColumns: colTemplate } },
      h('div', {
        style: { fontSize: '10px', padding: '4px', textAlign: 'right', color: 'var(--text-3)' },
        text: t('allDay'),
      }),
      ...days.map((d) => {
        const dStr = formatLocalDate(d);
        const allDayOccs = occs.filter((o) => o.allDay && o.startDate <= dStr && o.endDate >= dStr);
        return h(
          'div',
          { class: 'nx-cal-timegrid-allday-cell' },
          ...allDayOccs.map((o) =>
            h('div', {
              class: 'nx-cal-pill',
              ...keyboardButton(o),
              dataset: { color: o.color },
              text: o.title,
              onclick: () => void openOccurrence(o),
            }),
          ),
        );
      }),
    );

    const gutterEl = h(
      'div',
      { class: 'nx-cal-gutter' },
      ...Array.from({ length: 24 }, (_, hr) =>
        h('div', { class: 'nx-cal-hour-label', text: `${String(hr).padStart(2, '0')}:00` }),
      ),
    );

    const dayColumns = days.map((d) => {
      const dStr = formatLocalDate(d);
      const timedOccs = occs.filter((o) => !o.allDay && occursOn(o, dStr));

      const midnight = toClock(dStr, '00:00');
      const colEl = h('div', { class: 'nx-cal-day-col', dataset: { date: dStr } });

      // Pointer drag on empty column space to create a timed event
      colEl.addEventListener('pointerdown', (e) => {
        if (e.target !== colEl || e.button !== 0) return;
        const rect = colEl.getBoundingClientRect();
        const startY = Math.max(0, Math.min(1152, e.clientY - rect.top));
        const startQuarter = Math.min(95, Math.floor(startY / 12)); // 12px = 15 min
        let endQuarter = startQuarter + 4; // default 1 hour

        const onUp = () => {
          const sMin = Math.min(startQuarter, endQuarter) * 15;
          const eMin = Math.max(sMin + 30, Math.max(startQuarter, endQuarter) * 15);
          const [startDate, startTime] = fromClock(midnight + sMin);
          const [endDate, endTime] = fromClock(midnight + eMin);
          void createAndSelectEvent({ startDate, endDate, startTime, endTime, allDay: false });
        };
        const onMove = (/** @type {PointerEvent} */ me) => {
          const curY = Math.max(0, Math.min(1152, me.clientY - rect.top));
          endQuarter = Math.max(startQuarter + 1, Math.round(curY / 12));
        };
        followPointer(onMove, onUp);
      });

      // An event over midnight has a card on each of its days: in minutes of this one.
      const spans = timedOccs.map((occ) => {
        const start = toClock(occ.startDate, occ.startTime) - midnight;
        const end = toClock(occ.endDate, occ.endTime) - midnight;
        const startMins = Math.max(0, start);
        return { start, end, startMins, endMins: Math.min(1440, Math.max(startMins + 30, end)) };
      });
      const places = sideBySide(spans.map(({ startMins, endMins }) => ({ start: startMins, end: endMins })));

      for (const [i, occ] of timedOccs.entries()) {
        const { start, end, startMins, endMins } = spans[i];
        const { column, columns } = places[i];
        const isMine = occ.kind === 'event' && occ.rawEvent;
        const topPx = (startMins / 60) * 48;
        const heightPx = Math.max(22, ((endMins - startMins) / 60) * 48);

        const resizeHandle = h('div', { class: 'nx-cal-resize-handle' });
        const cardEl = h(
          'div',
          {
            class: 'nx-cal-timed-event',
            ...keyboardButton(occ),
            dataset: { color: occ.color, eventId: occ.eventId },
            style: {
              top: `${topPx}px`,
              height: `${heightPx}px`,
              left: `calc(3px + ${(column / columns) * 100}%)`,
              right: `calc(3px + ${((columns - column - 1) / columns) * 100}%)`,
            },
            onclick: (e) => {
              e.stopPropagation();
              void openOccurrence(occ);
            },
          },
          h('div', { class: 'nx-cal-timed-event-title', text: occ.title }),
          h('div', { class: 'nx-cal-timed-event-time', text: `${occ.startTime} – ${occ.endTime}` }),
          isMine && end <= 1440 ? resizeHandle : null,
        );

        /** Saves the new times of the event. @param {number} newStart @param {number} newEnd */
        const saveTimes = async (newStart, newEnd) => {
          const [startDate, startTime] = fromClock(midnight + newStart);
          const [endDate, endTime] = fromClock(midnight + newEnd);
          const patch = changedFields(occ, { startDate, startTime, endDate, endTime });
          const rawEv = events.find((ev) => ev.id === occ.eventId) ?? /** @type {CalendarEvent} */ (occ.rawEvent);
          const move = (/** @type {CalendarEvent} */ ev) => applyRecurringEdit(ev, occ.occurrenceDate, patch, 'this');
          // Before the wait: the click after a drag opens the event with its new times.
          showEvents([move(rawEv).updated]);
          const stored = await editEvent(rawEv, move, occ.title);
          if (!stored) return reload();
          showEvents(stored);
          for (const ev of stored) await syncEventReminders(ctx, ev);
          renderMain();
        };
        const quarters = (/** @type {number} */ px) => Math.round(((px / 48) * 60) / 15) * 15;

        if (isMine) {
          // Drag bottom edge to resize duration
          resizeHandle.addEventListener('pointerdown', (e) => {
            e.stopPropagation();
            let newEnd = end;
            const onMove = (/** @type {PointerEvent} */ me) => {
              newEnd = Math.min(1440, Math.max(start + 15, 0, end + quarters(me.clientY - e.clientY)));
              cardEl.style.height = `${Math.max(22, ((newEnd - startMins) / 60) * 48)}px`;
            };
            const onUp = () => {
              if (newEnd !== end) void saveTimes(start, newEnd);
            };
            followPointer(onMove, onUp, () => (cardEl.style.height = `${heightPx}px`));
          });
        }

        if (isMine && start >= 0) {
          // Drag event card to move start/end time
          cardEl.addEventListener('pointerdown', (e) => {
            if (e.target === resizeHandle || e.button !== 0) return;
            e.stopPropagation();
            const latest = Math.min(1425, end <= 1440 ? 1440 - (end - start) : 1425);
            let newStart = start;
            let didMove = false;
            const onMove = (/** @type {PointerEvent} */ me) => {
              if (Math.abs(me.clientY - e.clientY) > 4) didMove = true;
              newStart = Math.max(0, Math.min(latest, start + quarters(me.clientY - e.clientY)));
              cardEl.style.top = `${(newStart / 60) * 48}px`;
            };
            const onUp = () => {
              if (didMove && newStart !== start) void saveTimes(newStart, newStart + end - start);
            };
            followPointer(onMove, onUp, () => (cardEl.style.top = `${topPx}px`));
          });
        }

        colEl.append(cardEl);
      }

      return colEl;
    });

    const gridBodyEl = h(
      'div',
      { class: 'nx-cal-timegrid-body', style: { gridTemplateColumns: colTemplate } },
      gutterEl,
      ...dayColumns,
    );
    const scrollEl = h(
      'div',
      {
        class: 'nx-cal-timegrid-scroll',
        tabindex: '0',
        role: 'region',
        'aria-label': ctx.i18n.t(state.view === 'day' ? 'viewDay' : 'viewWeek'),
      },
      gridBodyEl,
    );
    queueMicrotask(() => {
      scrollEl.scrollTop = 8 * 48; // Scroll to 08:00 by default
    });

    return h('div', { class: 'nx-cal-timegrid-wrap' }, headEl, allDayEl, scrollEl);
  }

  function renderYearView() {
    const year = parseLocalDate(state.cursorDate).getFullYear();
    const locale = ctx.i18n.locale === 'de' ? 'de-DE' : 'en-US';
    const months = [];

    for (let m = 0; m < 12; m++) {
      const first = new Date(year, m, 1, 12, 0, 0, 0);
      const gridStart = startOfWeek(first, state.weekStart);
      const mLabel = first.toLocaleDateString(locale, { month: 'long' });
      const dayButtons = [];
      for (let i = 0; i < 42; i++) {
        const d = addDays(gridStart, i);
        const dStr = formatLocalDate(d);
        dayButtons.push(
          h('button', {
            type: 'button',
            class: `nx-cal-mini-day${d.getMonth() !== m ? ' is-outside' : ''}`,
            text: String(d.getDate()),
            onclick: () => {
              state.cursorDate = dStr;
              state.view = 'day';
              renderMain();
            },
          }),
        );
      }
      months.push(
        h(
          'div',
          { class: 'nx-cal-mini' },
          h('div', { class: 'nx-cal-mini-head' }, h('span', { text: mLabel })),
          h('div', { class: 'nx-cal-mini-grid' }, ...dayButtons),
        ),
      );
    }

    return h('div', { class: 'nx-cal-year-grid' }, ...months);
  }

  function renderAgendaView() {
    const startStr = state.cursorDate;
    const endStr = formatLocalDate(addDays(parseLocalDate(startStr), 60));
    const occs = getOccurrencesInRange(startStr, endStr);
    if (!occs.length) {
      return h('div', { class: 'nx-cal-agenda' }, h('p', { text: t('noEvents') }));
    }

    /** @type {Map<string, ExpandedOccurrence[]>} */
    const byDate = new Map();
    for (const o of occs) {
      const arr = byDate.get(o.startDate) ?? [];
      arr.push(o);
      byDate.set(o.startDate, arr);
    }

    const locale = ctx.i18n.locale === 'de' ? 'de-DE' : 'en-US';
    const groups = [];
    for (const [dStr, items] of byDate.entries()) {
      const label = parseLocalDate(dStr).toLocaleDateString(locale, {
        weekday: 'long',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
      groups.push(
        h(
          'div',
          { class: 'nx-cal-agenda-day' },
          h('div', { class: 'nx-cal-agenda-day-head', text: label }),
          ...items.map((o) =>
            h(
              'div',
              {
                class: 'nx-cal-agenda-row',
                ...keyboardButton(o),
                onclick: () => void openOccurrence(o),
              },
              h('span', { class: 'nx-cal-dot', dataset: { color: o.color } }),
              h('span', {
                style: { width: '96px', fontSize: '12px', color: 'var(--text-2)' },
                text: o.allDay ? t('allDay') : `${o.startTime} – ${o.endTime}`,
              }),
              h('strong', { style: { flex: '1' }, text: o.title }),
              o.location
                ? h('span', { style: { fontSize: '12px', color: 'var(--text-3)' }, text: `📍 ${o.location}` })
                : null,
            ),
          ),
        ),
      );
    }

    return h('div', { class: 'nx-cal-agenda' }, ...groups);
  }

  /** @param {Record<string, any>} [draft] */
  function renderInspector(draft) {
    const occ = state.selectedOccurrence;
    if (!occ || occ.kind !== 'event' || !occ.rawEvent) return;
    const rawEv = occ.rawEvent;

    const titleInput = /** @type {HTMLInputElement} */ (
      h('input', { class: 'nx-input', type: 'text', value: occ.title, 'aria-label': t('eventTitle') })
    );
    const calSelect = /** @type {HTMLSelectElement} */ (
      h(
        'select',
        { class: 'nx-select' },
        ...calendars.map((c) => h('option', { value: c.id, selected: c.id === occ.calendarId, text: c.name })),
      )
    );
    const allDayCheck = /** @type {HTMLInputElement} */ (h('input', { type: 'checkbox', checked: occ.allDay }));
    const startDateInput = /** @type {HTMLInputElement} */ (
      h('input', { class: 'nx-input', type: 'date', value: occ.startDate })
    );
    const endDateInput = /** @type {HTMLInputElement} */ (
      h('input', { class: 'nx-input', type: 'date', value: occ.endDate })
    );
    const startTimeInput = /** @type {HTMLInputElement} */ (
      h('input', { class: 'nx-input', type: 'time', value: occ.startTime })
    );
    const endTimeInput = /** @type {HTMLInputElement} */ (
      h('input', { class: 'nx-input', type: 'time', value: occ.endTime })
    );
    /** Moves the end together with the start, so that the event keeps its length. */
    let shownStart = toClock(draft?.startDate || occ.startDate, draft?.startTime || occ.startTime);
    const moveEnd = () => {
      if (![startDateInput, startTimeInput, endDateInput, endTimeInput].every((input) => input.value)) return;
      const start = toClock(startDateInput.value, startTimeInput.value);
      const end = toClock(endDateInput.value, endTimeInput.value) + start - shownStart;
      [endDateInput.value, endTimeInput.value] = fromClock(end);
      shownStart = start;
    };
    startDateInput.addEventListener('change', moveEnd);
    startTimeInput.addEventListener('change', moveEnd);
    const locInput = /** @type {HTMLInputElement} */ (
      h('input', { class: 'nx-input', type: 'text', value: occ.location })
    );
    const descArea = /** @type {HTMLTextAreaElement} */ (
      h('textarea', { class: 'nx-textarea', rows: 3, value: occ.description })
    );
    const recSelect = /** @type {HTMLSelectElement} */ (
      h(
        'select',
        { class: 'nx-select' },
        h('option', { value: 'none', selected: !rawEv.recurrence, text: t('recNone') }),
        h('option', { value: 'daily', selected: rawEv.recurrence?.freq === 'daily', text: t('recDaily') }),
        h('option', { value: 'weekly', selected: rawEv.recurrence?.freq === 'weekly', text: t('recWeekly') }),
        h('option', { value: 'monthly', selected: rawEv.recurrence?.freq === 'monthly', text: t('recMonthly') }),
        h('option', { value: 'yearly', selected: rawEv.recurrence?.freq === 'yearly', text: t('recYearly') }),
      )
    );
    const untilInput = /** @type {HTMLInputElement} */ (
      h('input', { class: 'nx-input', type: 'date', value: rawEv.recurrence?.until ?? '' })
    );

    const scopeThis = /** @type {HTMLOptionElement} */ (h('option', { value: 'this', text: t('scopeThis') }));
    const scopeSelect = /** @type {HTMLSelectElement} */ (
      h(
        'select',
        { class: 'nx-select' },
        h('option', { value: 'all', text: t('scopeAll') }),
        scopeThis,
        h('option', { value: 'following', text: t('scopeFollowing') }),
      )
    );

    /** The repeat rule is one for the whole series: a single event cannot change it. */
    const matchScope = () => {
      recSelect.disabled = untilInput.disabled = scopeSelect.value === 'this';
      scopeThis.disabled =
        recSelect.value !== (rawEv.recurrence?.freq ?? 'none') || untilInput.value !== (rawEv.recurrence?.until ?? '');
    };
    for (const input of [recSelect, untilInput, scopeSelect]) input.addEventListener('change', matchScope);

    let reminders = [...(occ.reminders ?? [])];
    const remListEl = h('div', { class: 'nx-cal-reminders-list' });
    const remAddSelect = /** @type {HTMLSelectElement} */ (
      h(
        'select',
        { class: 'nx-select' },
        h('option', { value: '5', text: t('rem5') }),
        h('option', { value: '15', selected: true, text: t('rem15') }),
        h('option', { value: '30', text: t('rem30') }),
        h('option', { value: '60', text: t('rem60') }),
        h('option', { value: '1440', text: t('rem1440') }),
      )
    );

    function renderRemindersList() {
      replace(
        remListEl,
        ...reminders.map((m) =>
          h(
            'div',
            { class: 'nx-cal-reminder-chip' },
            h('span', { text: t('remMin', { m: String(m) }) }),
            iconButton({
              icon: 'x',
              label: ctx.i18n.t('removeReminder'),
              onClick: () => {
                reminders = reminders.filter((x) => x !== m);
                renderRemindersList();
                ctx.window?.stateChanged();
              },
            }),
          ),
        ),
      );
    }

    const inputs = {
      title: titleInput,
      calendarId: calSelect,
      startDate: startDateInput,
      endDate: endDateInput,
      startTime: startTimeInput,
      endTime: endTimeInput,
      location: locInput,
      description: descArea,
      freq: recSelect,
      until: untilInput,
    };
    const values = () => ({
      ...Object.fromEntries(Object.entries(inputs).map(([key, input]) => [key, input.value])),
      allDay: allDayCheck.checked,
      reminders,
    });
    const opened = JSON.stringify(values());
    if (draft) {
      for (const [key, input] of Object.entries(inputs)) input.value = draft[key];
      allDayCheck.checked = draft.allDay;
      reminders = draft.reminders;
      scopeSelect.value = draft.scope;
      matchScope();
    }
    renderRemindersList();

    /** @type {Promise<string[] | null> | null} */
    let saving = null;
    // Two clicks must not cut a series twice.
    const save = () => (saving ??= store().finally(() => (saving = null)));
    form = {
      occ,
      isDirty: () => JSON.stringify(values()) !== opened,
      save,
      draft: () => ({ ...values(), scope: scopeSelect.value }),
    };

    const closeForm = async () => {
      if (!form?.isDirty() || (await ctx.dialog.confirm(t('confirmUnsaved')))) selectOccurrence(null);
    };

    async function store() {
      const freq = /** @type {'none' | 'daily' | 'weekly' | 'monthly' | 'yearly'} */ (recSelect.value);
      const until = untilInput.value;
      let recurrence = rawEv.recurrence;
      if (freq === 'none') {
        recurrence = null;
      } else if (freq !== recurrence?.freq || until !== (recurrence.until ?? '')) {
        // The form does not show the interval, the weekdays and the count of an imported event.
        const {
          until: _until,
          count,
          ...rule
        } = freq === recurrence?.freq ? recurrence : { freq, interval: 1, until, count: undefined };
        recurrence = until ? { ...rule, until } : count ? { ...rule, count } : rule;
      }
      const input = withValidEnd({
        title: titleInput.value.trim() || ctx.i18n.t('untitledEvent'),
        calendarId: calSelect.value,
        allDay: allDayCheck.checked,
        startDate: startDateInput.value || occ.startDate,
        endDate: endDateInput.value || startDateInput.value || occ.endDate,
        startTime: startTimeInput.value || occ.startTime,
        endTime: endTimeInput.value || occ.endTime,
        location: locInput.value.trim(),
        description: descArea.value,
        recurrence,
        reminders,
      });
      const patch = changedFields({ ...rawEv, ...occ }, input);
      const scope = /** @type {'this' | 'following' | 'all'} */ (rawEv.recurrence ? scopeSelect.value : 'all');
      const change = (/** @type {CalendarEvent} */ ev) => applyRecurringEdit(ev, occ.occurrenceDate, patch, scope);
      const stored = await editEvent(rawEv, change, input.title);
      if (!stored) return null;
      showEvents(stored);
      selectOccurrence(null);
      renderMain();
      for (const ev of stored) await syncEventReminders(ctx, ev);
      return stored.map((e) => e.id);
    }

    replace(
      inspectorEl,
      h(
        'div',
        { class: 'nx-cal-inspector-head' },
        h('strong', { text: t('eventTitle') }),
        iconButton({ icon: 'x', label: t('close'), onClick: () => void closeForm() }),
      ),
      titleInput,
      h('label', { class: 'nx-field' }, h('span', { text: t('calendar') }), calSelect),
      h('label', { class: 'nx-cal-source-item' }, allDayCheck, h('span', { text: t('allDay') })),
      h(
        'div',
        { class: 'nx-cal-field-row' },
        h('label', { class: 'nx-field' }, h('span', { text: t('startDate') }), startDateInput),
        h('label', { class: 'nx-field' }, h('span', { text: t('endDate') }), endDateInput),
      ),
      h(
        'div',
        { class: 'nx-cal-field-row' },
        h('label', { class: 'nx-field' }, h('span', { text: t('startTime') }), startTimeInput),
        h('label', { class: 'nx-field' }, h('span', { text: t('endTime') }), endTimeInput),
      ),
      h('label', { class: 'nx-field' }, h('span', { text: t('location') }), locInput),
      h('label', { class: 'nx-field' }, h('span', { text: t('description') }), descArea),
      h('label', { class: 'nx-field' }, h('span', { text: t('recurrence') }), recSelect),
      h('label', { class: 'nx-field' }, h('span', { text: t('recUntil') }), untilInput),
      h(
        'div',
        { class: 'nx-field' },
        h('span', { text: t('reminders') }),
        remListEl,
        h(
          'div',
          { class: 'nx-cal-field-row' },
          remAddSelect,
          button({
            label: t('addReminder'),
            icon: 'plus',
            onClick: () => {
              const val = Number.parseInt(remAddSelect.value, 10);
              if (!reminders.includes(val)) {
                reminders.push(val);
                renderRemindersList();
                ctx.window?.stateChanged();
              }
            },
          }),
        ),
      ),
      rawEv.recurrence
        ? h('label', { class: 'nx-field' }, h('span', { text: t('editScopeLabel') }), scopeSelect)
        : null,
      h(
        'div',
        { class: 'nx-cal-field-row' },
        button({
          label: t('save'),
          icon: 'check',
          variant: 'primary',
          onClick: () => void save(),
        }),
        button({
          label: t('delete'),
          icon: 'trash',
          variant: 'danger',
          onClick: async () => {
            if (!(await ctx.dialog.confirm(t('confirmDelete', { title: rawEv.title })))) return;
            const scope = /** @type {'this' | 'following' | 'all'} */ (rawEv.recurrence ? scopeSelect.value : 'all');
            let isEmpty = scope === 'all';
            const updated =
              scope !== 'all' &&
              (await updateRecord(ctx, eventsCol, rawEv.id, (ev) => {
                const left = deleteRecurringOccurrence(ev, occ.occurrenceDate, scope);
                isEmpty = !left;
                return left ?? {};
              }));
            if (isEmpty || !updated) {
              await eventsCol.delete(rawEv.id);
              events = events.filter((e) => e.id !== rawEv.id);
              await cancelEventReminders(ctx, rawEv.id);
            } else {
              showEvents([updated]);
              await syncEventReminders(ctx, updated);
            }
            selectOccurrence(null);
            renderMain();
          },
        }),
      ),
    );
  }

  // Watch tasks & timetable snapshots in VFS so overlays update live
  ctx.fs.watch(joinPath(String(ctx.fs.home), '.config'), async () => {
    await loadExternalOverlays();
    await released(container);
    renderMain();
  });

  ctx.settings.onChange('weekStart', (val) => {
    state.weekStart = val === 'sunday' ? 0 : 1;
    renderSidebar();
    renderMain();
  });

  // Another tab or a command can change the same events: a stale copy would undo that on the next save.
  let cancelReload = /** @type {(() => void) | null} */ (null);
  const reload = async () => {
    calendars = await calendarsCol.all();
    events = await eventsCol.all();
    if (await released(container)) return reload();
    renderSidebar();
    // Not the header: it holds the quick-add and search boxes, and text typed there would be lost.
    const bodyEl = /** @type {HTMLElement | null} */ (mainEl.querySelector('.nx-cal-body'));
    const focused = focusedOccurrence();
    if (bodyEl) renderViewBody(bodyEl); // null while the app still starts
    focusOccurrence(focused);
    const occ = state.selectedOccurrence;
    if (occ?.kind !== 'event' || form?.isDirty() || inspectorEl.contains(document.activeElement)) return;
    selectOccurrence(findOccurrence(occ, [occ.eventId]) ?? null);
  };
  const reloadSoon = () => {
    cancelReload?.();
    cancelReload = ctx.timers.setTimeout(() => void reload(), 150);
  };
  eventsCol.onChange(reloadSoon);
  calendarsCol.onChange(reloadSoon);
  await loadData();
  // Earlier versions set only one reminder for a repeating event.
  const jobs = /** @type {any[]} */ (await ctx.scheduler.list());
  for (const ev of events) {
    const isSample = ev.calendarId === 'uni' && ev.createdAt === ev.updatedAt; // must not ring for a new user
    const isOver = (ev.recurrence?.until ?? '9999') < formatLocalDate();
    if (!ev.recurrence || !ev.reminders?.length || isSample || isOver) continue;
    if (!jobs.some((job) => job.rule && job.args?.args?.selectEventId === ev.id)) await syncEventReminders(ctx, ev);
  }
  renderSidebar();
  renderMain();
  // Not before the first render: these need its boxes.
  onNewDay(ctx, (before) => {
    if (state.cursorDate === before) state.cursorDate = state.miniMonthDate = formatLocalDate();
    renderSidebar();
    const quickBox = () => /** @type {HTMLInputElement} */ (mainEl.querySelector('.nx-cal-quick-input'));
    const { value } = quickBox();
    const typing = document.activeElement === quickBox();
    renderMain();
    quickBox().value = value;
    if (typing) quickBox().focus();
  });

  /** "New event", or the event of a search result or a reminder. @param {import('../../kernel/types').LaunchArgs} launched */
  async function onLaunch({ createNew, focusDate, selectEventId }) {
    const found = events.filter((e) => e.id === selectEventId);
    const from = focusDate ? String(focusDate) : formatLocalDate();
    const to = focusDate ? from : formatLocalDate(addDays(new Date(), 3660));
    const occs = expandEventsInRange(found, from, to);
    const now = toClock(from, new Date().toTimeString().slice(0, 5));
    // The one on that day; without a date the next one, or the first of an event that is over.
    const occ = focusDate
      ? (occs.find((o) => o.startDate === from) ?? occs[0])
      : (occs.find((o) => o.allDay || toClock(o.endDate, o.endTime) > now) ??
        found.flatMap((e) => expandEventsInRange([e], e.startDate, e.endDate))[0]);
    const date = focusDate ?? occ?.startDate;
    if (date) {
      state.cursorDate = state.miniMonthDate = String(date);
      renderSidebar();
      renderMain();
    }
    if (createNew) await createAndSelectEvent();
    else if (occ) await openOccurrence(occ);
  }
  const unsaved = restored.form && findOccurrence(restored.form.occurrence, [restored.form.occurrence.eventId]);
  if (unsaved) selectOccurrence(unsaved, restored.form.input);
  // Not again after a reload.
  if (args.restoredState === undefined) {
    await onLaunch(args);
    if (args.intent?.path) await importICS(args.intent.path);
  }

  return {
    onLaunch,
    onIntent: (intent) => {
      if (intent.path) void importICS(intent.path);
    },
    canClose: async () => !form?.isDirty() || (await form.save()) !== null,
    saveState: () => ({
      view: state.view,
      cursorDate: state.cursorDate,
      miniMonthDate: state.miniMonthDate,
      searchQuery: state.searchQuery,
      showTasksOverlay: state.showTasksOverlay,
      showTimetableOverlay: state.showTimetableOverlay,
      showHolidaysOverlay: state.showHolidaysOverlay,
      ...(form?.isDirty() ? { form: { occurrence: { ...form.occ, rawEvent: undefined }, input: form.draft() } } : {}),
    }),
  };
}
