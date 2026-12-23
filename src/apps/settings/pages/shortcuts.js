// @ts-check
// Settings → Shortcuts: every command with its shortcut; record a new one, remove or reset it.
// Collisions are shown so the user can fix them.
import { h, icon, replaceKeepFocus } from '../../../ui/dom.js';
import { group } from '../form.js';

/** @type {import('./types.js').Page} */
export const shortcuts = {
  id: 'shortcuts',
  icon: 'keyboard',
  render(pc) {
    const { t, system } = pc;
    const filter = h('input', {
      class: 'nx-input nx-set-filter',
      type: 'search',
      placeholder: t('keys.filter'),
      'aria-label': t('keys.filter'),
    });
    const list = h('div', { class: 'nx-set-shortcuts', dataset: { testid: 'shortcut-list' } });
    const conflictsBox = h('div', { role: 'status' });

    function render() {
      const q = filter.value.trim().toLowerCase();
      const conflicts = system.shortcuts.conflicts();
      const clashing = new Set(conflicts.flatMap((c) => c.ids));
      conflictsBox.replaceChildren(
        ...conflicts.map((c) =>
          h(
            'p',
            { class: 'nx-set-warning' },
            icon('warning', { size: 16 }),
            t('keys.conflict', { combo: system.shortcuts.format(c.shortcut), names: c.ids.map(title).join(', ') }),
          ),
        ),
      );
      /** @type {Map<string, ReturnType<typeof system.shortcuts.list>>} */
      const byCategory = new Map();
      for (const c of system.shortcuts.list()) {
        // Hidden aliases (e.g. Ctrl+W for Close window) are fallbacks, not separate commands.
        if (c.hidden) continue;
        if (q && !`${c.title} ${c.category} ${c.binding ?? ''}`.toLowerCase().includes(q)) continue;
        const cat = c.category || t('keys.general');
        byCategory.set(cat, [...(byCategory.get(cat) ?? []), c]);
      }
      replaceKeepFocus(
        list,
        ...(byCategory.size
          ? [...byCategory].map(([cat, items]) =>
              group(
                cat,
                ...items.map((c) =>
                  h(
                    'div',
                    { class: `nx-set-row${clashing.has(c.id) ? ' is-conflict' : ''}`, dataset: { command: c.id } },
                    h(
                      'div',
                      { class: 'nx-set-text' },
                      h('span', { id: `nx-key-${c.id}`, class: 'nx-set-label', text: c.title }),
                    ),
                    h(
                      'div',
                      { class: 'nx-set-control' },
                      c.binding
                        ? h('kbd', { class: 'nx-kbd nx-set-combo', text: system.shortcuts.format(c.binding) })
                        : h('span', { class: 'nx-set-desc', text: t('keys.none') }),
                      h('button', {
                        type: 'button',
                        class: 'nx-btn',
                        dataset: { key: `change ${c.id}` },
                        'aria-describedby': `nx-key-${c.id}`,
                        text: t('keys.change'),
                        onclick: () => record(c.id, c.title),
                      }),
                      c.binding
                        ? h(
                            'button',
                            {
                              type: 'button',
                              class: 'nx-icon-btn',
                              dataset: { key: `remove ${c.id}` },
                              'aria-label': t('keys.removeLabel', { name: c.title }),
                              'data-tooltip': t('keys.remove'),
                              onclick: async () => {
                                await system.shortcuts.rebind(c.id, null);
                                render();
                              },
                            },
                            icon('x', { size: 16 }),
                          )
                        : null,
                      h(
                        'button',
                        {
                          type: 'button',
                          class: 'nx-icon-btn',
                          dataset: { key: `reset ${c.id}` },
                          'aria-label': t('form.resetLabel', { name: c.title }),
                          'data-tooltip': t('form.reset'),
                          onclick: async () => {
                            await system.shortcuts.reset(c.id);
                            render();
                          },
                        },
                        icon('undo', { size: 16 }),
                      ),
                    ),
                  ),
                ),
              ),
            )
          : [h('p', { class: 'nx-empty', text: t('keys.nothing') })]),
      );
    }

    /** @param {string} id */
    const title = (id) => system.shortcuts.list().find((c) => c.id === id)?.title ?? id;

    /** Waits for the next key combination and binds it. @param {string} id @param {string} name */
    function record(id, name) {
      const prompt = h(
        'div',
        {
          class: 'nx-set-record',
          role: 'dialog',
          'aria-modal': 'true',
          'aria-label': t('keys.recordTitle', { name }),
          tabindex: '-1',
        },
        h('p', { class: 'nx-set-record-title', text: t('keys.recordTitle', { name }) }),
        h('p', { class: 'nx-set-desc', text: t('keys.recordHint') }),
      );
      document.body.append(prompt);
      system.shortcuts.setEnabled(false);
      const done = () => {
        if (!prompt.isConnected) return; // already ended: the window closed while a rebind was running
        system.shortcuts.setEnabled(true);
        removeEventListener('keydown', onKey, true);
        prompt.removeEventListener('blur', done); // removing the focused prompt fires it again
        prompt.remove();
        render();
      };
      /** Ended with a key: back to the button that started it. After a blur the focus belongs elsewhere. */
      const finish = () => {
        if (!prompt.isConnected) return;
        done();
        /** @type {HTMLElement | null} */ (list.querySelector(`[data-key="change ${id}"]`))?.focus();
      };
      /** @param {KeyboardEvent} e */
      const onKey = async (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (e.repeat) return; // the key that started the recording, still held down
        if (e.key === 'Escape') return finish();
        const combo = system.shortcuts.comboFromEvent(e);
        if (!combo) return; // only a modifier so far
        const clashes = await system.shortcuts.rebind(id, combo);
        if (clashes.length)
          pc.toast(
            t('keys.nowShared', { combo: system.shortcuts.format(combo), names: clashes.map(title).join(', ') }),
          );
        finish();
      };
      addEventListener('keydown', onKey, { capture: true, signal: pc.ctx.signal });
      pc.ctx.signal.addEventListener('abort', done, { once: true });
      prompt.focus();
      // Something else has the keyboard now, such as the lock screen: its keys are not ours.
      prompt.addEventListener('blur', done);
    }

    filter.addEventListener('input', render);
    render();
    return [
      h(
        'div',
        { class: 'nx-set-toolbar' },
        filter,
        h('button', {
          type: 'button',
          class: 'nx-btn',
          text: t('keys.resetAll'),
          onclick: async () => {
            if (!(await pc.confirm(t('keys.resetAllConfirm'), { okLabel: t('keys.resetAll') }))) return;
            await system.shortcuts.resetAll();
            render();
          },
        }),
      ),
      conflictsBox,
      list,
    ];
  },
};
