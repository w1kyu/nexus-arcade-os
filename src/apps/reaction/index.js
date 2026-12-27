// @ts-check
import { GameAudio, GameScoreService } from '../../games/engine/index.js';
import { h } from '../../ui/dom.js';
import { getBenchmarkPercentile, LOWER_IS_BETTER } from './benchmarks.js';
import './styles.css';
import {
  runAimTrainer,
  runChoiceReaction,
  runClassicTest,
  runNumberMemory,
  runSequenceMemory,
  runVisualMemory,
} from './tests.js';

/** @type {import('../../kernel/types').AppModule['mount']} */
export async function mount(container, ctx) {
  const t = (/** @type {string} */ k, /** @type {Record<string, unknown>} */ v = {}) => ctx.i18n.t(k, v);

  const audio = new GameAudio({ output: ctx?.sound?.output?.('games') ?? null });
  const scores = new GameScoreService('nexus.reaction', ctx, { lowerIsBetter: LOWER_IS_BETTER });

  const root = h('div', { class: 'nx-reaction-app' });
  const viewWrap = h('div', {
    class: 'nx-reaction-view-wrap',
    style: 'width: 100%; height: 100%; position: relative;',
  });

  const TESTS = [
    { id: 'classic', icon: '⚡' },
    { id: 'aim', icon: '🎯' },
    { id: 'sequence', icon: '🧩' },
    { id: 'number', icon: '🔢' },
    { id: 'visual', icon: '👁️' },
    { id: 'choice', icon: '🔀' },
  ];

  function renderMenu() {
    viewWrap.innerHTML = '';
    const menu = h('div', { class: 'nx-reaction-menu' });
    const title = h('h1', { class: 'nx-reaction-title' }, t('app.title'));
    const subtitle = h('div', { class: 'nx-reaction-subtitle' }, t('app.description'));

    const grid = h('div', { class: 'nx-reaction-tests-grid' });

    for (const test of TESTS) {
      const card = h('button', { type: 'button', class: 'nx-reaction-card' });
      card.innerHTML = `
        <span class="nx-reaction-card-icon">${test.icon}</span>
        <span class="nx-reaction-card-name">${t(`tests.${test.id}.name`)}</span>
        <span class="nx-reaction-card-desc">${t(`tests.${test.id}.desc`)}</span>
      `;
      card.addEventListener('click', () => startTest(test.id));
      grid.append(card);
    }

    menu.append(title, subtitle, grid);
    viewWrap.append(menu);
  }

  /** Cleanup of the running test (its timers and key handler); a no-op when none runs. */
  let stopTest = () => {};

  /**
   * A test ends once: a click while its score is saved must not end it, and save the score, again.
   * @template T
   * @param {(result: T) => Promise<void>} finish
   */
  const once = (finish) => {
    let done = false;
    return (/** @type {T} */ result) => {
      if (done) return;
      done = true;
      stopTest();
      void finish(result);
    };
  };

  /**
   * @param {string} testId
   */
  function startTest(testId) {
    stopTest();
    viewWrap.innerHTML = '';

    if (testId === 'classic') {
      stopTest = runClassicTest(
        viewWrap,
        audio,
        once(async ({ average }) => {
          scores.unlockAchievement('reaction_first_test');
          if (average < 200) scores.unlockAchievement('reaction_sub_200');
          await scores.submitScore(average, 'classic');
          renderResult('classic', `${average} ms`, average);
        }),
        t,
      );
    } else if (testId === 'aim') {
      runAimTrainer(
        viewWrap,
        audio,
        once(async ({ msPerTarget, accuracy }) => {
          scores.unlockAchievement('reaction_first_test');
          if (accuracy >= 95) scores.unlockAchievement('reaction_aim_master');
          await scores.submitScore(msPerTarget, 'aim');
          renderResult('aim', t('results.aim', { ms: msPerTarget, accuracy }), msPerTarget);
        }),
      );
    } else if (testId === 'sequence') {
      runSequenceMemory(
        viewWrap,
        audio,
        once(async (level) => {
          scores.unlockAchievement('reaction_first_test');
          if (level >= 10) scores.unlockAchievement('reaction_sequence_10');
          await scores.submitScore(level, 'sequence');
          renderResult('sequence', t('play.level', { level }), level);
        }),
        t,
        ctx.timers,
      );
    } else if (testId === 'number') {
      runNumberMemory(
        viewWrap,
        audio,
        once(async (digits) => {
          scores.unlockAchievement('reaction_first_test');
          if (digits >= 8) scores.unlockAchievement('reaction_number_8');
          await scores.submitScore(digits, 'number');
          renderResult('number', t('results.digits', { digits }), digits);
        }),
        t,
        ctx.timers,
      );
    } else if (testId === 'visual') {
      runVisualMemory(
        viewWrap,
        audio,
        once(async (level) => {
          scores.unlockAchievement('reaction_first_test');
          await scores.submitScore(level, 'visual');
          renderResult('visual', t('play.level', { level }), level);
        }),
        t,
        ctx.timers,
      );
    } else if (testId === 'choice') {
      const onComplete = once(async ({ average }) => {
        scores.unlockAchievement('reaction_first_test');
        await scores.submitScore(average, 'choice');
        renderResult('choice', `${average} ms`, average);
      });
      stopTest = runChoiceReaction(viewWrap, audio, onComplete, t, ctx.i18n.locale);
    }
  }

  /**
   * @param {'classic' | 'aim' | 'sequence' | 'number' | 'visual' | 'choice'} testId
   * @param {string} scoreDisplay
   * @param {number} numericScore
   */
  function renderResult(testId, scoreDisplay, numericScore) {
    viewWrap.innerHTML = '';
    const { percentile, tier } = getBenchmarkPercentile(testId, numericScore);

    const overlay = h('div', { class: 'nx-game-modal-overlay' });
    const modal = h('div', { class: 'nx-game-modal' });

    modal.innerHTML = `
      <h2 class="nx-game-modal-title">${t('results.completed')}</h2>
      <div class="nx-game-score-box">
        <div class="nx-game-score-label">${t(`tests.${testId}.name`).toUpperCase()}</div>
        <div class="nx-game-score-num">${scoreDisplay}</div>
        <div class="nx-game-badge" style="color: var(--accent); font-size: 15px; font-weight: bold;">
          ${t('results.percentile')}: ${t('results.top', { percentile, top: 100 - percentile })}
        </div>
        <div class="nx-game-xp-badge">${t(`tiers.${tier}`)}</div>
      </div>
      <div class="nx-game-modal-actions">
        <button class="nx-game-btn nx-btn-primary nx-btn-retry">${t('results.playAgain')}</button>
        <button class="nx-game-btn nx-btn-menu">${t('results.menu')}</button>
      </div>
    `;

    modal.querySelector('.nx-btn-retry')?.addEventListener('click', () => {
      overlay.remove();
      startTest(testId);
    });

    modal.querySelector('.nx-btn-menu')?.addEventListener('click', () => {
      overlay.remove();
      renderMenu();
    });

    overlay.append(modal);
    viewWrap.append(overlay);
  }

  root.append(viewWrap);
  renderMenu();
  container.append(root);

  return () => {
    stopTest();
    audio.dispose();
  };
}

export const commands = {
  'reaction.open': (/** @type {any} */ ctx) => ctx.commands.execute('shell.launchApp', { appId: 'nexus.reaction' }),
};

export const terminal = {
  reaction: async (/** @type {import('../../kernel/types').AppContext} */ ctx, /** @type {any} */ io) => {
    io.out(`${ctx.i18n.t('terminal.launching')}\n`);
    if (ctx.commands) {
      await ctx.commands.execute('reaction.open');
    }
    return 0;
  },
};
