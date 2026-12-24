// @ts-check
// Nexus Habits: habit tracking, streak counters, 52-week heatmaps, rest days,
// and quick check-ins from widget, command palette, and terminal.
import { formatLocalDate, onNewDay } from '../../ui/dates.js';
import { button, h, icon, released, replace } from '../../ui/dom.js';
import { openModal } from '../../ui/overlay.js';
import { createRecordForms } from '../../ui/record-form.js';
import { computeHabitStreaks, generateHabitHeatmap } from './model.js';
import './styles.css';

/** @typedef {import('./model.js').HabitItem} HabitItem */
/** @typedef {import('./model.js').HabitLog} HabitLog */

/**
 * Terminal command: `habit [list | done <name>]`.
 * @type {Record<string, (ctx: import('../../kernel/types').HeadlessContext, io: import('../../kernel/types').TerminalIo) => Promise<number>>}
 */
export const terminal = {
  async habit(ctx, io) {
    const habitsCol = /** @type {import('../../kernel/types').Collection<HabitItem>} */ (
      ctx.storage.collection('habits')
    );
    const logsCol = /** @type {import('../../kernel/types').Collection<HabitLog>} */ (ctx.storage.collection('logs'));

    const habits = await habitsCol.all();
    const logs = await logsCol.all();
    const today = formatLocalDate();

    const sub = io.args[0] ?? 'list';

    if (sub === 'list') {
      io.out(`${ctx.i18n.t('cli.title', { count: habits.length })}\n`);
      for (const h of habits) {
        const { currentStreak, completionRate } = computeHabitStreaks(h, logs);
        const todayLog = logs.find((l) => l.habitId === h.id && l.date === today);
        const status = todayLog?.completed
          ? ctx.i18n.t('cli.done')
          : todayLog?.isRestDay
            ? ctx.i18n.t('cli.rest')
            : ctx.i18n.t('cli.todo');
        io.out(`${ctx.i18n.t('cli.line', { status, name: h.name, streak: currentStreak, rate: completionRate })}\n`);
      }
      return 0;
    }

    if (sub === 'done') {
      const query = io.args.slice(1).join(' ').trim();
      if (!query) {
        io.err('Usage: habit done <name>\n');
        return 1;
      }
      const wanted = query.toLowerCase();
      const target =
        habits.find((h) => h.name.toLowerCase() === wanted) ??
        habits.find((h) => h.name.toLowerCase().includes(wanted));
      if (!target) {
        io.err(`${ctx.i18n.t('cli.notFound', { query })}\n`);
        return 1;
      }
      const logId = `${target.id}:${today}`;
      await logsCol.put({
        id: logId,
        habitId: target.id,
        date: today,
        value: target.targetValue || 1,
        completed: true,
        isRestDay: false,
      });
      const { currentStreak } = computeHabitStreaks(target, await logsCol.all());
      io.out(`${ctx.i18n.t('cli.checked', { name: target.name, count: currentStreak })}\n`);
      return 0;
    }

    io.err(`Unknown subcommand "${sub}". Try: habit [list | done <name>]\n`);
    return 1;
  },
};

/** @type {import('../../kernel/types').AppModule['commands']} */
export const commands = {
  'habits.new': (ctx) =>
    ctx.commands.execute('shell.launchApp', {
      appId: 'nexus.habits',
      // An intent also reaches a window that is already open.
      args: { intent: { action: 'open', type: 'application/x-nexus-habits', data: { action: 'new' } } },
    }),
  'habits.check': (ctx) => ctx.commands.execute('shell.launchApp', { appId: 'nexus.habits' }),
};

/**
 * @param {HTMLElement} root
 * @param {import('../../kernel/types').AppContext} ctx
 * @param {import('../../kernel/types').LaunchArgs} args
 */
