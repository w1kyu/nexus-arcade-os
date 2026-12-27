// @vitest-environment jsdom
// What a user does every day in Calendar, Tasks, Calculator, Focus, Habits and Journal.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bootAllApps, stubBrowserGaps } from '../helpers/all-apps.js';
import { addDays, expandEventsInRange } from '../../src/apps/calendar/model.js';
import { occurrencesBetween } from '../../src/services/scheduler/recurrence.js';
import { formatLocalDate } from '../../src/ui/dates.js';

let system;
/** @type {HTMLElement} */
let host;
/** @type {any} */
let ctx;
beforeEach(async () => {
  stubBrowserGaps();
  ({ system } = await bootAllApps({ onMount: (_m, result, args) => (([host, ctx] = args), result) }));
});
afterEach(async () => {
  await new Promise((r) => setTimeout(r, 200)); // apps reload 150 ms after a change
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await system?.stop();
  document.body.innerHTML = '';
});

/** Closes the app and opens it again with its saved state, as a browser reload does. @param {string} appId @param {string} id */
async function reload(appId, id) {
  const restoredState = structuredClone(system.lifecycle.appState(id));
  await system.lifecycle.close(id, { force: true });
  return system.lifecycle.launch(appId, { restoredState });
}
const all = (name) => ctx.storage.collection(name).all();
/** A button by its text or its label. @param {string} name @param {ParentNode} [within] */
const button = (name, within = host) =>
  /** @type {HTMLElement} */ (
    [...within.querySelectorAll('button')].find((b) => [b.textContent, b.ariaLabel, b.title].includes(name))
  );
const answer = (kind, value) => vi.spyOn(system.dialogs, kind).mockResolvedValue(value);

