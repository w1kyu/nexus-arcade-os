// @ts-check
// Nexus Timetable: weekly course grid, biweekly A/B weeks, semester periods,
// Now & Next cards, calendar sync via ~/.config/timetable-snapshot.json, study links.
import { formatLocalDate } from '../../ui/dates.js';
import { button, h, released, replace } from '../../ui/dom.js';
import { openModal } from '../../ui/overlay.js';
import { createRecordForms, updateRecord } from '../../ui/record-form.js';
import { joinPath } from '../../ui/paths.js';
import {
  activeCourses,
  computeNowAndNext,
  COURSE_COLORS,
  COURSE_TYPES,
  exportTimetableToICS,
  exportTimetableToJSON,
  firstCourseDate,
  isCourseActiveThisWeek,
  timeToMinutes,
  timeUntil,
  weekTypeFor,
} from './model.js';
import './styles.css';

/** @typedef {import('./model.js').Course} Course */
/** @typedef {import('./model.js').Semester} Semester */
/** @typedef {import('./model.js').AttendanceRecord} AttendanceRecord */

const DAY_LABELS = ['mon', 'tue', 'wed', 'thu', 'fri'];

/**
 * Writes shared snapshot so Calendar displays Timetable courses as an overlay layer.
 * @param {import('../../kernel/types').AppContext} ctx
 * @param {Course[]} courses
 */
async function writeTimetableSnapshot(ctx, courses) {
  try {
    const snapPath = joinPath(String(ctx.fs.home), '.config/timetable-snapshot.json');
    const payload = {
      updatedAt: Date.now(),
      slots: courses.map((c) => ({
        id: c.id,
        title: c.name,
        dayOfWeek: c.dayOfWeek,
        startTime: c.startTime,
        endTime: c.endTime,
        room: c.room,
        color: c.color,
        // A course in week A or B only: one of its days; it comes every 14 days from there.
        biweeklyFrom:
          c.weekType && c.weekType !== 'all'
            ? firstCourseDate(c, formatLocalDate(), (d) => weekTypeFor(ctx, d))
            : undefined,
      })),
    };
    await ctx.fs.writeFile(snapPath, JSON.stringify(payload), { createParents: true });
  } catch {
    // Ignore errors in tests/bare host
  }
}

const withRoom = (/** @type {Course} */ c) => (c.room ? `${c.name} (${c.room})` : c.name);

/** The text key of a course type, for example `typeLecture`. @param {string} type */
const typeKey = (type) => `type${type[0].toUpperCase()}${type.slice(1)}`;

/**
 * Terminal command handler: `timetable [next | today | list]`.
 * @type {Record<string, (ctx: import('../../kernel/types').HeadlessContext, io: import('../../kernel/types').TerminalIo) => Promise<number>>}
 */
export const terminal = {
  async timetable(ctx, io) {
    const { t } = ctx.i18n;
    const courses = await activeCourses(ctx);
    const sub = io.args[0] ?? 'next';

    if (sub === 'next') {
      const { current, next, minutesToNext } = computeNowAndNext(courses, new Date(), weekTypeFor(ctx));
      if (current) {
        io.out(`${t('cli.now', { ...current, room: current.room || t('cli.noRoom') })}\n`);
      }
      if (next) {
        io.out(
          `${t('cli.next', { ...next, room: next.room || t('cli.noRoom'), until: timeUntil(t, minutesToNext) })}\n`,
        );
      }
      if (!current && !next) {
        io.out(`${ctx.i18n.t('cli.none')}\n`);
      }
      return 0;
    }

    if (sub === 'today') {
      const dow = new Date().getDay();
      const todayCourses = courses
        .filter((c) => c.dayOfWeek === dow && isCourseActiveThisWeek(c, weekTypeFor(ctx)))
        .sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime));
      if (!todayCourses.length) {
        io.out(`${ctx.i18n.t('cli.noneToday')}\n`);
        return 0;
      }
      for (const c of todayCourses) {
        io.out(`[${c.startTime}-${c.endTime}] ${c.name} (${t(typeKey(c.type))}) @ ${c.room || t('cli.noRoom')}\n`);
      }
      return 0;
    }

    if (sub !== 'list') {
      io.err('Usage: timetable [next | today | list]\n');
      return 1;
    }
    for (const c of courses) {
      const day = t(['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][c.dayOfWeek]);
      io.out(`[${day} ${c.startTime}-${c.endTime}] ${c.name}${c.lecturer ? ` - ${c.lecturer}` : ''}\n`);
    }
    return 0;
  },
};

