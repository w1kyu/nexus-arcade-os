// @ts-check
// Journal desktop widget: today's mood and quick journal entry status.
import { formatLocalDate, onNewDay } from '../../ui/dates.js';
import { button, h, released, replace } from '../../ui/dom.js';
import { entryOfDay, MOOD_META, recordMood } from './model.js';

/** @typedef {import('./model.js').JournalEntry} JournalEntry */

/**
 * @param {HTMLElement} root
 * @param {import('../../kernel/types').WidgetContext} ctx
 */
export async function mount(root, ctx) {
  const entriesCol = /** @type {import('../../kernel/types').Collection<JournalEntry>} */ (
    ctx.storage.collection('entries')
  );

  async function render() {
    const today = formatLocalDate();
    const entries = await entriesCol.all();
    if (await released(root)) return render();
    const todayEntry = entryOfDay(entries, today);

    const moodButtons = [1, 2, 3, 4, 5].map((lvl) => {
      const m = MOOD_META[/** @type {import('./model.js').MoodLevel} */ (lvl)];
      const isSelected = todayEntry?.mood === lvl;
      return button({
        label: m.emoji,
        size: 'small',
        variant: isSelected ? 'primary' : 'secondary',
        onClick: () => void recordMood(entriesCol, /** @type {import('./model.js').MoodLevel} */ (lvl)),
      });
    });

    replace(
      root,
      h(
        'div',
        {
          style: {
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
            height: '100%',
            padding: '8px',
            boxSizing: 'border-box',
          },
        },
        h(
          'div',
          { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' } },
          h('strong', { style: { fontSize: '13px' }, text: ctx.i18n.t('appTitle') }),
          button({
            icon: 'book',
            title: ctx.i18n.t('openApp'),
            size: 'small',
            onClick: () => void ctx.commands.execute('shell.launchApp', { appId: 'nexus.journal' }),
          }),
        ),
        h(
          'div',
          { style: { fontSize: '12px', color: 'var(--nx-text-muted, #7d8590)' } },
          todayEntry ? todayEntry.title || todayEntry.date : ctx.i18n.t('newEntry'),
        ),
        h('div', { style: { display: 'flex', gap: '4px', justifyContent: 'center' } }, ...moodButtons),
        button({
          label: todayEntry ? ctx.i18n.t('editEntry') : ctx.i18n.t('newEntry'),
          variant: 'secondary',
          size: 'small',
          onClick: () => void ctx.commands.execute('shell.launchApp', { appId: 'nexus.journal' }),
        }),
      ),
    );
  }

  entriesCol.onChange(() => void render());
  onNewDay(ctx, () => void render());
  await render();
}