describe('Calendar', () => {
  it('renames and deletes a calendar; its events move to the first one', async () => {
    await system.lifecycle.launch('nexus.calendar');
    const [event] = await all('events');
    await ctx.storage.collection('events').put({ ...event, id: 'match', calendarId: 'club' });
    // Last: when its row is there, the event is loaded too.
    await ctx.storage.collection('calendars').put({ id: 'club', name: 'Club', color: 'rose', visible: true });
    const row = (name) =>
      vi.waitFor(() => {
        const found = [...host.querySelectorAll('.nx-cal-source-row')].find((r) => r.textContent === name);
        if (!found) throw new Error(`no calendar "${name}"`);
        return found;
      });

    answer('prompt', 'Chess club');
    button('Rename calendar', await row('Club')).click();
    await row('Chess club');
    expect(await ctx.storage.collection('calendars').get('club')).toMatchObject({ name: 'Chess club' });

    const confirm = answer('confirm', false);
    button('Delete calendar', await row('Chess club')).click();
    expect(confirm.mock.calls[0][0]).toBe('Delete the calendar "Chess club"? Its events move to "Personal": 1');
    confirm.mockResolvedValue(true);
    button('Delete calendar', await row('Chess club')).click();
    await vi.waitFor(async () => expect((await all('calendars')).map((c) => c.id)).not.toContain('club'));
    expect(await ctx.storage.collection('events').get('match')).toMatchObject({ calendarId: 'personal' });
    expect(button('Delete calendar', await row('Personal'))).toBeUndefined(); // events need one calendar that stays
  });

  it('does not bring back the sample events after the user deleted them', async () => {
    const id = await system.lifecycle.launch('nexus.calendar');
    const samples = await all('events');
    expect(samples).toHaveLength(2);
    for (const event of samples) await ctx.storage.collection('events').delete(event.id);
    await system.lifecycle.close(id, { force: true });
    await system.lifecycle.launch('nexus.calendar');
    expect(await all('events')).toEqual([]);
  });

  it('keeps what the form does not show when all occurrences of an event are changed', async () => {
    const id = await system.lifecycle.launch('nexus.calendar');
    const [sample] = await all('events');
    const recurrence = { freq: 'weekly', interval: 2, byDay: ['MO', 'WE'], count: 9 };
    const dates = { startDate: '2026-05-04', endDate: '2026-05-04' };
    await ctx.storage.collection('events').put({ ...sample, ...dates, id: 'course', recurrence });
    await system.lifecycle.close(id, { force: true });

    // The occurrence of Wednesday 20 May.
    await system.lifecycle.launch('nexus.calendar', { focusDate: '2026-05-20' });
    /** @type {any} */ (host.querySelector('[data-date="2026-05-20"] [data-event-id="course"]')).click();
    const title = /** @type {HTMLInputElement} */ (host.querySelector('[aria-label="Event title"]'));
    title.value = 'Course';
    button('Save').click();
    await vi.waitFor(async () =>
      expect(await ctx.storage.collection('events').get('course')).toMatchObject({ title: 'Course', ...dates }),
    );
    expect((await ctx.storage.collection('events').get('course')).recurrence).toEqual(recurrence);
  });

  it('survives a change of the events while it still starts', async () => {
    const wait = () => new Promise((r) => setTimeout(r, 400));
    vi.spyOn(system.scheduler, 'list').mockImplementation(async () => (await wait(), []));
    await system.lifecycle.launch('nexus.calendar'); // the first start stores the sample events
    expect(host.querySelector('.nx-cal-body').childElementCount).toBe(1);
  });

  it('keeps the calendar of an event that is imported again and reports a file that is no calendar', async () => {
    const id = await system.lifecycle.launch('nexus.calendar');
    const path = `${ctx.fs.home}/a.ics`;
    const event = 'BEGIN:VEVENT\nUID:match\nSUMMARY:Match\nDTSTART:20260406T100000\nEND:VEVENT';
    const importFile = async (text) => {
      await ctx.fs.writeFile(path, text);
      vi.spyOn(system.dialogs, 'openFile').mockResolvedValue(path);
      button('Import .ics').click();
    };
    const stored = () => ctx.storage.collection('events').get('match');
    await importFile(event);
    await vi.waitFor(async () => expect(await stored()).toMatchObject({ calendarId: 'personal' }));
    await ctx.storage.collection('events').put({ ...(await stored()), calendarId: 'work' });
    await importFile(event.replace('Match', 'Final'));
    await vi.waitFor(async () => expect(await stored()).toMatchObject({ title: 'Final', calendarId: 'work' }));

    const alert = answer('alert', undefined);
    await importFile('<html>Not found</html>');
    await vi.waitFor(() => expect(alert).toHaveBeenCalledWith(expect.stringContaining('“a.ics”')));
    await system.lifecycle.close(id, { force: true });
  });

  it('tells what an import left out', async () => {
    await system.lifecycle.launch('nexus.calendar');
    const path = `${ctx.fs.home}/a.ics`;
    const event = (title, ...lines) =>
      `BEGIN:VEVENT\nUID:${title}\nSUMMARY:${title}\nDTSTART:20260406T100000\n${lines.join('\n')}\nEND:VEVENT\n`;
    const text = event('Lab', 'RRULE:FREQ=HOURLY') + event('Trip', 'STATUS:CANCELLED') + event('Match');
    await ctx.fs.writeFile(path, text);
    vi.spyOn(system.dialogs, 'openFile').mockResolvedValue(path);
    const alert = answer('alert', undefined);
    button('Import .ics').click();
    await vi.waitFor(() => expect(alert).toHaveBeenCalled());
    const [count, ...lines] = alert.mock.calls[0][0].split('\n');
    expect(count).toBe('Imported 2 events.');
    expect(lines).toEqual([
      expect.stringMatching(/^Repeat rule.*: Lab$/),
      expect.stringMatching(/^Cancelled.*: Trip$/),
    ]);
  });

  it('shows events at the same time side by side', async () => {
    const { formatLocalDate } = await import('../../src/ui/dates.js');
    const today = formatLocalDate(new Date());
    const put = async (id, startTime, endTime) =>
      ctx.storage.collection('events').put({
        ...{ id, title: id, calendarId: 'personal', allDay: false, startDate: today, endDate: today },
        ...{ startTime, endTime, location: '', description: '', recurrence: null, exdates: [], overrides: {} },
        ...{ reminders: [], timeZone: 'UTC', createdAt: 0, updatedAt: 0 },
      });
    const id = await system.lifecycle.launch('nexus.calendar');
    for (const { id: sample } of await all('events')) await ctx.storage.collection('events').delete(sample);
    await put('long', '02:00', '04:00');
    await put('short', '02:00', '02:10'); // drawn as half an hour
    await put('next', '02:20', '03:00');
    await put('after', '03:00', '03:30');
    await put('alone', '04:00', '05:00');
    await system.lifecycle.close(id, { force: true });
    await system.lifecycle.launch('nexus.calendar');
    button('Day').click();
    /** The share of the column that is free on both sides of a card. */
    const free = (name) => {
      const { left, right } = host.querySelector(`.nx-cal-timed-event[data-event-id="${name}"]`).style;
      return [left, right].map((side) => Math.round(Number.parseFloat(side.match(/([\d.]+)%/)?.[1] ?? '0')));
    };
    await vi.waitFor(() => expect(free('long')).toEqual([0, 67]));
    expect(free('short')).toEqual([33, 33]);
    expect(free('next')).toEqual([67, 0]);
    expect(free('after')).toEqual([33, 33]);
    expect(free('alone')).toEqual([0, 0]);
  });

  it('shows in the month view that a day has more events, and opens the day', async () => {
    const id = await system.lifecycle.launch('nexus.calendar');
    const [event] = await all('events');
    const date = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}-15`;
    const own = { startDate: date, endDate: date, allDay: true, recurrence: null };
    for (let i = 0; i < 6; i++)
      await ctx.storage.collection('events').put({ ...event, ...own, id: `e${i}`, title: `e${i}` });
    await system.lifecycle.close(id, { force: true });
    await system.lifecycle.launch('nexus.calendar');
    button('Month').click();
    const cell = () => host.querySelector(`.nx-cal-day-cell[data-date="${date}"]`);
    await vi.waitFor(() => expect(cell()?.querySelectorAll('.nx-cal-pill')).toHaveLength(4));
    const more = cell().querySelector('button');
    const hidden = Number(more.textContent.match(/^\+(\d+) more$/)?.[1]);
    more.click();
    expect(host.querySelector('.nx-cal-timegrid-wrap')).toBeTruthy();
    const shown = [...host.querySelectorAll('.nx-cal-pill, .nx-cal-timed-event')].map((el) => el.textContent);
    expect(shown).toEqual(expect.arrayContaining(['e0', 'e1', 'e2', 'e3', 'e4', 'e5']));
    expect(shown).toHaveLength(4 + hidden);
  });

  it('exports nothing when the save dialog is cancelled, and reports a failed save', async () => {
    await system.lifecycle.launch('nexus.calendar');
    const download = vi.fn(() => 'blob:ics');
    URL.createObjectURL = download;
    URL.revokeObjectURL = () => {};
    const save = vi.spyOn(system.dialogs, 'saveFile').mockResolvedValue(null);
    const alert = answer('alert', undefined);
    const click = () => (button('Export .ics').click(), new Promise((r) => setTimeout(r, 50)));
    await click();
    expect(save).toHaveBeenCalledTimes(1);
    expect(download).not.toHaveBeenCalled();

    save.mockResolvedValue(`${ctx.fs.home}`); // a folder cannot be written as a file
    await click();
    await vi.waitFor(() => expect(alert).toHaveBeenCalledWith(expect.stringContaining('could not be saved')));
    expect(download).not.toHaveBeenCalled();

    save.mockResolvedValue(`${ctx.fs.home}/my.ics`);
    await click();
    await vi.waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    expect(await ctx.fs.readText(`${ctx.fs.home}/my.ics`)).toContain('BEGIN:VEVENT');
  });

  it('opens an event with the keyboard in each view, and goes back to it', async () => {
    const id = await system.lifecycle.launch('nexus.calendar');
    const event = (await all('events')).find((e) => !e.recurrence);
    await ctx.storage.collection('events').put({ ...event, id: 'trip', title: 'Trip', allDay: true });
    await system.lifecycle.close(id, { force: true });
    await system.lifecycle.launch('nexus.calendar', { focusDate: event.startDate });
    const item = (key) => /** @type {HTMLElement} */ (host.querySelector(`[data-occurrence^="${key}@"]`));
    for (const view of ['Month', 'Week', 'Day', 'Agenda']) {
      button(view).click();
      for (const key of [event.id, 'trip']) {
        item(key).focus();
        expect(document.activeElement).toBe(item(key));
        item(key).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        const title = /** @type {HTMLInputElement} */ (host.querySelector('[aria-label="Event title"]'));
        expect(document.activeElement).toBe(title);
        expect(title.value).toBe(key === 'trip' ? 'Trip' : event.title);
        button('Save').focus();
        button('Save').click();
        await vi.waitFor(() => expect(host.querySelector('.nx-cal-inspector')).toBeNull());
        await vi.waitFor(() => expect(document.activeElement).toBe(item(key)));
      }
    }
  });

  describe('with input in the form that is not saved yet', () => {
    const stored = (id) => ctx.storage.collection('events').get(id);
    const title = () => /** @type {HTMLInputElement} */ (host.querySelector('[aria-label="Event title"]'));
    const type = (text) => {
      title().value = text;
      title().dispatchEvent(new Event('input', { bubbles: true }));
    };
    const card = (id) => /** @type {HTMLElement} */ (host.querySelector(`[data-event-id="${id}"]`));
    /** Opens the form of the event "one"; there is also an event "two" on that day. */
    async function openForm() {
      const first = await system.lifecycle.launch('nexus.calendar');
      const sample = (await all('events')).find((e) => !e.recurrence);
      const dates = { startDate: '2026-05-05', endDate: '2026-05-05' };
      for (const id of ['one', 'two'])
        await ctx.storage.collection('events').put({ ...sample, ...dates, id, title: id });
      await system.lifecycle.close(first, { force: true });
      const id = await system.lifecycle.launch('nexus.calendar', { focusDate: '2026-05-05', selectEventId: 'one' });
      expect(title().value).toBe('one');
      return id;
    }

    it('stores it when another event, a reminder or "New event" takes its place', async () => {
      const id = await openForm();
      type('by click');
      card('two').click();
      await vi.waitFor(() => expect(title().value).toBe('two'));
      expect(await stored('one')).toMatchObject({ title: 'by click' });

      type('by reminder');
      await system.lifecycle.launch('nexus.calendar', { selectEventId: 'one' });
      await vi.waitFor(() => expect(title().value).toBe('by click'));
      expect(await stored('two')).toMatchObject({ title: 'by reminder' });

      type('by command');
      await system.lifecycle.launch('nexus.calendar', { createNew: true });
      await vi.waitFor(() => expect(title().value).toBe('New event'));
      expect(await stored('one')).toMatchObject({ title: 'by command' });

      type('by window');
      await system.lifecycle.close(id);
      expect((await all('events')).map((e) => e.title)).toContain('by window');
    });

    it('keeps it when the same event is clicked, and asks before the X drops it', async () => {
      await openForm();
      type('longer');
      card('one').click();
      expect(title().value).toBe('longer');
      const confirm = answer('confirm', false);
      button('Close').click();
      await vi.waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
      expect(title().value).toBe('longer');
      confirm.mockResolvedValue(true);
      button('Close').click();
      await vi.waitFor(() => expect(title()).toBeNull());
      expect(await stored('one')).toMatchObject({ title: 'one' });
    });

    it('keeps the form and the window open when it cannot be stored', async () => {
      const id = await openForm();
      type('important');
      const alert = answer('alert', undefined);
      const put = vi.spyOn(system.db, 'transaction').mockRejectedValue(new Error('disk full'));
      vi.spyOn(system.db, 'put').mockRejectedValue(new Error('disk full'));
      card('two').click();
      await vi.waitFor(() => expect(alert).toHaveBeenCalledWith('“important” could not be saved.'));
      expect(title().value).toBe('important');
      expect(await system.lifecycle.close(id)).toBe(false);
      put.mockRestore();
    });

    it('brings it back after a reload', async () => {
      const id = await openForm();
      type('half');
      button('Add reminder').click(); // 15 minutes, next to the 30 of the sample
      await reload('nexus.calendar', id);
      expect(title().value).toBe('half');
      button('Save').click();
      await vi.waitFor(async () => expect(await stored('one')).toMatchObject({ title: 'half', reminders: [30, 15] }));
    });

    it('does not lose a move of the same series made by dragging', async () => {
      await openForm();
      const series = { ...(await stored('two')), id: 'series', recurrence: { freq: 'daily' }, startTime: '08:00' };
      await ctx.storage.collection('events').put({ ...series, endTime: '09:00', reminders: [5, 10, 15] });
      const day = (date) => host.querySelector(`[data-date="${date}"] [data-event-id="series"]`);
      await vi.waitFor(() => expect(day('2026-05-06')).toBeTruthy());
      day('2026-05-06').click();
      type('lecture');
      const schedule = vi.spyOn(ctx.scheduler, 'schedule');
      const pointer = (kind, clientY) => new MouseEvent(kind, { bubbles: true, button: 0, clientY });
      const moved = day('2026-05-07');
      moved.dispatchEvent(pointer('pointerdown', 0));
      window.dispatchEvent(pointer('pointermove', 48));
      window.dispatchEvent(pointer('pointerup', 48));
      moved.click(); // the browser sends one after a drag
      await vi.waitFor(async () =>
        expect(await stored('series')).toMatchObject({
          title: 'lecture',
          overrides: { '2026-05-07': { startTime: '09:00', endTime: '10:00' } },
        }),
      );
      // Both changes set the reminders: once each, with the new title.
      await vi.waitFor(() => expect(schedule).toHaveBeenCalledTimes(6));
      await Promise.all(schedule.mock.results.map((call) => call.value));
      const jobs = (await ctx.scheduler.list()).filter((job) => job.args.args.selectEventId === 'series');
      expect(jobs.map((job) => job.title)).toEqual(['lecture', 'lecture', 'lecture']);
    });
  });

  describe('in the last hour of a day', () => {
    const day = '2026-05-04';
    const next = '2026-05-05';
    /** The part of an event on a day of the week view. */
    const card = (date, id = 'late') =>
      /** @type {HTMLElement} */ (host.querySelector(`[data-date="${date}"] [data-event-id="${id}"]`));
    /** Drags by hours; one hour is 48 px high. */
    const drag = (el, hours, from = 0) => {
      const pointer = (type, clientY) => new MouseEvent(type, { bubbles: true, button: 0, clientY });
      el.dispatchEvent(pointer('pointerdown', from * 48));
      if (hours) window.dispatchEvent(pointer('pointermove', (from + hours) * 48));
      window.dispatchEvent(pointer('pointerup', (from + hours) * 48));
    };
    const stored = () => ctx.storage.collection('events').get('late');
    /** Opens the week with an event. */
    async function openWeek(changes) {
      const id = await system.lifecycle.launch('nexus.calendar');
      const [sample] = await all('events');
      const event = { ...sample, startDate: day, endDate: day, startTime: '21:00', endTime: '22:00', recurrence: null };
      await ctx.storage.collection('events').put({ ...event, id: 'late', ...changes });
      await system.lifecycle.close(id, { force: true });
      await system.lifecycle.launch('nexus.calendar', { focusDate: day });
    }

    it('creates, moves and resizes an event up to midnight', async () => {
      await openWeek({});
      drag(host.querySelector(`.nx-cal-day-col[data-date="${day}"]`), 0, 23);
      const made = await vi.waitFor(async () => {
        const event = (await all('events')).find((e) => e.startTime === '23:00');
        if (!event) throw new Error('no new event');
        return event;
      });
      expect(made).toMatchObject({ startDate: day, endDate: next, endTime: '00:00' });

      drag(card(day), 5);
      const moved = { startDate: day, startTime: '23:00', endDate: next, endTime: '00:00' };
      await vi.waitFor(async () => expect(await stored()).toMatchObject(moved));
      await vi.waitFor(() => expect(card(day).textContent).toContain('23:00 – 00:00'));
      expect(card(next)).toBeNull();
      drag(card(day), -3);
      await vi.waitFor(async () => expect(await stored()).toMatchObject({ endDate: day, endTime: '21:00' }));
      await vi.waitFor(() => expect(card(day).textContent).toContain('20:00 – 21:00'));
      drag(card(day).querySelector('.nx-cal-resize-handle'), 5);
      await vi.waitFor(async () => expect(await stored()).toMatchObject({ ...moved, startTime: '20:00' }));
    });

    it('shows an event over midnight on both days and changes its end on the second', async () => {
      await openWeek({ startTime: '23:00', endTime: '02:00', recurrence: { freq: 'weekly' } });
      expect([card(day), card(next)].map((el) => el.style.height)).toEqual(['48px', '96px']);
      const handle = (date) => card(date).querySelector('.nx-cal-resize-handle');
      expect(handle(day)).toBeNull();
      drag(handle(next), 0); // a click only
      drag(handle(next), 1);
      await vi.waitFor(async () => expect((await stored()).overrides).toEqual({ [day]: { endTime: '03:00' } }));
    });

    it('moves the end with the start in the form', async () => {
      await openWeek({});
      card(day).click();
      const input = (label) =>
        [...host.querySelectorAll('.nx-field')].find((f) => f.firstChild.textContent === label).querySelector('input');
      for (const [label, value] of [
        ['Start date', '2026-06-10'],
        ['Start time', '23:30'],
      ]) {
        input(label).value = value;
        input(label).dispatchEvent(new Event('change', { bubbles: true }));
      }
      expect([input('End date').value, input('End time').value]).toEqual(['2026-06-11', '00:30']);
      button('Save').click();
      await vi.waitFor(async () =>
        expect(await stored()).toMatchObject({ startDate: '2026-06-10', endDate: '2026-06-11', endTime: '00:30' }),
      );
    });
  });
});

describe('Calendar reminders', () => {
  const field = (label) =>
    [...host.querySelectorAll('.nx-field')].find((f) => f.firstChild.textContent === label).querySelector('input');
  /** The times of the reminder jobs that are set. */
  const times = async () => (await ctx.scheduler.list()).map((job) => new Date(job.nextAt).toTimeString().slice(0, 5));
  /** Opens the form of an event. */
  async function open() {
    const id = await system.lifecycle.launch('nexus.calendar', { selectEventId: 'exam' });
    await vi.waitFor(() => expect(button('Save')).toBeTruthy());
    return id;
  }

  it('follow an event that is saved, moved and deleted', async () => {
    let id = await system.lifecycle.launch('nexus.calendar');
    const [sample] = (await all('events')).filter((e) => !e.recurrence); // tomorrow
    await ctx.storage.collection('events').put({ ...sample, id: 'exam', startTime: '14:00', reminders: [15] });
    await system.lifecycle.close(id, { force: true });

    id = await open();
    button('Save').click();
    await vi.waitFor(async () => expect(await times()).toEqual(['13:45']));
    await system.lifecycle.close(id, { force: true });

    id = await open();
    field('Start time').value = '00:30';
    button('Save').click();
    await vi.waitFor(async () => expect(await times()).toEqual(['00:15']));
    await system.lifecycle.close(id, { force: true });

    await open();
    answer('confirm', true);
    button('Delete').click();
    await vi.waitFor(async () => expect(await times()).toEqual([]));
  });

  it('ring for each occurrence of a repeating event, also of one made with an earlier version', async () => {
    const id = await system.lifecycle.launch('nexus.calendar');
    const sample = (await all('events')).find((e) => e.recurrence);
    const day = (n) => formatLocalDate(addDays(new Date(), n));
    const base = { ...sample, startDate: day(1), endDate: day(1), startTime: '14:00', reminders: [15], updatedAt: 1 };
    const lastYear = new Date().getFullYear() - 1;
    const events = [
      { ...base, title: 'gym', exdates: [day(8)], overrides: { [day(22)]: { startTime: '16:00' } } },
      { ...base, title: 'course', recurrence: { freq: 'weekly', interval: 2, byDay: ['MO', 'WE'], count: 9 } },
      { ...base, title: 'pills', recurrence: { freq: 'daily', interval: 3, until: day(40) }, reminders: [1440] },
      ...[`${lastYear}-01-31`, `${lastYear}-01-15`, `${lastYear}-05-01`].map((date) => ({
        ...base,
        title: `rent ${date}`,
        startDate: date,
        endDate: date,
        recurrence: { freq: 'monthly' },
        reminders: [1440],
      })),
    ].map((event) => ({ ...event, id: event.title }));
    for (const event of events) await ctx.storage.collection('events').put(event);
    await system.lifecycle.close(id, { force: true });
    await system.lifecycle.launch('nexus.calendar');

    const now = Date.now();
    const jobs = await ctx.scheduler.list();
    for (const event of events) {
      const rings = jobs
        .filter((job) => job.title === event.title)
        .flatMap((job) => occurrencesBetween(job.rule ?? { freq: 'once' }, job.at, now, now + 400 * 864e5));
      const expected = expandEventsInRange([event], day(0), day(402))
        .map((o) => new Date(`${o.startDate}T${o.startTime}`))
        .map((at) => at.setMinutes(at.getMinutes() - event.reminders[0]))
        .filter((at) => at > now && at <= now + 400 * 864e5);
      expect(rings.sort((a, b) => a - b).map((at) => new Date(at).toString())).toEqual(
        expected.map((at) => new Date(at).toString()),
      );
    }
    expect(jobs.find((job) => job.title === 'pills').body).toMatch(/^tomorrow 14:00/);
    expect(jobs.length).toBeLessThan(60);
    expect(jobs.map((job) => job.title)).not.toContain(sample.title); // a new user did not ask for it
  });

  it('and the calendar can differ for one occurrence of a series; the repeat rule cannot', async () => {
    const id = await system.lifecycle.launch('nexus.calendar');
    const sample = (await all('events')).find((e) => e.recurrence);
    const [first, second] = [1, 2].map((n) => formatLocalDate(addDays(new Date(), n)));
    const event = { ...sample, startDate: first, endDate: first, startTime: '14:00', recurrence: { freq: 'daily' } };
    await ctx.storage.collection('events').put({ ...event, id: 'exam', calendarId: 'personal', reminders: [15] });
    await system.lifecycle.close(id, { force: true });
    await system.lifecycle.launch('nexus.calendar', { focusDate: second, selectEventId: 'exam' });

    const select = (label) =>
      /** @type {HTMLSelectElement} */ (
        [...host.querySelectorAll('.nx-field')].find((f) => f.firstChild.textContent === label).querySelector('select')
      );
    const choose = (label, value) => {
      select(label).value = value;
      select(label).dispatchEvent(new Event('change', { bubbles: true }));
    };
    const onlyThis = () => /** @type {any} */ (select('Apply changes to').querySelector('[value="this"]'));
    choose('Repeat', 'weekly');
    expect(onlyThis().disabled).toBe(true);
    choose('Repeat', 'daily');
    expect(onlyThis().disabled).toBe(false);
    choose('Apply changes to', 'this');
    expect([select('Repeat').disabled, field('Repeat until').disabled]).toEqual([true, true]);

    choose('Calendar', 'work');
    button('Remove').click();
    host.querySelector('.nx-cal-reminders-list + div select').value = '60';
    button('Add reminder').click();
    button('Save').click();
    const stored = () => ctx.storage.collection('events').get('exam');
    await vi.waitFor(async () =>
      expect(await stored()).toMatchObject({
        calendarId: 'personal',
        reminders: [15],
        overrides: { [second]: { calendarId: 'work', reminders: [60] } },
      }),
    );
    await vi.waitFor(async () => expect((await times()).sort()).toEqual(['13:00', '13:45', '13:45']));

    await system.lifecycle.launch('nexus.calendar', { focusDate: second, selectEventId: 'exam' });
    await vi.waitFor(() => expect(select('Calendar').value).toBe('work'));
    expect(host.querySelector('.nx-cal-reminder-chip').textContent).toBe('60 min');

    answer('confirm', true);
    const work = [...host.querySelectorAll('.nx-cal-source-row')].find((row) => row.textContent === 'Work');
    button('Delete calendar', work).click();
    await vi.waitFor(async () => expect((await stored()).overrides[second].calendarId).toBe('personal'));
  });

  it('of a repeating event open the occurrence that they are for', async () => {
    const id = await system.lifecycle.launch('nexus.calendar');
    const sample = (await all('events')).find((e) => e.recurrence);
    const day = (n) => formatLocalDate(addDays(new Date(), n));
    const event = { ...sample, startDate: day(-20), endDate: day(-20), recurrence: { freq: 'daily' }, updatedAt: 1 };
    const overrides = { [day(3)]: { startDate: day(4), endDate: day(4), startTime: '20:00' } };
    await ctx.storage
      .collection('events')
      .put({ ...event, id: 'exam', startTime: '23:58', endTime: '23:59', overrides });
    await system.lifecycle.close(id, { force: true });
    await system.lifecycle.launch('nexus.calendar');

    const jobs = (await ctx.scheduler.list()).filter((job) => job.args.args.selectEventId === 'exam');
    const single = jobs.find((job) => !job.rule);
    await system.lifecycle.launch('nexus.calendar', single.args.args);
    expect([field('Start date').value, field('Start time').value]).toEqual([day(4), '20:00']);
    expect(host.querySelector('.nx-cal-mini-day.is-selected').textContent).toBe(
      String(addDays(new Date(), 4).getDate()),
    );

    // One job rings for many days: it opens the next occurrence.
    await system.lifecycle.launch('nexus.calendar', jobs.find((job) => job.rule).args.args);
    expect(field('Start date').value).toBe(day(0));
    expect(host.querySelector('.nx-cal-mini-day.is-selected').textContent).toBe(String(new Date().getDate()));
  });

  it('stop when a new import of the event has no reminder', async () => {
    const file = (alarm) =>
      `BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:exam\nSUMMARY:Exam\nDTSTART:20990406T100000\nDTEND:20990406T110000\n${alarm}END:VEVENT\nEND:VCALENDAR`;
    const id = await system.lifecycle.launch('nexus.calendar');
    const path = `${ctx.fs.home}/exam.ics`;
    await ctx.fs.writeFile(path, file('BEGIN:VALARM\nTRIGGER:-PT15M\nEND:VALARM\n'));
    await system.lifecycle.close(id, { force: true });
    const second = await system.lifecycle.launch('nexus.calendar', { intent: { path } });
    await vi.waitFor(async () => expect(await times()).toEqual(['09:45']));
    await ctx.fs.writeFile(path, file(''));
    await system.lifecycle.close(second, { force: true });
    await system.lifecycle.launch('nexus.calendar', { intent: { path } });
    await vi.waitFor(async () => expect(await times()).toEqual([]));
  });
});

describe('Tasks', () => {
  const nav = (name) =>
    /** @type {HTMLElement} */ (
      [...host.querySelectorAll('.nx-tasks-nav-item')].find((b) => b.children[1].textContent === name)
    );
  /** A project with one own section, one own column and one task in both. */
  async function clubProject() {
    await system.lifecycle.launch('nexus.tasks');
    const [sample] = await all('projects');
    const [task] = await all('tasks');
    await ctx.storage.collection('projects').put({
      ...sample,
      id: 'club',
      name: 'Club',
      sections: [{ id: 'games', name: 'Games' }],
      columns: [...sample.columns, { id: 'review', title: 'Review', wipLimit: 0 }],
    });
    const own = { id: 'own', title: 'Book the hall', projectId: 'club', sectionId: 'games', status: 'review' };
    await ctx.storage
      .collection('tasks')
      .put({ ...task, ...own, completed: false, dueDate: formatLocalDate(), updatedAt: Date.now() });
    await vi.waitFor(() => expect(nav('Club')).toBeTruthy());
  }
  const column = (id) => /** @type {HTMLElement} */ (host.querySelector(`[data-column="${id}"]`));

  it('shows a task of an own column on the boards outside its project', async () => {
    await clubProject();
    nav('Today').click();
    button('Kanban').click();
    expect(column('todo').textContent).toContain('Book the hall');
    nav('Club').click();
    expect(column('todo').textContent).not.toContain('Book the hall');
    expect(column('review').textContent).toContain('Book the hall');
  });

  it('deletes a section and an own column; their tasks stay', async () => {
    await clubProject();
    nav('Club').click();
    const confirm = answer('confirm', false);
    button('Delete section').click();
    expect(confirm.mock.calls[0][0]).toBe('Delete the section "Games"? Its tasks stay in the project: 1');
    confirm.mockResolvedValue(true);
    button('Delete section').click();
    const project = () => ctx.storage.collection('projects').get('club');
    await vi.waitFor(async () => expect((await project()).sections).toEqual([]));
    expect(host.textContent).toContain('Book the hall');

    button('Kanban').click();
    expect(button('Delete column', column('todo'))).toBeUndefined();
    button('Delete column', column('review')).click();
    await vi.waitFor(() => expect(column('todo').textContent).toContain('Book the hall'));
    await vi.waitFor(async () => expect((await project()).columns.map((c) => c.id)).toEqual(['todo', 'doing', 'done']));
    expect(await ctx.storage.collection('tasks').get('own')).toMatchObject({ sectionId: '', status: 'todo' });
  });

  it('shows the sections of a project without tasks', async () => {
    await clubProject();
    await ctx.storage.collection('tasks').delete('own');
    nav('Club').click();
    await vi.waitFor(() => expect(button('Delete section')).toBeTruthy());
  });
});

describe('Clipboard', () => {
  const openPinned = async () => {
    host.querySelectorAll('.nx-cb-tab')[1].click();
    await vi.waitFor(() => expect(host.querySelectorAll('.nx-cb-tab')[1].className).toContain('is-active'));
    await vi.waitFor(() => expect(button('Unpin')).toBeTruthy());
  };

  it('asks before an unpin that deletes the only copy of a text', async () => {
    await system.lifecycle.launch('nexus.clipboard');
    const pinned = ctx.storage.collection('pinned');
    const clip = { id: 'old', text: 'IBAN DE00', kind: 'text', app: 'system', at: 1, pinnedAt: 1 };
    await pinned.put(clip);
    const confirm = answer('confirm', false);
    await openPinned();
    button('Unpin').click();
    await vi.waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(await pinned.get('old')).toEqual(clip);
    confirm.mockResolvedValue(true);
    button('Unpin').click();
    await vi.waitFor(async () => expect(await all('pinned')).toEqual([]));
  });

  it('does not ask while the history still has the text', async () => {
    await system.lifecycle.launch('nexus.clipboard');
    document.execCommand = () => true; // jsdom has no clipboard
    await ctx.clipboard.writeText('milk');
    const confirm = answer('confirm', false);
    host.querySelectorAll('.nx-cb-tab')[0].click();
    await vi.waitFor(() => expect(button('Pin')).toBeTruthy());
    button('Pin').click();
    await vi.waitFor(async () => expect(await all('pinned')).toHaveLength(1));
    await openPinned();
    button('Unpin').click();
    await vi.waitFor(async () => expect(await all('pinned')).toEqual([]));
    expect(confirm).not.toHaveBeenCalled();
  });
});

describe('Calculator', () => {
  const press = (...keys) => keys.forEach((key) => button(key).click());

  it('repaints an open plot when the theme changes', async () => {
    const pen = { clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, strokeStyle: '' };
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(pen);
    await system.lifecycle.launch('nexus.calculator');
    press('Graphing');
    await vi.waitFor(() => expect(pen.strokeStyle).toBe(ctx.theme.token('warning')));
    const previous = pen.strokeStyle;
    await system.settings.set('system', 'theme', 'arctic-light');
    await vi.waitFor(() => expect(pen.strokeStyle).not.toBe(previous));
    expect(pen.strokeStyle).toBe(ctx.theme.token('warning'));
  });

  it('keeps the calculation over a reload', async () => {
    const shown = () => ['.nx-calc-expr', '.nx-calc-display'].map((sel) => host.querySelector(sel)?.textContent);
    const id = await system.lifecycle.launch('nexus.calculator');
    press('Scientific', '7', '×', '6', '=');
    await reload('nexus.calculator', id);
    expect(shown()).toEqual(['7*6 =', '42']);
    expect(button('sin')).toBeTruthy();
    press('5'); // a digit after a result starts a new calculation
    expect(shown()[1]).toBe('5');
  });

  it('keeps the programmer value, the function and the statistics data', async () => {
    const id = await system.lifecycle.launch('nexus.calculator');
    const field = (selector) => host.querySelector(`.nx-calc-body ${selector}`);
    const type = (selector, value) => {
      field(selector).value = value;
      field(selector).dispatchEvent(new Event('input', { bubbles: true }));
    };
    press('Programmer', 'NOT');
    const hex = field('.nx-calc-base-val').textContent;
    press('Graphing');
    type('input', 'sin(x)');
    press('Statistics');
    type('textarea', '1, 2, 3');
    await reload('nexus.calculator', id);
    expect(field('textarea').value).toBe('1, 2, 3');
    press('Graphing');
    expect(field('input').value).toBe('sin(x)');
    press('Programmer');
    expect(field('.nx-calc-base-val').textContent).toBe(hex);
  });
});

describe('Focus', () => {
  /** Starts the timer with a clock that the test moves. */
  async function start() {
    const id = await system.lifecycle.launch('nexus.focus');
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    button('Start').click();
    return id;
  }
  const minutes = async () => (await all('sessions')).map((s) => s.durationMinutes);
  const digits = () => host.querySelector('.nx-focus-digits').textContent;
  afterEach(() => vi.useRealTimers());

  it('logs only the minutes that passed when the user ends a phase early', async () => {
    await start();
    vi.advanceTimersByTime(7 * 60_000);
    button('Finish / Next').click();
    await vi.waitFor(async () => expect(await minutes()).toEqual([7]));
    button('Focus Work').click();
    button('Finish / Next').click(); // nothing passed: nothing to log
    await vi.waitFor(() => expect(host.querySelector('.nx-focus-phase-badge').textContent).toBe('Short Break'));
    expect(await minutes()).toEqual([7]);
  });

  it('goes on while the window is minimized', async () => {
    const id = await start();
    system.lifecycle.suspend(id, 'minimized');
    vi.advanceTimersByTime(10 * 60_000);
    expect(digits()).toBe('15:00');
    vi.advanceTimersByTime(15 * 60_000);
    await vi.waitFor(async () => expect(await minutes()).toEqual([25]));
    expect(globalThis.__nexusFocusBlocker.active).toBe(false);
  });

  it('counts the time in which the browser ran no timers', async () => {
    await start();
    vi.setSystemTime(Date.now() + 5 * 60_000);
    vi.advanceTimersByTime(1000);
    expect(digits()).toBe('19:59');
    vi.setSystemTime(Date.now() + 60 * 60_000);
    vi.advanceTimersByTime(1000);
    await vi.waitFor(async () => expect(await minutes()).toEqual([25]));
  });
});

describe('A window that stays open past midnight', () => {
  beforeEach(() =>
    vi.useFakeTimers({
      toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'],
      now: new Date(2026, 2, 10, 23, 59, 30),
    }),
  );
  afterEach(() => vi.useRealTimers());
  const midnight = async () => {
    await vi.advanceTimersByTimeAsync(1000); // the reload after the first records, still on the old day
    for (let i = 0; i < 50; i++) await new Promise((done) => setImmediate(done));
    await vi.advanceTimersByTimeAsync(60_000);
  };

  it('Calendar moves on to the new day and keeps the typed text', async () => {
    await system.lifecycle.launch('nexus.calendar', { focusDate: '2026-03-10' });
    button('Day').click();
    host.querySelector('.nx-cal-quick-input').value = 'Lunch 13:00';
    await midnight();
    expect(host.querySelector('.nx-cal-mini-day.is-today').textContent).toBe('11');
    expect(host.querySelector('.nx-cal-period-title').textContent).toContain('March 11');
    expect(host.querySelector('.nx-cal-quick-input').value).toBe('Lunch 13:00');
  });

  it('Calendar stays on the day that the user opened', async () => {
    await system.lifecycle.launch('nexus.calendar', { focusDate: '2026-03-20' });
    button('Day').click();
    await midnight();
    expect(host.querySelector('.nx-cal-period-title').textContent).toContain('March 20');
  });

  it('Tasks moves a task of yesterday to Overdue', async () => {
    await system.lifecycle.launch('nexus.tasks');
    const overdue = () => host.querySelectorAll('.nx-tasks-nav-item')[3].textContent;
    const before = overdue();
    await midnight();
    await vi.waitFor(() => expect(overdue()).not.toBe(before));
  });

  it('Habits checks in for the new day', async () => {
    await system.lifecycle.launch('nexus.habits');
    await ctx.storage
      .collection('habits')
      .put({ id: 'read', name: 'Read', freq: 'daily', color: 'blue', icon: 'book' });
    await vi.waitFor(() => expect(button('Check in')).toBeTruthy());
    button('Check in').click();
    await vi.waitFor(() => expect(button('Check in')).toBeUndefined());
    await midnight();
    await vi.waitFor(() => expect(button('Check in')).toBeTruthy());
    button('Check in').click();
    await vi.waitFor(async () => expect((await all('logs')).map((l) => l.date)).toEqual(['2026-03-10', '2026-03-11']));
  });

  it('Journal dates an empty new entry with the new day, but keeps the date of a started one', async () => {
    await system.lifecycle.launch('nexus.journal');
    const date = () => host.querySelector('input[type="date"]').value;
    expect(date()).toBe('2026-03-10');
    await midnight();
    await vi.waitFor(() => expect(date()).toBe('2026-03-11'));
    const text = host.querySelector('textarea');
    text.value = 'Late again';
    text.dispatchEvent(new Event('input', { bubbles: true }));
    vi.setSystemTime(new Date(2026, 2, 12, 0, 1));
    await midnight();
    expect(date()).toBe('2026-03-11');
  });
});
