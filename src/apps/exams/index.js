// @ts-check
// Nexus Exam Planner: countdown cards, topic checklists, readiness scores,
// and automated study plan generation distributed into Tasks.
import { formatLocalDate, showDay } from '../../ui/dates.js';
import { button, h, released, replace } from '../../ui/dom.js';
import { openModal } from '../../ui/overlay.js';
import { createRecordForms, updateRecord } from '../../ui/record-form.js';
import { computeDaysRemaining, computeReadinessScore, generateStudyPlan, mergeTopics, sameTopic } from './model.js';
import './styles.css';

/** @typedef {import('./model.js').ExamItem} ExamItem */
/** @typedef {import('./model.js').ExamTopic} ExamTopic */

const STATUS_KEYS = {
  ready: 'statusReady',
  on_track: 'statusOnTrack',
  needs_work: 'statusNeedsWork',
  critical: 'statusCritical',
};

/**
 * Terminal command handler: `exams [list | countdown | plan <id>]`.
 * @type {Record<string, (ctx: import('../../kernel/types').HeadlessContext, io: import('../../kernel/types').TerminalIo) => Promise<number>>}
 */
export const terminal = {
  async exams(ctx, io) {
    const { t } = ctx.i18n;
    const examsCol = /** @type {import('../../kernel/types').Collection<ExamItem>} */ (ctx.storage.collection('exams'));
    const exams = await examsCol.all();
    const sub = io.args[0] ?? 'countdown';

    if (sub === 'countdown' || sub === 'list') {
      exams.sort((a, b) => a.date.localeCompare(b.date));
      const upcoming = exams.filter((ex) => computeDaysRemaining(ex.date) >= 0).length;
      io.out(`${ctx.i18n.t('cli.title', { count: upcoming })}\n`);
      for (const ex of exams) {
        const days = computeDaysRemaining(ex.date);
        const { score, status } = computeReadinessScore(ex);
        const line = {
          name: ex.moduleName,
          type: t(`type${ex.type[0].toUpperCase()}${ex.type.slice(1)}`),
          when: days === 0 ? t('cli.today') : t(days > 0 ? 'cli.inDays' : 'cli.daysAgo', { count: Math.abs(days) }),
          time: ex.time,
          room: ex.room || t('cli.noRoom'),
          score,
          status: t(STATUS_KEYS[status]),
        };
        io.out(`${t('cli.line', line)}\n`);
      }
      return 0;
    }

    if (sub === 'plan') {
      const idPrefix = io.args[1] || '';
      const target = exams.find(
        (e) => e.id.startsWith(idPrefix) || e.moduleName.toLowerCase().includes(idPrefix.toLowerCase()),
      );
      if (!target) {
        io.err(`${ctx.i18n.t('cli.notFound', { query: idPrefix })}\n`);
        return 1;
      }
      const plan = generateStudyPlan(target);
      io.out(`${ctx.i18n.t('cli.plan', { name: target.moduleName })}\n`);
      for (const day of plan) {
        io.out(`[${showDay(ctx.i18n, day.date)}]: ${day.topics.map((t) => t.title).join(', ')}\n`);
      }
      return 0;
    }

    io.err('Usage: exams [list | countdown | plan <id>]\n');
    return 1;
  },
};

/** @type {import('../../kernel/types').AppModule['commands']} */
export const commands = {
  'exams.new': (ctx) =>
    ctx.commands.execute('shell.launchApp', {
      appId: 'nexus.exams',
      // An intent also reaches a window that is already open.
      args: { intent: { action: 'open', type: 'application/x-nexus-exams', data: { action: 'new' } } },
    }),
};

/**
 * Mounts the Exam Planner window.
 * @param {HTMLElement} container
 * @param {import('../../kernel/types').AppContext} ctx
 * @param {import('../../kernel/types').LaunchArgs} args
 */
