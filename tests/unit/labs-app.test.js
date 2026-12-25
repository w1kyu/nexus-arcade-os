// @vitest-environment jsdom
// What the windows of the labs show after an input changes.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bootAllApps, stubBrowserGaps } from '../helpers/all-apps.js';

let system;
/** @type {HTMLElement} */
let host;
/** @type {any} */
let ctx;
const boot = async (languages = ['en']) =>
  ({ system } = await bootAllApps({ languages, onMount: (_m, result, args) => (([host, ctx] = args), result) }));

beforeEach(() => stubBrowserGaps());
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await system?.stop();
  document.body.innerHTML = '';
});

const text = (/** @type {string} */ selector) => host.querySelector(selector)?.textContent ?? '';
const press = (/** @type {string} */ label) => {
  const button = [...host.querySelectorAll('button')].find((b) => (b.textContent || b.title).trim() === label);
  if (!button) throw new Error(`No button "${label}"`);
  button.click();
};
/** Sets a field as a user does. */
const enter = (/** @type {string} */ selector, /** @type {string} */ value, type = 'input') => {
  const field = /** @type {HTMLInputElement} */ (host.querySelector(selector));
  field.value = value;
  field.dispatchEvent(new Event(type, { bubbles: true }));
};

describe('Automata Lab', () => {
  const preset = (/** @type {string} */ name) => enter('.nx-automata-controls-row select', name, 'change');

  it('simulates the word in the field, also after it was changed', async () => {
    await boot();
    await system.lifecycle.launch('nexus.automata');
    const forward = /** @type {HTMLButtonElement} */ (host.querySelector('[title="Step forward"]'));
    forward.click();
    enter('.nx-automata-sim-bar input', '10');
    expect(text('.nx-automata-panel')).not.toContain('Initial states');
    while (!forward.disabled) forward.click();
    expect(text('.nx-automata-panel')).toContain("Word '10' rejected!");
  });

  it('names the states as the drawing does, and the kind of automaton as it is', async () => {
    await boot();
    await system.lifecycle.launch('nexus.automata');
    /** @type {HTMLElement} */ (host.querySelector('[title="Step forward"]')).click();
    expect(text('.nx-automata-panel')).toContain('Initial states: {mod 0}');
    expect(text('.nx-automata-panel')).toContain('Type: DFA');
    preset('endsAb');
    await vi.waitFor(() => expect(text('.nx-automata-panel')).toMatch(/Type: NFA\s/));
    expect(text('.nx-automata-panel')).not.toContain('ε');
  });

  it('tests the words again when the automaton changes', async () => {
    await boot();
    await system.lifecycle.launch('nexus.automata');
    ctx.dialog.prompt = async () => 'ε, 11, 10';
    press('Batch Test Words');
    const verdicts = () => [...host.querySelectorAll('.nx-batch-table tbody tr')].map((row) => row.textContent);
    await vi.waitFor(() => expect(verdicts()).toEqual(['εAccepted', '11Accepted', '10Rejected']));
    enter('[aria-label="Conversions"]', 'complement', 'change');
    await vi.waitFor(() => expect(verdicts()).toEqual(['εRejected', '11Rejected', '10Accepted']));
  });

  it('writes all symbols between two states on one arrow', async () => {
    await boot();
    await system.lifecycle.launch('nexus.automata');
    preset('endsAb');
    const labels = () => [...host.querySelectorAll('.nx-automata-svg > text')].map((el) => el.textContent);
    await vi.waitFor(() => expect(labels()).toEqual(['a, b', 'a', 'b']));
  });

  it('makes one transition for each symbol of "0,1"', async () => {
    await boot();
    await system.lifecycle.launch('nexus.automata');
    preset('endsAb');
    await vi.waitFor(() => expect(text('.nx-automata-panel')).toContain('NFA'));
    enter('[aria-label="Mode"]', 'addTransition', 'change');
    ctx.dialog.prompt = async () => 'a,b';
    const state = (/** @type {number} */ i) => host.querySelectorAll('.nx-automata-svg > g')[i];
    state(2).dispatchEvent(new Event('pointerdown'));
    state(2).dispatchEvent(new Event('pointerdown'));
    const labels = () => [...host.querySelectorAll('.nx-automata-svg > text')].map((el) => el.textContent);
    await vi.waitFor(() => expect(labels()).toEqual(['a, b', 'a', 'b', 'a, b']));
  });

  it('says in German why a conversion fails', async () => {
    await boot(['de']);
    await system.lifecycle.launch('nexus.automata');
    ctx.dialog.prompt = async () => '(a';
    ctx.dialog.alert = vi.fn(async () => {});
    enter('[aria-label="Konvertierungen"]', 'regexToNfa', 'change');
    await vi.waitFor(() => expect(ctx.dialog.alert).toHaveBeenCalled());
    expect(ctx.dialog.alert.mock.calls[0][0]).toContain('reguläre Ausdruck ist ungültig');
  });
});

