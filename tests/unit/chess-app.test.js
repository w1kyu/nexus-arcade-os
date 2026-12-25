// @vitest-environment jsdom
// Chess played by clicks, with a worker that answers when the test says so.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bootAllApps, stubBrowserGaps } from '../helpers/all-apps.js';
import { Position, squareFromName, to64 } from '../../src/apps/chess/engine.js';

let system;
let worker;
beforeEach(async () => {
  stubBrowserGaps();
  vi.stubGlobal(
    'Worker',
    class {
      constructor() {
        worker = this;
        this.asked = [];
      }
      postMessage(message) {
        this.asked.push(message);
      }
      terminate() {}
      /** Answers a request with a move in SAN */
      answer({ id, fen }, san) {
        this.onmessage({ data: { id, ok: true, result: { move: new Position(fen).parseMove(san) } } });
      }
    },
  );
  ({ system } = await bootAllApps());
  await system.lifecycle.launch('nexus.chess');
});
afterEach(async () => {
  await system.stop();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const button = (text) => [...document.querySelectorAll('button')].filter((b) => b.textContent === text).at(-1);
const square = (name) => /** @type {any} */ (document.querySelector(`[data-index="${to64(squareFromName(name))}"]`));
const move = (from, to) => (square(from).click(), square(to).click());
const moves = () => [...document.querySelectorAll('.nx-chess-move')].map((el) => el.textContent);
const importPgn = (pgn) => {
  button('Import PGN').click();
  document.querySelector('textarea').value = pgn;
  button('Import').click();
};
const result = () => vi.waitFor(() => expect(document.querySelector('[data-result]')).not.toBeNull());

describe('Chess against the computer', () => {
  it('ignores the answer to a game that was given up', () => {
    move('e2', 'e4');
    button('New Game').click();
    move('d2', 'd4');
    const [old, current] = worker.asked;
    worker.answer(old, 'e5');
    expect(moves()).toEqual(['d4']);
    worker.answer(current, 'd5');
    expect(moves()).toEqual(['d4', 'd5']);
  });

  it('moves without the worker when the worker fails', async () => {
    move('e2', 'e4');
    const [{ id }] = worker.asked;
    worker.onmessage({ data: { id, ok: false } });
    await vi.waitFor(() => expect(moves()).toHaveLength(2));
  });

  it('moves without the worker when the worker cannot load', async () => {
    move('e2', 'e4');
    worker.onerror();
    await vi.waitFor(() => expect(moves()).toHaveLength(2));
    move('g1', 'f3');
    await vi.waitFor(() => expect(moves()).toHaveLength(4));
    expect(worker.asked).toHaveLength(1);
  });

  it('lets the computer move after an import with Black to move', () => {
    importPgn('1. e4');
    expect(worker.asked).toHaveLength(1);
  });

  it('gives the move back to the player with Undo after a mate', async () => {
    importPgn('1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6');
    move('h5', 'f7');
    await result();
    button('Undo').click();
    expect(moves()).toEqual(['e4', 'e5', 'Qh5', 'Nc6', 'Bc4', 'Nf6']);
  });
});

describe('a PGN with its own start position', () => {
  const FEN = '4k3/8/8/8/8/8/4P3/4K3 b - - 0 12';
  const TAGS = `[SetUp "1"]\n[FEN "${FEN}"]`;
  const exported = () => {
    button('Export PGN').click();
    return document.querySelector('textarea').value;
  };

  it('is imported and exported with the FEN tag and its move numbers', () => {
    button('Local 2P').click();
    importPgn(`[Event "x"]\n${TAGS}\n\n12... Kd7 {[%clk 0:01]} 13. e4 $1 13... Kd6 *`);
    expect(moves()).toEqual(['Kd7', 'e4', 'Kd6']);
    expect([...document.querySelectorAll('.nx-chess-move-num')].map((el) => el.textContent)).toEqual(['12.', '13.']);
    expect(exported()).toContain(`${TAGS}\n\n12... Kd7 13. e4 Kd6`);
  });

  it('does not take a position that a comment quotes', () => {
    button('Local 2P').click();
    importPgn(`[Event "a \\"b\\""]\n\n1. e4 {[FEN "${FEN}"]} e5`);
    expect(moves()).toEqual(['e4', 'e5']);
  });

  it('says that the position is wrong, and keeps the game', () => {
    button('Local 2P').click();
    move('e2', 'e4');
    for (const bad of [
      '4k3/8/8/8/8/8/4P3/8 w - - 0 1',
      '4k3/8/8/8/8/8/8/4K3 x - - 0 1',
      '4k3/4Q3/8/8/8/8/8/4K3 w - - 0 1',
    ]) {
      importPgn(`[FEN "${bad}"]\n\n1. e4`);
      expect(document.body.textContent).toContain('The start position (FEN) of this PGN is not valid');
      button('Close').click();
    }
    expect(moves()).toEqual(['e4']);
  });

  it('lets the computer begin as Black, also after Undo', () => {
    importPgn(TAGS);
    worker.answer(worker.asked[0], 'Kd7');
    expect(moves()).toEqual(['Kd7']);
    button('Undo').click();
    expect(moves()).toEqual([]);
    worker.answer(worker.asked[1], 'Kd8');
    expect(moves()).toEqual(['Kd8']);
  });
});

it('a Chess puzzle that was left does not come back', async () => {
  button('Puzzles').click();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  move('h5', 'f7'); // solves the first puzzle; the next one comes after a moment
  button('Local 2P').click();
  move('e2', 'e4');
  vi.advanceTimersByTime(2000);
  vi.useRealTimers();
  expect(moves()).toEqual(['e4']);
});

describe('Undo in a Chess puzzle', () => {
  beforeEach(() => {
    button('Puzzles').click();
    const select = /** @type {any} */ (document.querySelector('[data-testid="chess-puzzle-select"]'));
    select.value = '1'; // Re8+ Rxe8 Rxe8#
    select.dispatchEvent(new Event('change', { bubbles: true }));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  });
  afterEach(() => vi.useRealTimers());

  it('takes back the move and its reply, and the puzzle can still be solved', () => {
    move('e2', 'e8');
    vi.advanceTimersByTime(400);
    expect(moves()).toEqual(['Re8+', 'Rxe8']);
    button('Undo').click();
    expect(moves()).toEqual([]);
    move('e2', 'e8');
    vi.advanceTimersByTime(400);
    move('e1', 'e8');
    expect(moves()).toEqual(['Re8+', 'Rxe8', 'Rxe8#']);
  });

  it('before the reply takes back the move only, and no reply comes', () => {
    move('e2', 'e8');
    button('Undo').click();
    vi.advanceTimersByTime(400);
    expect(moves()).toEqual([]);
  });

  it('after the last move keeps the puzzle', () => {
    move('e2', 'e8');
    vi.advanceTimersByTime(400);
    move('e1', 'e8');
    button('Undo').click();
    vi.advanceTimersByTime(2000);
    expect(moves()).toEqual(['Re8+', 'Rxe8']);
    move('e1', 'e8');
    expect(moves()).toHaveLength(3);
  });

  it('the player cannot move for Black', () => {
    move('e2', 'e8');
    move('d8', 'e8');
    expect(moves()).toEqual(['Re8+']);
    vi.advanceTimersByTime(400);
    expect(moves()).toEqual(['Re8+', 'Rxe8']);
  });
});

it('Chess for two on one device is not ranked', async () => {
  button('Local 2P').click();
  importPgn('1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6');
  move('h5', 'f7');
  await result();
  expect(document.querySelector('[data-result]').textContent).not.toMatch(/leaderboard/i);
});
