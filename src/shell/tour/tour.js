// @ts-check
// Interactive, skippable 5-step first-run tour (non-modal corner coachmark).
// Steps: open app -> snap windows -> command palette -> workspaces -> backup.
import { isApplePlatform } from '../../services/commands/keys.js';
import { focusedElement, h, icon, replaceKeepFocus } from '../../ui/dom.js';
import { registerCommand } from '../util.js';
import './tour.css';

const STEPS = [
  { key: 'app', cmd: 'shell.launcher', icon: 'apps' },
  { key: 'snap', cmd: 'wm.snap.left', icon: 'window' },
  { key: 'palette', cmd: 'shell.palette', icon: 'search' },
  { key: 'workspaces', cmd: 'shell.overview', icon: 'layers' },
  { key: 'backup', cmd: 'settings.open', args: { page: 'backup' }, icon: 'archive' },
];

/** @param {import('../shell.js').ShellContext} shell */
export function createTour(shell) {
  const sys = shell.system();
  const { t } = shell;
  const mod = () => (isApplePlatform() ? 'Cmd' : t('tour.ctrl')); // the language may change after the start
  /** @type {HTMLElement | null} */
  let card = null;
  let step = 0;
  /** @type {HTMLElement | null} */
  let previousFocus = null;

  async function finish(completed = true) {
    if (card) {
      const focused = card.contains(document.activeElement);
      card.remove();
      card = null;
      if (focused) previousFocus?.focus({ preventScroll: true });
    }
    if (completed) {
      await sys.settings.set('system', 'tourCompleted', true).catch(() => {});
    }
  }

  function render() {
    if (!card) return;
    const def = STEPS[step];
    const isFirst = step === 0;
    const isLast = step === STEPS.length - 1;

    const tryBtn = h(
      'button',
      {
        type: 'button',
        class: 'nx-btn',
        dataset: { testid: 'tour-try' },
        onclick: () => void sys.commands.execute(def.cmd, def.args).catch(() => {}),
      },
      icon(def.icon, { size: 15 }),
      t(`tour.steps.${def.key}.action`),
    );

    const nextBtn = h('button', {
      type: 'button',
      class: 'nx-btn is-primary',
      dataset: { testid: isLast ? 'tour-finish' : 'tour-next', key: 'next' },
      'aria-describedby': 'nx-tour-title nx-tour-body',
      text: isLast ? t('tour.finish') : t('tour.next'),
      onclick: () => {
        if (isLast) void finish(true);
        else {
          step++;
          render();
        }
      },
    });

    replaceKeepFocus(
      card,
      h(
        'div',
        { class: 'nx-tour-head' },
        icon('sparkles', { size: 15 }),
        h('span', { text: t('tour.badge', { step: step + 1, total: STEPS.length }) }),
        h(
          'div',
          { class: 'nx-tour-dots', 'aria-hidden': 'true' },
          ...STEPS.map((_, idx) => h('span', { class: `nx-tour-dot${idx === step ? ' is-active' : ''}` })),
        ),
      ),
      h('h3', { id: 'nx-tour-title', class: 'nx-tour-title', text: t(`tour.steps.${def.key}.title`) }),
      h('p', { id: 'nx-tour-body', class: 'nx-tour-body', text: t(`tour.steps.${def.key}.body`, { mod: mod() }) }),
      h(
        'div',
        { class: 'nx-tour-actions' },
        tryBtn,
        h('span', { class: 'nx-tour-spacer' }),
        !isFirst
          ? h('button', {
              type: 'button',
              class: 'nx-btn is-ghost',
              dataset: { key: 'back' },
              text: t('tour.back'),
              onclick: () => {
                step--;
                render();
                // The first step has no Back button; the one in its place would end the tour.
                if (step === 0) /** @type {HTMLElement | null} */ (card?.querySelector('[data-key=next]'))?.focus();
              },
            })
          : null,
        h('button', {
          type: 'button',
          class: 'nx-btn is-ghost',
          dataset: { testid: 'tour-skip' },
          text: t('tour.skip'),
          onclick: () => void finish(true),
        }),
        nextBtn,
      ),
    );
  }

  function start(startStep = 0) {
    step = Math.max(0, Math.min(STEPS.length - 1, startStep));
    if (!card) {
      card = h('aside', {
        class: 'nx-tour',
        role: 'region',
        'aria-label': t('tour.title'),
        dataset: { testid: 'interactive-tour' },
      });
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          void finish(true);
        }
      });
      shell.layers.chrome.append(card);
      previousFocus = focusedElement();
    }
    render();
    /** @type {HTMLElement | null} */ (card.querySelector('[data-key=next]'))?.focus();
  }

  registerCommand(sys, {
    id: 'shell.tour',
    title: 'tour.command',
    icon: 'sparkles',
    category: 'shell',
    run: () => start(0),
  });

  return { start, finish };
}
