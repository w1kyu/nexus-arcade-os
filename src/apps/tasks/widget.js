// @ts-check
// Desktop widget for Nexus Tasks: "Today's tasks" with live completion checkboxes.
import { formatLocalDate, onNewDay } from '../../ui/dates.js';
import { h, icon, released, replace } from '../../ui/dom.js';
import { completeTask } from './model.js';
import { putTask } from './store.js';

/**
 * @param {HTMLElement} container
 * @param {import('../../kernel/types').WidgetContext} ctx
 */
export function mount(container, ctx) {
  container.classList.add('nx-tasks-widget');
  const tasksCol = /** @type {import('../../kernel/types').Collection<import('./model.js').TaskItem>} */ (
    ctx.storage.collection('tasks')
  );
  const t = (/** @type {string} */ k, /** @type {Record<string, unknown>} */ v) => ctx.i18n.t(k, v);

  async function render() {
    const today = formatLocalDate(new Date());
    const all = await tasksCol.all();
    if (await released(container)) return render();
    const due = all
      .filter((item) => !item.completed && (!item.dueDate || item.dueDate <= today))
      .sort((a, b) => a.priority - b.priority || (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999'));
    const list = due.slice(0, 6);

    replace(
      container,
      h(
        'header',
        { class: 'nx-tasks-whead' },
        icon('checklist', { size: 16 }),
        h('strong', { text: t('today') }),
        h('span', { class: 'nx-tasks-wcount', text: String(due.length) }),
      ),
      list.length
        ? h(
            'ul',
            { class: 'nx-tasks-wlist' },
            ...list.map((item) =>
              h(
                'li',
                { class: 'nx-tasks-witem' },
                h('input', {
                  type: 'checkbox',
                  'aria-label': item.title,
                  checked: item.completed,
                  onchange: async () => {
                    const before = structuredClone(item);
                    const next = completeTask(item);
                    if ((await putTask(ctx, item, before)) && next) await putTask(ctx, next);
                  },
                }),
                h('span', { text: item.title }),
              ),
            ),
          )
        : h('p', { class: 'nx-tasks-wempty', text: t('widgetEmpty') }),
    );
  }

  tasksCol.onChange(() => void render());
  ctx.events.on('tasks:changed', () => void render());
  onNewDay(ctx, () => void render());
  void render();
}