/** @type {import('../../kernel/types').AppModule['commands']} */
export const commands = {
  'timetable.next': async (ctx) => {
    const courses = await activeCourses(ctx);
    const { current, next, minutesToNext } = computeNowAndNext(courses, new Date(), weekTypeFor(ctx));
    const text = current
      ? withRoom(current)
      : next
        ? `${withRoom(next)} · ${timeUntil(ctx.i18n.t, minutesToNext)}`
        : ctx.i18n.t('noUpcomingCourse');
    ctx.notify({ title: ctx.i18n.t('nowAndNext'), body: text });
  },
  'timetable.newCourse': (ctx) =>
    ctx.commands.execute('shell.launchApp', {
      appId: 'nexus.timetable',
      // An intent also reaches a window that is already open.
      args: { intent: { action: 'open', type: 'application/x-nexus-timetable', data: { action: 'new' } } },
    }),
};

/**
 * Mounts the Timetable window.
 * @param {HTMLElement} container
 * @param {import('../../kernel/types').AppContext} ctx
 * @param {import('../../kernel/types').LaunchArgs} args
 */
export async function mount(container, ctx, args = {}) {
  const t = (/** @type {string} */ k, /** @type {Record<string, unknown>} */ v) => ctx.i18n.t(k, v);
  const semestersCol = /** @type {import('../../kernel/types').Collection<Semester>} */ (
    ctx.storage.collection('semesters')
  );
  const coursesCol = /** @type {import('../../kernel/types').Collection<Course>} */ (ctx.storage.collection('courses'));
  const attendanceCol = /** @type {import('../../kernel/types').Collection<AttendanceRecord>} */ (
    ctx.storage.collection('attendance')
  );

  const forms = createRecordForms(ctx, {
    semester: { col: semestersCol, open: promptEditSemester },
    course: { col: coursesCol, open: promptEditCourse },
  });

  /** @type {Semester[]} */
  let semesters = [];
  /** @type {Course[]} */
  let courses = [];
  /** @type {string} */
  let activeSemesterId = '';
  /** The week that the grid shows. @type {'A' | 'B'} */
  let currentWeekType = weekTypeFor(ctx);
  const semesterCourses = () => courses.filter((c) => c.semesterId === activeSemesterId);

  async function loadData() {
    semesters = await semestersCol.all();
    courses = await coursesCol.all();

    if (!semesters.length) {
      const defaultSem = {
        id: crypto.randomUUID(),
        name: ctx.i18n.locale === 'de' ? 'Wintersemester 2026/27' : 'Winter Semester 2026/27',
        startDate: '2026-10-01',
        endDate: '2027-03-31',
        active: true,
        archived: false,
      };
      await semestersCol.put(defaultSem);
      semesters = [defaultSem];
    }

    const active = semesters.find((s) => s.active) || semesters[0];
    activeSemesterId = active.id;

    // The samples come once: a person who deletes them does not want them back.
    const samplesAdded = await ctx.storage.kv.get('samplesAdded', false);
    if (!samplesAdded) await ctx.storage.kv.set('samplesAdded', true);
    if (!samplesAdded && !courses.length) {
      const seeded = [
        {
          id: crypto.randomUUID(),
          semesterId: activeSemesterId,
          name: ctx.i18n.locale === 'de' ? 'Betriebssysteme' : 'Operating Systems',
          code: 'CS201',
          type: /** @type {const} */ ('lecture'),
          lecturer: 'Prof. Dr. Weber',
          room: 'C213',
          color: 'cyan',
          dayOfWeek: 1, // Mon
          startTime: '08:15',
          endTime: '09:45',
          weekType: /** @type {const} */ ('all'),
        },
        {
          id: crypto.randomUUID(),
          semesterId: activeSemesterId,
          name: ctx.i18n.locale === 'de' ? 'Algorithmen & Datenstrukturen' : 'Algorithms & Data Structures',
          code: 'CS102',
          type: /** @type {const} */ ('lecture'),
          lecturer: 'Prof. Dr. Klein',
          room: 'H1',
          color: 'emerald',
          dayOfWeek: 2, // Tue
          startTime: '10:00',
          endTime: '11:30',
          weekType: /** @type {const} */ ('all'),
        },
        {
          id: crypto.randomUUID(),
          semesterId: activeSemesterId,
          name: ctx.i18n.locale === 'de' ? 'Mathematik 1 Praktikum' : 'Mathematics 1 Lab',
          code: 'MATH101',
          type: /** @type {const} */ ('lab'),
          lecturer: 'Dr. Becker',
          room: 'Lab 4',
          color: 'purple',
          dayOfWeek: 3, // Wed
          startTime: '14:15',
          endTime: '15:45',
          weekType: /** @type {const} */ ('A'),
        },
      ];
      for (const c of seeded) await coursesCol.put(c);
      courses = seeded;
    }

    await writeTimetableSnapshot(ctx, semesterCourses());
  }

  const root = h('div', { class: 'nx-tt' });
  container.replaceChildren(root);

  function render() {
    replace(root);

    // The grid grows for courses outside the hours from the settings.
    const startHour = Math.min(
      Number(ctx.settings.get('dayStartHour')) || 8,
      ...semesterCourses().map((c) => Math.floor(timeToMinutes(c.startTime) / 60)),
    );
    const endHour = Math.max(
      Number(ctx.settings.get('dayEndHour')) || 20,
      ...semesterCourses().map((c) => Math.ceil(timeToMinutes(c.endTime) / 60)),
    );

    // 1. Toolbar
    const semesterSelect = h('select', { class: 'nx-select', 'aria-label': ctx.i18n.t('activeSemester') });
    for (const sem of semesters.filter((s) => !s.archived)) {
      const opt = h('option', { value: sem.id, text: sem.name });
      if (sem.id === activeSemesterId) opt.selected = true;
      semesterSelect.append(opt);
    }
    semesterSelect.addEventListener('change', () => void showSemester(semesterSelect.value));

    const weekToggleBtn = button({
      label: t('currentWeek', { type: currentWeekType }),
      icon: 'refresh',
      onClick: () => {
        currentWeekType = currentWeekType === 'A' ? 'B' : 'A';
        render();
      },
    });

    const toolbar = h(
      'div',
      { class: 'nx-tt-toolbar' },
      h(
        'div',
        { class: 'nx-tt-toolbar-left' },
        h('strong', { text: t('appTitle') }),
        semesterSelect,
        button({
          icon: 'edit',
          title: t('editSemester'),
          onClick: () => promptEditSemester(semesters.find((s) => s.id === activeSemesterId)),
        }),
        button({ icon: 'plus', title: t('newSemester'), onClick: () => promptEditSemester() }),
        weekToggleBtn,
      ),
      h(
        'div',
        { class: 'nx-tt-toolbar-right' },
        button({
          label: t('newCourse'),
          icon: 'plus',
          variant: 'primary',
          onClick: () => promptEditCourse(),
        }),
        button({
          label: t('exportICS'),
          icon: 'download',
          onClick: () => {
            const activeSem = semesters.find((s) => s.id === activeSemesterId);
            const ics = exportTimetableToICS(semesterCourses(), activeSem, (d) => weekTypeFor(ctx, d));
            ctx.fs.downloadBlob(new Blob([ics], { type: 'text/calendar' }), 'timetable.ics');
          },
        }),
        button({
          label: t('exportJSON'),
          icon: 'upload',
          onClick: () => {
            const activeSem = semesters.find((s) => s.id === activeSemesterId) || semesters[0];
            const json = exportTimetableToJSON(activeSem, semesterCourses());
            ctx.fs.downloadBlob(new Blob([json], { type: 'application/json' }), 'timetable.json');
          },
        }),
      ),
    );

    // 2. Now & Next bar
    const nowNext = computeNowAndNext(semesterCourses(), new Date(), weekTypeFor(ctx));
    const nowCard = h(
      'div',
      { class: 'nx-tt-nn-card is-now' },
      h('span', { class: 'nx-tt-nn-tag', text: t('now') }),
      h(
        'div',
        {},
        nowNext.current
          ? h('strong', { text: withRoom(nowNext.current) })
          : h('span', { style: { opacity: '0.6' }, text: t('noCurrentCourse') }),
      ),
    );
    const nextCard = h(
      'div',
      { class: 'nx-tt-nn-card is-next' },
      h('span', { class: 'nx-tt-nn-tag', text: t('next') }),
      h(
        'div',
        {},
        nowNext.next
          ? h('strong', {
              text: `${withRoom(nowNext.next)} ${nowNext.minutesToNext ? ` · ${timeUntil(t, nowNext.minutesToNext)}` : ''}`,
            })
          : h('span', { style: { opacity: '0.6' }, text: t('noUpcomingCourse') }),
      ),
    );
    const nowNextBar = h('div', { class: 'nx-tt-now-next-bar' }, nowCard, nextCard);

    // 3. Grid container
    const gridContainer = h('div', {
      class: 'nx-tt-grid-container',
      tabindex: '0',
      role: 'region',
      'aria-label': t('currentWeek', { type: currentWeekType }),
    });

    // Grid header
    const gridHeader = h('div', { class: 'nx-tt-grid-header' }, h('div', { text: '' }));
    for (let i = 0; i < 5; i++) {
      gridHeader.append(h('div', { text: t(DAY_LABELS[i]) }));
    }

    // Grid body
    const gridBody = h('div', { class: 'nx-tt-grid-body' });

    // Hours column
    const hourCol = h('div', { class: 'nx-tt-hour-col' });
    for (let hIndex = startHour; hIndex < endHour; hIndex++) {
      hourCol.append(h('div', { class: 'nx-tt-hour-cell', text: `${String(hIndex).padStart(2, '0')}:00` }));
    }
    gridBody.append(hourCol);

    // 5 day columns (Monday = 1 ... Friday = 5)
    for (let dayIndex = 1; dayIndex <= 5; dayIndex++) {
      const dayCol = h('div', { class: 'nx-tt-day-col', dataset: { day: String(dayIndex) } });

      const dayCourses = semesterCourses().filter(
        (c) => c.dayOfWeek === dayIndex && isCourseActiveThisWeek(c, currentWeekType),
      );

      for (const course of dayCourses) {
        const startM = timeToMinutes(course.startTime);
        const endM = timeToMinutes(course.endTime);
        const topPx = (startM - startHour * 60) * (60 / 60);
        const heightPx = Math.max(28, (endM - startM) * (60 / 60) - 2);

        const card = h(
          'div',
          {
            class: `nx-tt-card nx-tt-color-${course.color || 'cyan'}`,
            style: { top: `${topPx}px`, height: `${heightPx}px` },
            onclick: () => showCourseDetails(course),
          },
          h(
            'div',
            { class: 'nx-tt-card-title', text: course.name },
            course.code
              ? h('span', { style: { opacity: '0.7', marginLeft: '4px', fontSize: '10px' }, text: course.code })
              : null,
          ),
          h(
            'div',
            { class: 'nx-tt-card-meta' },
            h('span', { text: `${course.startTime} - ${course.endTime}` }),
            course.room ? h('span', { text: `· ${course.room}` }) : null,
          ),
        );
        dayCol.append(card);
      }

      gridBody.append(dayCol);
    }

    gridContainer.append(gridHeader, gridBody);
    root.append(toolbar, nowNextBar);
    if (!semesterCourses().length) root.append(h('p', { text: t('noCoursesYet') }));
    root.append(gridContainer);
  }

  /** Shows a semester. The widget, the Terminal and the Calendar follow. @param {string} id */
  async function showSemester(id) {
    activeSemesterId = id;
    for (const s of semesters.filter((s) => s.active !== (s.id === id))) {
      s.active = s.id === id;
      await updateRecord(ctx, semestersCol, s.id, { active: s.active });
    }
    await writeTimetableSnapshot(ctx, semesterCourses());
    render();
  }

  /** @param {Course} course */
  async function deleteCourse(course) {
    for (const a of await attendanceOf(course)) await attendanceCol.delete(a.id);
    await coursesCol.delete(course.id);
    courses = courses.filter((c) => c.id !== course.id);
  }

  const attendanceOf = (/** @type {Course} */ course) => attendanceCol.all({ index: 'courseId', equals: course.id });

  /**
   * @param {Semester} [existing]
   * @param {import('../../ui/record-form.js').FormDraft} [draft]
   */
  async function promptEditSemester(existing, draft) {
    const field = (/** @type {string} */ type, /** @type {string} */ value) =>
      h('input', { class: 'nx-input', type, value });
    const nameInput = field('text', existing?.name ?? '');
    const startInput = field('date', existing?.startDate ?? '');
    const endInput = field('date', existing?.endDate ?? '');
    const form = h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
      h('label', {}, t('semesterName'), nameInput),
      h('label', {}, t('startDate'), startInput),
      h('label', {}, t('endDate'), endInput),
    );
    const read = () => ({ name: nameInput.value.trim(), startDate: startInput.value, endDate: endInput.value });
    const edit = forms.track('semester', { form, record: existing, read, draft });
    await openModal({
      title: t(existing ? 'editSemester' : 'newSemester'),
      body: form,
      actions: [
        // The last one stays: a course needs a semester.
        ...(existing && semesters.length > 1
          ? [
              {
                label: t('deleteSemester'),
                value: true,
                variant: /** @type {const} */ ('danger'),
                accept: async () => {
                  if (!(await ctx.dialog.confirm(t('confirmDeleteSemester')))) return false;
                  for (const c of courses.filter((c) => c.semesterId === existing.id)) await deleteCourse(c);
                  await semestersCol.delete(existing.id);
                  semesters = semesters.filter((s) => s.id !== existing.id);
                  await showSemester(semesters[0].id);
                  return true;
                },
              },
            ]
          : []),
        { label: t('cancel'), value: false },
        {
          label: t('save'),
          value: true,
          variant: 'primary',
          accept: async () => {
            if (!nameInput.value.trim() || !startInput.value || !endInput.value) return false;
            if (endInput.value <= startInput.value) {
              await ctx.dialog.alert(t('endDateBeforeStart'));
              return false;
            }
            const item = await edit.save({ archived: false, active: false });
            if (!item) return false;
            semesters = [...semesters.filter((s) => s.id !== item.id), item];
            await showSemester(item.id);
            return true;
          },
        },
      ],
    });
    await edit.done();
  }

  /**
   * Opens course detail modal with study links (Notes, Tasks, Flashcards) & attendance.
   * @param {Course} course
   */
  async function showCourseDetails(course) {
    /** Closes the dialog: it would cover the app that a study link opens. */
    let close = (/** @type {string} */ _value) => {};
    const body = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '12px' } });

    body.append(
      h('div', {}, h('strong', { text: `${course.name} (${course.code || t(typeKey(course.type))})` })),
      h(
        'div',
        { style: { fontSize: '12px', opacity: '0.85' } },
        `${t('lecturer')}: ${course.lecturer || '—'} · ${t('room')}: ${course.room || '—'}`,
      ),
      h(
        'div',
        { style: { fontSize: '12px', opacity: '0.85' } },
        `${t('startTime')}: ${course.startTime} - ${course.endTime} · ${t('recurrence')}: ${course.weekType === 'all' ? t('recurrenceAll') : course.weekType === 'A' ? t('recurrenceA') : t('recurrenceB')}`,
      ),
    );

    // Cross-app study links!
    const linksDiv = h('div', { class: 'nx-tt-links' });

    // Link: Notes
    linksDiv.append(
      button({
        label: t('openNotes'),
        icon: 'note',
        onClick: async () => {
          const notesDir = `${ctx.fs.home}/Documents/Notes/Courses/${course.name.replace(/[/\\?%*:|"<>]/g, '_')}`;
          await ctx.fs.mkdir(notesDir, { recursive: true });
          const notePath = `${notesDir}/Overview.md`;
          if (!(await ctx.fs.exists(notePath))) {
            await ctx.fs.writeFile(
              notePath,
              `# ${course.name}\n\n${t('lecturer')}: ${course.lecturer || '—'}\n${t('room')}: ${course.room || '—'}\n\n## ${t('lectureNotes')}\n\n`,
            );
          }
          close('close');
          await ctx.intents.open(notePath, { with: 'nexus.notes' });
        },
      }),
    );

    // Link: Tasks
    linksDiv.append(
      button({
        label: t('openTasks'),
        icon: 'checklist',
        onClick: async () => {
          close('close');
          await ctx.commands.execute('shell.launchApp', { appId: 'nexus.tasks' });
        },
      }),
    );

    // Link: Flashcards
    linksDiv.append(
      button({
        label: t('openFlashcards'),
        icon: 'cards',
        onClick: async () => {
          close('close');
          await ctx.commands.execute('shell.launchApp', {
            appId: 'nexus.flashcards',
            args: {
              intent: { action: 'open', type: 'application/x-nexus-flashcards', data: { deckName: course.name } },
            },
          });
        },
      }),
    );

    body.append(h('strong', { style: { marginTop: '8px' }, text: t('links') }), linksDiv);

    // Attendance buttons
    const STATUS = { attended: 'markAttended', cancelled: 'markCancelled', absent: 'markAbsent' };
    const mark = async (/** @type {AttendanceRecord['status']} */ status) => {
      const date = formatLocalDate();
      await attendanceCol.put({ id: `${course.id}:${date}`, courseId: course.id, date, status });
      ctx.notify({ title: course.name, body: t(STATUS[status]) });
      await showAttendance();
    };
    const attDiv = h(
      'div',
      { style: { display: 'flex', gap: '8px', marginTop: '6px' } },
      button({ label: t('markAttended'), icon: 'check', variant: 'primary', onClick: () => mark('attended') }),
      button({ label: t('markCancelled'), icon: 'x', onClick: () => mark('cancelled') }),
    );
    const attList = h('ul', { class: 'nx-tt-attendance' });
    async function showAttendance() {
      const records = (await attendanceOf(course)).sort((a, b) => b.date.localeCompare(a.date));
      replace(
        attList,
        ...records.map((r) =>
          h(
            'li',
            {},
            `${ctx.i18n.date(new Date(`${r.date}T12:00:00`), { dateStyle: 'medium' })} · ${t(STATUS[r.status])}`,
            button({
              icon: 'trash',
              title: t('deleteAttendance'),
              variant: 'ghost',
              size: 'sm',
              onClick: async () => {
                if (!(await ctx.dialog.confirm(t('confirmDeleteAttendance')))) return;
                await attendanceCol.delete(r.id);
                await showAttendance();
              },
            }),
          ),
        ),
      );
    }
    await showAttendance();
    body.append(h('strong', { style: { marginTop: '8px' }, text: t('attendance') }), attDiv, attList);

    await openModal({
      title: course.name,
      body,
      onOpen: (fn) => (close = fn),
      actions: [
        {
          label: t('delete'),
          value: 'delete',
          variant: 'danger',
          accept: async () => {
            const confirmed = await ctx.dialog.confirm(t('confirmDelete'));
            if (confirmed) {
              await deleteCourse(course);
              await writeTimetableSnapshot(ctx, semesterCourses());
              render();
              return true;
            }
            return false;
          },
        },
        {
          label: t('editCourse'),
          value: 'edit',
          variant: 'primary',
          accept: async () => {
            close('edit'); // first: it gives the focus back, which would take it from the next dialog
            void promptEditCourse(course);
            return true;
          },
        },
        { label: t('close'), value: 'close' },
      ],
    });
  }

  /**
   * Prompts to create or edit a course.
   * @param {Course} [existing]
   * @param {import('../../ui/record-form.js').FormDraft} [draft]
   */
  async function promptEditCourse(existing, draft) {
    const nameInput = h('input', {
      class: 'nx-input',
      type: 'text',
      value: existing?.name || '',
      placeholder: t('namePlaceholder'),
    });
    const codeInput = h('input', {
      class: 'nx-input',
      type: 'text',
      value: existing?.code || '',
      placeholder: t('codePlaceholder'),
    });
    const lecturerInput = h('input', {
      class: 'nx-input',
      type: 'text',
      value: existing?.lecturer || '',
      placeholder: t('lecturerPlaceholder'),
    });
    const roomInput = h('input', {
      class: 'nx-input',
      type: 'text',
      value: existing?.room || '',
      placeholder: t('roomPlaceholder'),
    });
    const startInput = h('input', { class: 'nx-input', type: 'time', value: existing?.startTime || '08:15' });
    const endInput = h('input', { class: 'nx-input', type: 'time', value: existing?.endTime || '09:45' });

    const daySelect = h('select', { class: 'nx-select' });
    for (let d = 1; d <= 5; d++) {
      const opt = h('option', { value: String(d), text: t(DAY_LABELS[d - 1]) });
      if (existing ? existing.dayOfWeek === d : d === 1) opt.selected = true;
      daySelect.append(opt);
    }

    const typeSelect = h('select', { class: 'nx-select' });
    for (const ct of COURSE_TYPES) {
      const opt = h('option', { value: ct, text: t(typeKey(ct)) });
      if (existing?.type === ct) opt.selected = true;
      typeSelect.append(opt);
    }

    const weekSelect = h('select', { class: 'nx-select' });
    weekSelect.append(
      h('option', { value: 'all', text: t('recurrenceAll'), selected: existing?.weekType === 'all' }),
      h('option', { value: 'A', text: t('recurrenceA'), selected: existing?.weekType === 'A' }),
      h('option', { value: 'B', text: t('recurrenceB'), selected: existing?.weekType === 'B' }),
    );

    const colorSelect = h('select', { class: 'nx-select' });
    for (const col of COURSE_COLORS) {
      const opt = h('option', { value: col, text: t(`colors.${col}`) });
      if (existing?.color === col) opt.selected = true;
      colorSelect.append(opt);
    }

    const form = h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
      h('label', {}, t('courseName'), nameInput),
      h('label', {}, t('courseCode'), codeInput),
      h('label', {}, t('courseType'), typeSelect),
      h('label', {}, t('lecturer'), lecturerInput),
      h('label', {}, t('room'), roomInput),
      h('label', {}, t('dayOfWeek'), daySelect),
      h(
        'div',
        { style: { display: 'flex', gap: '8px' } },
        h('label', {}, t('startTime'), startInput),
        h('label', {}, t('endTime'), endInput),
      ),
      h('label', {}, t('recurrence'), weekSelect),
      h('label', {}, t('color'), colorSelect),
    );

    const read = () => ({
      name: nameInput.value.trim(),
      code: codeInput.value.trim(),
      type: typeSelect.value,
      lecturer: lecturerInput.value.trim(),
      room: roomInput.value.trim(),
      dayOfWeek: Number(daySelect.value),
      startTime: startInput.value || '08:00',
      endTime: endInput.value || '09:30',
      weekType: weekSelect.value,
      color: colorSelect.value,
    });
    const edit = forms.track('course', { form, record: existing, read, draft });
    await openModal({
      title: existing ? t('editCourse') : t('newCourse'),
      body: form,
      actions: [
        { label: t('cancel'), value: false },
        {
          label: t('save'),
          value: true,
          variant: 'primary',
          accept: async () => {
            if (!nameInput.value.trim()) return false;
            if (timeToMinutes(endInput.value) <= timeToMinutes(startInput.value)) {
              await ctx.dialog.alert(t('endBeforeStart'));
              return false;
            }
            const item = await edit.save({ semesterId: activeSemesterId });
            if (!item) return false;
            const idx = courses.findIndex((c) => c.id === item.id);
            if (idx === -1) courses.push(item);
            else courses[idx] = item;
            await writeTimetableSnapshot(ctx, semesterCourses());
            render();
            return true;
          },
        },
      ],
    });
    await edit.done();
  }

  await loadData();
  render();
  // Also changes from another window: the next save must not write an old copy back.
  const reload = async () => {
    semesters = await semestersCol.all();
    courses = await coursesCol.all();
    if (!semesters.some((s) => s.id === activeSemesterId)) {
      activeSemesterId = (semesters.find((s) => s.active) ?? semesters[0])?.id ?? activeSemesterId;
    }
    await released(root);
    render();
  };
  semestersCol.onChange(reload);
  coursesCol.onChange(reload);

  ctx.settings.onChange('biweeklyWeekStart', async () => {
    currentWeekType = weekTypeFor(ctx);
    render();
    await writeTimetableSnapshot(ctx, semesterCourses());
  });

  /** @param {import('../../kernel/types').Intent} intent */
  function onIntent({ data }) {
    if (/** @type {{ action?: string } | undefined} */ (data)?.action === 'new') void promptEditCourse();
  }
  // Not again after a reload.
  if (args.intent && args.restoredState === undefined) onIntent(args.intent);
  else void forms.restore();

  return {
    onIntent,
    unmount: forms.close,
    saveState: () => ({ activeSemesterId, currentWeekType }),
  };
}