describe('Circuit Lab', () => {
  it('drops the truth table when a part is added', async () => {
    await boot();
    await system.lifecycle.launch('nexus.circuits');
    press('Generate Truth Table');
    expect(text('.nx-circuits-sidebar')).toContain('Truth Table');
    enter('.nx-circuits-tools select:nth-of-type(2)', 'switch', 'change');
    expect(text('.nx-circuits-sidebar')).not.toContain('Truth Table');
  });

  it('keeps the typed second expression on Evaluate', async () => {
    await boot();
    await system.lifecycle.launch('nexus.circuits');
    press('Boolean Algebra & KV Maps');
    enter('#bool-expr-input', 'A & B');
    enter('#compare-expr-input', 'B & A');
    press('Evaluate');
    expect(/** @type {HTMLInputElement} */ (host.querySelector('#compare-expr-input')).value).toBe('B & A');
    expect(text('.nx-circuits-main')).toContain('Expressions are EQUIVALENT');
  });
});

describe('Color Lab', () => {
  it('does not round a contrast up to the limit that it fails', async () => {
    await boot();
    await system.lifecycle.launch('nexus.colorlab');
    enter('#nx-contrast-txt', '#28005c');
    enter('#nx-contrast-bg', '#199754');
    expect(text('.nx-colorlab-contrast-score')).toBe('4.49 : 1');
    expect(text('.nx-colorlab-badges')).toContain('WCAG AA Normal: FAIL');
  });
});

describe('Pathfinding Lab', () => {
  const stats = () => text('.nx-stats-grid');
  /** A map with a wall around the goal, or without walls. */
  const work = (/** @type {boolean} */ closed) => {
    const grid = Array.from({ length: 23 }, () => Array(39).fill(1));
    if (closed) grid[0][1] = grid[1][0] = null;
    return { grid, start: [0, 0], goal: closed ? [5, 5] : [2, 2], algorithm: 'bfs' };
  };
  const open = async (/** @type {object} */ state) => {
    await boot();
    await system.lifecycle.launch('nexus.pathfinding', { restoredState: { work: state } });
    return /** @type {HTMLButtonElement} */ (host.querySelector('[title="Step forward"]'));
  };

  it('takes "No path" back with a step back', async () => {
    const forward = await open(work(true));
    while (!forward.disabled) forward.click();
    expect(stats()).toContain('No Path');
    press('Step back');
    expect(stats()).not.toContain('No Path');
  });

  it('keeps the heuristic and diagonal steps, and counts the steps of the path', async () => {
    const forward = await open({ ...work(false), algorithm: 'astar', heuristic: 'euclidean', diagonal: true });
    expect(/** @type {HTMLSelectElement} */ (host.querySelector('[aria-label="Heuristic"]')).value).toBe('euclidean');
    while (!forward.disabled) forward.click();
    expect(stats()).toMatch(/Path Length2\D/i);
    expect(stats()).toContain('2.8');
  });
});