export async function mount(root, ctx, args = {}) {
  const habitsCol = /** @type {import('../../kernel/types').Collection<HabitItem>} */ (
    ctx.storage.collection('habits')
  );
  const logsCol = /** @type {import('../../kernel/types').Collection<HabitLog>} */ (ctx.storage.collection('logs'));

  const forms = createRecordForms(ctx, { habit: { col: habitsCol, open: showHabitModal } });

  const container = h('div', { class: 'nx-habits' });
  replace(root, container);

  /** Replaces the reminder job of a habit. @param {HabitItem} habit @returns {Promise<HabitItem>} */
  async function withReminder(habit) {
    if (habit.schedulerJobId) await ctx.scheduler.cancel(habit.schedulerJobId);
    if (!habit.reminderTime) return { ...habit, schedulerJobId: null };
    const schedulerJobId = await ctx.scheduler.schedule({
      title: habit.name,
      body: ctx.i18n.t('reminderBody'),
      at: new Date(`${formatLocalDate()}T${habit.reminderTime}:00`).getTime(),
      rule:
        habit.freq === 'weekdays'
          ? { freq: 'weekly', byWeekday: habit.weekdays ?? [1, 2, 3, 4, 5] }
          : { freq: 'daily' },
    });
    return { ...habit, schedulerJobId };
  }

  async function render() {
    const habits = await habitsCol.all();
    const logs = await logsCol.all();
    if (await released(container)) return render();
    const today = formatLocalDate();

    // Toolbar
    const toolbar = h(
      'header',
      { class: 'nx-habits-toolbar' },
      h(
        'div',
        { class: 'nx-habits-toolbar-title' },
        icon('flame', { size: 18 }),
        h('span', { text: ctx.i18n.t('habits') }),
      ),
      h(
        'div',
        { class: 'nx-habits-toolbar-actions' },
        button({
          label: ctx.i18n.t('newHabit'),
          icon: 'plus',
          variant: 'primary',
          onClick: () => showHabitModal(),
        }),
      ),
    );

    // Content area
    const content = h('div', { class: 'nx-habits-content' });

    if (habits.length === 0) {
      content.appendChild(
        h(
          'div',
          { class: 'nx-habits-empty' },
          icon('flame', { size: 48 }),
          h('p', { text: ctx.i18n.t('noHabitsYet') }),
          button({
            label: ctx.i18n.t('newHabit'),
            variant: 'primary',
            onClick: () => showHabitModal(),
          }),
        ),
      );
    } else {
      const grid = h('div', { class: 'nx-habits-grid' });

      for (const habit of habits) {
        const todayLog = logs.find((l) => l.habitId === habit.id && l.date === today);
        const isDone = Boolean(todayLog?.completed);
        const isRest = Boolean(todayLog?.isRestDay);
        const { currentStreak, bestStreak, completionRate } = computeHabitStreaks(habit, logs);
        const heatmapData = generateHabitHeatmap(habit.id, logs);

        // Heatmap DOM
        const heatmapCells = heatmapData.map((d) =>
          h('div', {
            class: 'nx-heatmap-cell',
            dataset: { level: String(d.level) },
            title: `${d.date}: ${d.count > 0 ? d.count : d.level === 1 ? ctx.i18n.t('restDay') : ctx.i18n.t('noActivity')}`,
          }),
        );

        const card = h(
          'div',
          { class: 'nx-habit-card' },
          h(
            'div',
            { class: 'nx-habit-header' },
            h(
              'div',
              { class: 'nx-habit-title-row' },
              h('div', { class: 'nx-habit-icon-badge' }, icon(habit.icon || 'flame', { size: 18 })),
              h(
                'div',
                { class: 'nx-habit-info' },
                h('div', { class: 'nx-habit-name', text: habit.name }),
                h(
                  'div',
                  { class: 'nx-habit-sub' },
                  habit.freq === 'daily'
                    ? ctx.i18n.t('freqDaily')
                    : habit.freq === 'weekdays'
                      ? ctx.i18n.t('freqWeekdays')
                      : `${habit.targetPerWeek || 3}x ${ctx.i18n.t('freqNPerWeek')}`,
                ),
              ),
            ),
            h(
              'div',
              { class: 'nx-habit-stats' },
              h(
                'div',
                { class: 'nx-habit-stat' },
                h('span', { class: 'nx-habit-stat-val', text: `${currentStreak}d` }),
                h('span', { text: ctx.i18n.t('streak') }),
              ),
              h(
                'div',
                { class: 'nx-habit-stat' },
                h('span', { class: 'nx-habit-stat-val', text: `${bestStreak}d` }),
                h('span', { text: ctx.i18n.t('bestStreak') }),
              ),
              h(
                'div',
                { class: 'nx-habit-stat' },
                h('span', { class: 'nx-habit-stat-val', text: `${completionRate}%` }),
                h('span', { text: ctx.i18n.t('completionRate') }),
              ),
            ),
            h(
              'div',
              { class: 'nx-habit-actions' },
              button({
                label: isDone ? ctx.i18n.t('done') : ctx.i18n.t('checkIn'),
                icon: isDone ? 'check' : 'plus',
                variant: isDone ? 'primary' : 'secondary',
                onClick: async () => {
                  const logId = `${habit.id}:${today}`;
                  if (isDone) {
                    if (todayLog) await logsCol.delete(logId);
                  } else {
                    await logsCol.put({
                      id: logId,
                      habitId: habit.id,
                      date: today,
                      value: habit.targetValue || 1,
                      completed: true,
                      isRestDay: false,
                    });
                  }
                },
              }),
              button({
                label: isRest ? '💤' : ctx.i18n.t('restDay'),
                variant: isRest ? 'primary' : 'secondary',
                onClick: async () => {
                  const logId = `${habit.id}:${today}`;
                  if (isRest) {
                    if (todayLog) await logsCol.delete(logId);
                  } else {
                    await logsCol.put({
                      id: logId,
                      habitId: habit.id,
                      date: today,
                      value: 0,
                      completed: false,
                      isRestDay: true,
                    });
                  }
                },
              }),
              button({
                icon: 'edit',
                title: ctx.i18n.t('editHabit'),
                onClick: () => showHabitModal(habit),
              }),
              button({
                icon: 'trash',
                title: ctx.i18n.t('deleteHabit'),
                onClick: async () => {
                  if (await ctx.dialog.confirm(ctx.i18n.t('confirmDelete'))) {
                    if (habit.schedulerJobId) await ctx.scheduler.cancel(habit.schedulerJobId);
                    await habitsCol.delete(habit.id);
                    const habitLogs = logs.filter((l) => l.habitId === habit.id);
                    for (const l of habitLogs) {
                      await logsCol.delete(l.id);
                    }
                  }
                },
              }),
            ),
          ),
          h(
            'div',
            { class: 'nx-habit-heatmap-wrap' },
            h('span', { class: 'nx-habit-heatmap-title', text: ctx.i18n.t('activityHeatmap') }),
            h('div', { class: 'nx-habit-heatmap' }, ...heatmapCells),
          ),
        );

        grid.appendChild(card);
      }
      content.appendChild(grid);
    }

    replace(container, toolbar, content);
  }

  /**
   * Modal for creating or editing a habit.
   * @param {HabitItem} [existing]
   * @param {import('../../ui/record-form.js').FormDraft} [draft]
   */
  function showHabitModal(existing, draft) {
    const isEdit = Boolean(existing);
    let nameVal = existing?.name ?? '';
    let descVal = existing?.description ?? '';
    let freqVal = existing?.freq ?? 'daily';
    let perWeekVal = existing?.targetPerWeek ?? 3;
    let targetTypeVal = existing?.targetType ?? 'boolean';
    let targetNumVal = existing?.targetValue ?? 1;
    let unitVal = existing?.unit ?? '';
    let reminderVal = existing?.reminderTime ?? '';

    const nameInput = h('input', {
      type: 'text',
      class: 'nx-input',
      value: nameVal,
      placeholder: ctx.i18n.t('namePlaceholder'),
      style: { width: '100%' },
    });
    nameInput.addEventListener('input', (e) => {
      nameVal = /** @type {HTMLInputElement} */ (e.target).value;
    });

    const descInput = h('input', {
      type: 'text',
      class: 'nx-input',
      value: descVal,
      placeholder: ctx.i18n.t('description'),
      style: { width: '100%' },
    });
    descInput.addEventListener('input', (e) => {
      descVal = /** @type {HTMLInputElement} */ (e.target).value;
    });

    const freqSelect = h(
      'select',
      { class: 'nx-select', style: { width: '100%' } },
      h('option', { value: 'daily', selected: freqVal === 'daily', text: ctx.i18n.t('freqDaily') }),
      h('option', { value: 'weekdays', selected: freqVal === 'weekdays', text: ctx.i18n.t('freqWeekdays') }),
      h('option', { value: 'n_per_week', selected: freqVal === 'n_per_week', text: ctx.i18n.t('freqNPerWeek') }),
    );
    freqSelect.addEventListener('change', (e) => {
      freqVal = /** @type {import('./model.js').HabitFrequency} */ (/** @type {HTMLSelectElement} */ (e.target).value);
      perWeekField.style.display = freqVal === 'n_per_week' ? 'flex' : 'none';
    });

    const perWeekInput = h('input', {
      type: 'number',
      class: 'nx-input',
      value: String(perWeekVal),
      min: '1',
      max: '7',
      style: { width: '100%' },
    });
    perWeekInput.addEventListener('input', () => {
      perWeekVal = Math.min(7, Math.max(1, Math.round(Number(perWeekInput.value)) || 1));
    });
    const perWeekField = h(
      'label',
      {
        style: {
          display: freqVal === 'n_per_week' ? 'flex' : 'none',
          flexDirection: 'column',
          gap: '4px',
          fontSize: '12px',
        },
      },
      ctx.i18n.t('targetPerWeek'),
      perWeekInput,
    );

    const typeSelect = h(
      'select',
      { class: 'nx-select', style: { width: '100%' } },
      h('option', { value: 'boolean', selected: targetTypeVal === 'boolean', text: ctx.i18n.t('targetTypeBoolean') }),
      h('option', { value: 'count', selected: targetTypeVal === 'count', text: ctx.i18n.t('targetTypeCount') }),
      h('option', {
        value: 'duration',
        selected: targetTypeVal === 'duration',
        text: ctx.i18n.t('targetTypeDuration'),
      }),
    );
    typeSelect.addEventListener('change', (e) => {
      targetTypeVal = /** @type {import('./model.js').HabitTargetType} */ (
        /** @type {HTMLSelectElement} */ (e.target).value
      );
    });

    const targetInput = h('input', {
      type: 'number',
      class: 'nx-input',
      value: String(targetNumVal),
      min: '1',
      style: { width: '100%' },
    });
    targetInput.addEventListener('input', (e) => {
      targetNumVal = Number(/** @type {HTMLInputElement} */ (e.target).value) || 1;
    });

    const unitInput = h('input', {
      type: 'text',
      class: 'nx-input',
      value: unitVal,
      placeholder: ctx.i18n.t('unitPlaceholder'),
      style: { width: '100%' },
    });
    unitInput.addEventListener('input', (e) => {
      unitVal = /** @type {HTMLInputElement} */ (e.target).value;
    });

    const reminderInput = h('input', {
      type: 'time',
      class: 'nx-input',
      value: reminderVal,
      style: { width: '100%' },
    });
    reminderInput.addEventListener('input', (e) => {
      reminderVal = /** @type {HTMLInputElement} */ (e.target).value;
    });

    const form = h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '12px', minWidth: '320px' } },
      h(
        'label',
        { style: { display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px' } },
        ctx.i18n.t('name'),
        nameInput,
      ),
      h(
        'label',
        { style: { display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px' } },
        ctx.i18n.t('description'),
        descInput,
      ),
      h(
        'label',
        { style: { display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px' } },
        ctx.i18n.t('frequency'),
        freqSelect,
      ),
      perWeekField,
      h(
        'label',
        { style: { display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px' } },
        ctx.i18n.t('targetType'),
        typeSelect,
      ),
      h(
        'label',
        { style: { display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px' } },
        ctx.i18n.t('targetValue'),
        targetInput,
      ),
      h(
        'label',
        { style: { display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px' } },
        ctx.i18n.t('unit'),
        unitInput,
      ),
      h(
        'label',
        { style: { display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px' } },
        ctx.i18n.t('reminderTime'),
        reminderInput,
      ),
    );

    const read = () => ({
      name: nameVal.trim(),
      description: descVal.trim() || undefined,
      freq: freqVal,
      targetPerWeek: freqVal === 'n_per_week' ? perWeekVal : existing?.targetPerWeek,
      targetType: targetTypeVal,
      targetValue: targetNumVal,
      unit: unitVal.trim() || undefined,
      reminderTime: reminderVal || undefined,
      updatedAt: Date.now(),
    });
    const edit = forms.track('habit', { form, record: existing, read, draft });
    void openModal({
      title: isEdit ? ctx.i18n.t('editHabit') : ctx.i18n.t('newHabit'),
      body: form,
      actions: [
        { label: ctx.i18n.t('cancel'), value: false },
        {
          label: ctx.i18n.t('save'),
          value: true,
          variant: 'primary',
          accept: async () => {
            if (!nameVal.trim()) return false;
            const saved = await edit.save({ color: 'flame', icon: 'flame', createdAt: Date.now() });
            if (!saved) return false; // no reminder for a habit that is gone
            const { schedulerJobId } = await withReminder(saved);
            await habitsCol.update(saved.id, { schedulerJobId });
            return true;
          },
        },
      ],
    }).then(edit.done);
  }

  habitsCol.onChange(() => void render());
  logsCol.onChange(() => void render());
  onNewDay(ctx, () => void render());
  // Earlier versions stored the time of a reminder but never set it.
  for (const habit of await habitsCol.all()) {
    if (!habit.reminderTime || habit.schedulerJobId) continue;
    const { schedulerJobId } = await withReminder(habit);
    // Not saved, for example deleted in another window meanwhile: no reminder.
    await habitsCol.update(habit.id, { schedulerJobId }).catch(() => ctx.scheduler.cancel(String(schedulerJobId)));
  }
  await render();

  /** @param {import('../../kernel/types').Intent} intent */
  function onIntent({ data }) {
    if (/** @type {{ action?: string } | undefined} */ (data)?.action === 'new') showHabitModal();
  }
  // Not again after a reload.
  if (args.intent && args.restoredState === undefined) onIntent(args.intent);
  else void forms.restore();

  return { onIntent, saveState: () => ({}), unmount: forms.close };
}
