// @vitest-environment jsdom
// Solitaire played by clicks on fixed deals.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GameScoreService } from '../../src/games/engine/index.js';
import { bootAllApps, stubBrowserGaps } from '../helpers/all-apps.js';

const deal = vi.hoisted(() => ({ change: (/** @type {any} */ _game) => {} }));
vi.mock('../../src/apps/solitaire/games.js', async (original) => {
  const games = /** @type {any} */ (await original());
  const fixed =
    (create) =>
    (...args) => {
      const game = create(...args);
      deal.change(game);
      return game;
    };
  return {
    ...games,
    createKlondike: fixed(games.createKlondike),
    createFreeCell: fixed(games.createFreeCell),
    createSpider: fixed(games.createSpider),
  };
});

let system;
afterEach(async () => {
  await system.stop();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Opens a mode with the given columns; everything else in the deal stays as it is. */
async function play(mode, change) {
  deal.change = change;
  stubBrowserGaps();
  ({ system } = await bootAllApps());
  await system.lifecycle.launch('nexus.solitaire');
  const select = at('sol-mode-select');
  select.value = mode;
  select.dispatchEvent(new Event('change', { bubbles: true }));
}

const card = (suit, rank) => ({ id: `${suit}-${rank}`, suit, rank, faceUp: true });
const at = (id) => /** @type {any} */ (document.querySelector(`[data-testid="${id}"]`));
const cards = (id) => [...at(id).querySelectorAll('.nx-card')].map((el) => el.dataset.cardId);
const clickTop = (id) => [...at(id).querySelectorAll('.nx-card')].at(-1).click();

describe('Solitaire by clicks', () => {
  it('Klondike: a card goes onto a foundation that already has cards', async () => {
    await play('klondike1', (game) => {
      if (game.type !== 'klondike') return;
      game.foundations[0] = [card('spades', 1)];
      game.waste = [card('spades', 2)];
    });
    clickTop('sol-waste');
    clickTop('sol-found-0');
    expect(cards('sol-found-0')).toEqual(['spades-2']);
    expect(cards('sol-waste')).toEqual([]);
  });

  it('Klondike: Auto-Complete stops at a new deal', async () => {
    await play('klondike1', (game) => {
      if (game.type !== 'klondike') return;
      game.stock = [];
      game.foundations[0] = [];
      game.tableau = game.tableau.map((_, i) => (i ? [] : [3, 2, 1].map((rank) => card('spades', rank))));
    });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    at('sol-auto').click();
    at('sol-restart').click();
    vi.advanceTimersByTime(500);
    vi.useRealTimers();
    expect(cards('sol-tab-0')).toEqual(['spades-3', 'spades-2', 'spades-1']);
  });

  it('FreeCell: Undo brings back a card moved to a free cell', async () => {
    await play('freecell', () => {});
    const before = cards('sol-tab-0');
    clickTop('sol-tab-0');
    at('sol-fc-0').click();
    expect(cards('sol-fc-0')).toEqual([before.at(-1)]);
    at('sol-undo').click();
    expect(cards('sol-tab-0')).toEqual(before);
    expect(cards('sol-fc-0')).toEqual([]);
  });

  it('FreeCell: only a run of alternating colors moves as one', async () => {
    await play('freecell', (game) => {
      if (game.type !== 'freecell') return;
      game.tableau[0] = [card('hearts', 5), card('clubs', 9)];
      game.tableau[1] = [card('spades', 6)];
      game.tableau[2] = [card('diamonds', 5), card('clubs', 4)];
    });
    const first = (id) => at(id).querySelector('.nx-card').click();
    first('sol-tab-0');
    at('sol-tab-1').click();
    expect(cards('sol-tab-1')).toEqual(['spades-6']);
    first('sol-tab-2');
    at('sol-tab-1').click();
    expect(cards('sol-tab-1')).toEqual(['spades-6', 'diamonds-5', 'clubs-4']);
  });

  it('Spider: a run that a deal completes counts', async () => {
    await play('spider1', (game) => {
      if (game.type !== 'spider') return;
      game.tableau[0] = Array.from({ length: 12 }, (_, i) => card('spades', 13 - i));
      game.stock.at(-1)[0] = card('spades', 1);
    });
    at('sol-stock').click();
    expect(cards('sol-tab-0')).toEqual([]);
    expect(at('sol-table').textContent).toContain('1/8');
  });
});

describe('Solitaire to the win', () => {
  const run = (suit, ranks) => Array.from({ length: ranks }, (_, i) => card(suit, i + 1));
  const ONE_LEFT = {
    foundations: [run('spades', 12), run('hearts', 13), run('diamonds', 13), run('clubs', 13)],
    stock: [],
    waste: [],
  };
  const last = [card('spades', 13)];
  it.each([
    ['klondike1', { ...ONE_LEFT, waste: last }, 'sol-waste', 'sol-found-0', 7],
    ['klondike3', { ...ONE_LEFT, waste: last }, 'sol-waste', 'sol-found-0', 7],
    ['freecell', ONE_LEFT, 'sol-tab-0', 'sol-found-0', 8, last],
    ['spider1', { completedSuits: 7 }, 'sol-tab-0', 'sol-tab-1', 10, [card('spades', 1)], run('spades', 13).slice(1)],
    ['spider2', { completedSuits: 7 }, 'sol-tab-0', 'sol-tab-1', 10, [card('spades', 1)], run('spades', 13).slice(1)],
    ['spider4', { completedSuits: 7 }, 'sol-tab-0', 'sol-tab-1', 10, [card('spades', 1)], run('spades', 13).slice(1)],
  ])(
    '%s: a win counts once, and so does the next one',
    async (mode, piles, from, to, columns, first = [], second = []) => {
      const submit = vi.spyOn(GameScoreService.prototype, 'submitScore');
      await play(mode, (game) => {
        if (!mode.startsWith(game.type)) return;
        const tableau = Array.from({ length: columns }, (_, i) => [first, second.toReversed()][i] ?? []);
        Object.assign(game, structuredClone({ ...piles, tableau }));
      });
      const win = async () => {
        clickTop(from);
        clickTop(to);
        at('sol-undo').click();
        at('sol-table').querySelector('.nx-card')?.click();
        await vi.waitFor(() => expect(at('game-over')).not.toBeNull());
        expect(document.querySelectorAll('.nx-game-modal-overlay')).toHaveLength(1);
      };
      await win();
      expect(submit).toHaveBeenCalledOnce();
      expect(at('sol-undo').closest('[inert]')).not.toBeNull();
      at('game-again').click();
      await win();
      expect(submit).toHaveBeenCalledTimes(2);
    },
  );
});

it.each([
  ['nexus.solitaire', 'sol-time'],
  ['nexus.nonogram', 'ng-time'],
])('%s: the clock stands still while the pause menu is open', async (appId, clock) => {
  deal.change = () => {};
  stubBrowserGaps();
  ({ system } = await bootAllApps());
  await system.lifecycle.launch(appId);
  await vi.waitFor(() => expect(at(clock).textContent).toContain('0:01'), 3000);
  at(clock).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  await new Promise((resolve) => setTimeout(resolve, 1200));
  expect(at(clock).textContent).toContain('0:01');
});