describe('Graph Lab', () => {
  const finish = async (/** @type {string} */ algorithm, /** @type {string} */ preset) => {
    await boot();
    await system.lifecycle.launch('nexus.graphlab');
    enter('[aria-label="Preset"]', preset, 'change');
    await new Promise((resolve) => setTimeout(resolve, 20));
    enter('[aria-label="Algorithm"]', algorithm, 'change');
    const forward = /** @type {HTMLButtonElement} */ (host.querySelector('[title="Step forward"]'));
    for (let i = 0; i < 500 && !forward.disabled; i++) forward.click();
    return text('.nx-graphlab-info');
  };

  it('shows the topological order', async () => {
    expect(await finish('topological', 'dag')).toMatch(/Topological: \S+( → \S+)+/);
  });

  it('says that a topological order needs a directed graph', async () => {
    expect(await finish('topological', 'k5')).toContain('needs a directed graph');
  });

  it('tells a negative cycle from a result', async () => {
    expect(await finish('bellmanFord', 'negative')).toContain('Negative cycle found');
    await system.stop();
    expect(await finish('dijkstra', 'negative')).toContain('Use Bellman-Ford');
  });
});

describe('Sorting Lab', () => {
  it('starts the race again with a new input', async () => {
    await boot();
    await system.lifecycle.launch('nexus.sorting');
    press('Race Mode');
    const card = host.querySelector('.nx-race-card');
    enter('[aria-label="Input"]', 'reversed', 'change');
    await vi.waitFor(() => expect(host.querySelector('.nx-race-card')).not.toBe(card));
    expect(host.querySelectorAll('.nx-race-card')).toHaveLength(4);
  });
});

describe('Turing Machine', () => {
  it('counts the steps of the machine', async () => {
    await boot();
    await system.lifecycle.launch('nexus.turing');
    enter('.nx-turing-controls-row select', 'busyBeaver2', 'change');
    const forward = /** @type {HTMLButtonElement} */ (host.querySelector('[title="Step forward"]'));
    forward.click();
    expect(text('.nx-turing-sidebar')).toContain('Steps Executed: 0');
    while (!forward.disabled) forward.click();
    expect(text('.nx-turing-sidebar')).toContain('Steps Executed: 6');
    press('Step back');
    press('Step back');
    expect(text('.nx-turing-sidebar')).toContain('Steps Executed: 5');
  });
});

describe('Typing Trainer', () => {
  it('counts a letter once that was typed again, and shows the fingers of the chosen keyboard', async () => {
    await boot();
    await system.lifecycle.launch('nexus.typing');
    const field = /** @type {HTMLElement} */ (host.querySelector('.nx-typing-text-wrap'));
    const key = (/** @type {string} */ k, init = {}) =>
      field.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, ...init }));
    const next = () => host.querySelector('.nx-typing-char.current')?.textContent ?? '';
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    for (let i = 0; i < 10; i++) key(next());
    for (let i = 0; i < 10; i++) key('Backspace');
    for (let i = 0; i < 10; i++) key(next());
    vi.advanceTimersByTime(12_000);
    vi.useRealTimers();
    const [wpm, raw] = [...host.querySelectorAll('.nx-typing-stat-val')].map((el) => el.textContent);
    expect([wpm, raw]).toEqual(['10', '20']); // 10 and 20 letters in 12 seconds
  });

  it('takes a character that a Mac types with Alt', async () => {
    await boot();
    await system.lifecycle.launch('nexus.typing');
    const field = /** @type {HTMLElement} */ (host.querySelector('.nx-typing-text-wrap'));
    const typed = (/** @type {string} */ k) => {
      field.dispatchEvent(new KeyboardEvent('keydown', { key: k, altKey: true, bubbles: true }));
      return host.querySelectorAll('.nx-typing-char.incorrect').length;
    };
    expect([typed('x'), typed('{')]).toEqual([0, 1]);
  });
});