export async function mount(container, ctx, args = {}) {
  const t = (/** @type {string} */ k, /** @type {Record<string, unknown>} */ v) => ctx.i18n.t(k, v);
  const examsCol = /** @type {import('../../kernel/types').Collection<ExamItem>} */ (ctx.storage.collection('exams'));

  const forms = createRecordForms(ctx, { exam: { col: examsCol, open: promptEditExam } });

  /** @type {ExamItem[]} */
  let exams = [];

  async function loadData() {
    exams = await examsCol.all();

    // The samples come once: a person who deletes them does not want them back.
    const samplesAdded = await ctx.storage.kv.get('samplesAdded', false);
    if (!samplesAdded) await ctx.storage.kv.set('samplesAdded', true);
    if (!samplesAdded && !exams.length) {
      const de = ctx.i18n.locale === 'de';
      const now = new Date();
      const in14Days = formatLocalDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 14));
      const in28Days = formatLocalDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 28));

      const seeded = [
        {
          id: crypto.randomUUID(),
          moduleName: de ? 'Betriebssysteme' : 'Operating Systems',
          moduleCode: 'CS201',
          date: in14Days,
          time: '09:00',
          room: 'H1',
          type: /** @type {const} */ ('written'),
          topics: [
            {
              id: '1',
              title: de ? 'Prozesse, Threads & Synchronisation' : 'Processes, Threads & Synchronization',
              done: true,
            },
            { id: '2', title: de ? 'CPU-Scheduling-Algorithmen' : 'CPU Scheduling Algorithms', done: true },
            { id: '3', title: de ? 'Virtueller Speicher & Paging' : 'Virtual Memory & Paging', done: false },
            { id: '4', title: de ? 'Dateisysteme & Inodes' : 'File Systems & Inodes', done: false },
            { id: '5', title: de ? 'Deadlocks & Banker-Algorithmus' : "Deadlocks & Banker's Algorithm", done: false },
          ],
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
        {
          id: crypto.randomUUID(),
          moduleName: de ? 'Theoretische Informatik' : 'Theoretical Computer Science',
          moduleCode: 'CS202',
          date: in28Days,
          time: '14:00',
          room: 'C213',
          type: /** @type {const} */ ('written'),
          topics: [
            {
              id: '1',
              title: de ? 'Endliche Automaten & Reguläre Sprachen' : 'Finite Automata & Regular Languages',
              done: true,
            },
            {
              id: '2',
              title: de ? 'Kontextfreie Grammatiken & Kellerautomaten' : 'Context-Free Grammars & Pushdown Automata',
              done: false,
            },
            {
              id: '3',
              title: de ? 'Turing-Maschinen & Berechenbarkeit' : 'Turing Machines & Computability',
              done: false,
            },
            { id: '4', title: de ? 'P vs. NP & Komplexitätsklassen' : 'P vs. NP & Complexity Classes', done: false },
          ],
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
      ];
      for (const e of seeded) await examsCol.put(e);
      exams = seeded;
    }
  }

  const root = h('div', { class: 'nx-ex' });
  container.replaceChildren(root);

  function render() {
    replace(root);

    const toolbar = h(
      'div',
      { class: 'nx-ex-toolbar' },
      h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px' } }, h('strong', { text: t('appTitle') })),
      button({
        label: t('newExam'),
        icon: 'plus',
        variant: 'primary',
        onClick: () => promptEditExam(),
      }),
    );

    const grid = h('div', { class: 'nx-ex-grid' }, exams.length ? null : h('p', { text: t('noExamsYet') }));

    const sorted = [...exams].sort((a, b) => a.date.localeCompare(b.date));

    for (const ex of sorted) {
      const days = computeDaysRemaining(ex.date);
      const daysText =
        days === 0
          ? t('daysRemainingToday')
          : days > 0
            ? t('daysRemaining', { count: days })
            : t('daysRemainingPassed');

      const { score, status } = computeReadinessScore(ex);

      const card = h(
        'div',
        { class: 'nx-ex-card' },
        h(
          'div',
          { class: 'nx-ex-countdown' },
          h('div', { class: 'nx-ex-days' }, daysText),
          h('span', { class: `nx-grades-badge nx-ex-badge-${status}`, text: `${t(STATUS_KEYS[status])} (${score}%)` }),
        ),
        h(
          'div',
          {},
          h('strong', { style: { fontSize: '16px' }, text: ex.moduleName }),
          ex.moduleCode
            ? h('span', { style: { fontSize: '12px', opacity: '0.7', marginLeft: '6px' }, text: ex.moduleCode })
            : null,
        ),
        h(
          'div',
          { style: { fontSize: '12px', opacity: '0.8' } },
          `📅 ${showDay(ctx.i18n, ex.date)} @ ${ex.time} · 📍 ${ex.room || '–'}`,
        ),
      );

      // Topics Checklist
      const topicList = h('div', { class: 'nx-ex-topic-list' });
      for (const topic of ex.topics) {
        const check = h('input', { type: 'checkbox', 'aria-label': topic.title });
        check.checked = topic.done;
        check.addEventListener('change', async () => {
          const stored = await updateRecord(ctx, examsCol, ex.id, ({ topics }) => ({
            topics: topics.map((x) => (sameTopic(topic)(x) ? { ...x, done: check.checked } : x)),
            updatedAt: Date.now(),
          }));
          if (stored) exams = exams.map((e) => (e.id === ex.id ? stored : e));
          render();
        });

        const topicItem = h(
          'div',
          { class: `nx-ex-topic-item${topic.done ? ' is-done' : ''}` },
          check,
          h('span', { text: topic.title }),
        );
        topicList.append(topicItem);
      }
      card.append(topicList);

      // Actions: Generate study plan + Edit
      const actions = h(
        'div',
        { style: { display: 'flex', gap: '8px', marginTop: '10px' } },
        button({
          label: t('generateStudyPlan'),
          icon: 'checklist',
          onClick: async () => {
            const plan = generateStudyPlan(ex);
            if (!plan.length) {
              ctx.notify({ title: ex.moduleName, body: t('studyPlanEmpty') });
              return;
            }
            for (const day of plan) {
              for (const topic of day.topics) {
                await ctx.commands.execute('tasks.create', {
                  // The same task on every press. Topic ids of the sample exams are only unique in their exam.
                  id: `${topic.id}:${ex.id}`,
                  title: `[${ex.moduleName}] ${topic.title}`,
                  dueDate: day.date,
                });
              }
            }
            ctx.notify({ title: ex.moduleName, body: t('studyPlanSuccess') });
          },
        }),
        button({
          icon: 'edit',
          title: ctx.i18n.t('editExam'),
          onClick: () => promptEditExam(ex),
        }),
      );
      card.append(actions);

      grid.append(card);
    }

    root.append(toolbar, grid);
  }

  /**
   * @param {ExamItem} [existing]
   * @param {import('../../ui/record-form.js').FormDraft} [draft]
   */
  async function promptEditExam(existing, draft) {
    const nameInput = h('input', {
      class: 'nx-input',
      type: 'text',
      value: existing?.moduleName || '',
      placeholder: t('namePlaceholder'),
    });
    const codeInput = h('input', {
      class: 'nx-input',
      type: 'text',
      value: existing?.moduleCode || '',
    });
    const dateInput = h('input', {
      class: 'nx-input',
      type: 'date',
      value: existing?.date || formatLocalDate(),
    });
    const timeInput = h('input', { class: 'nx-input', type: 'time', value: existing?.time || '09:00' });
    const roomInput = h('input', {
      class: 'nx-input',
      type: 'text',
      value: existing?.room || '',
      placeholder: t('roomPlaceholder'),
    });

    const topicsInput = h('textarea', {
      class: 'nx-input',
      rows: '5',
      value: existing?.topics ? existing.topics.map((t) => t.title).join('\n') : '',
      placeholder: t('topicsPlaceholder'),
    });

    const form = h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
      h('label', {}, t('moduleName'), nameInput),
      h('label', {}, t('moduleCode'), codeInput),
      h(
        'div',
        { style: { display: 'flex', gap: '8px' } },
        h('label', {}, t('examDate'), dateInput),
        h('label', {}, t('examTime'), timeInput),
      ),
      h('label', {}, t('room'), roomInput),
      h('label', {}, t('topics'), topicsInput),
    );

    const read = () => ({
      moduleName: nameInput.value.trim(),
      moduleCode: codeInput.value.trim(),
      date: dateInput.value,
      time: timeInput.value || '09:00',
      room: roomInput.value.trim(),
      topics: topicsInput.value
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean),
      updatedAt: Date.now(),
    });
    const edit = forms.track('exam', { form, record: existing, read, draft });
    await openModal({
      title: existing ? t('editExam') : t('newExam'),
      body: form,
      actions: [
        ...(existing
          ? [
              {
                label: t('delete'),
                value: false,
                variant: /** @type {const} */ ('danger'),
                accept: async () => {
                  const confirmed = await ctx.dialog.confirm(t('confirmDelete'));
                  if (confirmed) {
                    await examsCol.delete(existing.id);
                    exams = exams.filter((e) => e.id !== existing.id);
                    render();
                    return true;
                  }
                  return false;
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
            if (!nameInput.value.trim() || !dateInput.value) return false;
            const item = await edit.save({ type: 'written', createdAt: Date.now() }, (changes, current) =>
              changes.topics
                ? { ...changes, topics: mergeTopics(changes.topics, existing?.topics, current.topics) }
                : changes,
            );
            if (!item) return false;
            const idx = exams.findIndex((e) => e.id === item.id);
            if (idx === -1) exams.push(item);
            else exams[idx] = item;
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
  examsCol.onChange(async () => {
    exams = await examsCol.all();
    await released(root);
    render();
  });

  /** @param {import('../../kernel/types').Intent} intent */
  function onIntent({ data }) {
    if (/** @type {{ action?: string } | undefined} */ (data)?.action === 'new') void promptEditExam();
  }
  // Not again after a reload.
  if (args.intent && args.restoredState === undefined) onIntent(args.intent);
  else void forms.restore();

  return { onIntent, saveState: () => ({}), unmount: forms.close };
}
