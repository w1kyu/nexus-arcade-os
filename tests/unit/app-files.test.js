// @vitest-environment jsdom
// What the apps say about files must be true: the options of the file dialogs and the types they open.
import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bootAllApps, stubBrowserGaps } from '../helpers/all-apps.js';
import { SYNTH_PRESETS } from '../../src/apps/synth/presets.js';
import { getSharedAudioEngine } from '../../src/apps/music/player.js';

describe('file dialogs', () => {
  // The options that src/shell/dialogs/dialogs.js reads. It ignores every other name without a word.
  const options = {
    openFile: ['title', 'accept', 'multiple', 'startIn'],
    saveFile: ['title', 'suggestedName', 'startIn'],
    openFolder: ['title', 'startIn'],
  };
  const files = readdirSync('src/apps', { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.js'));
  const calls = files.flatMap((file) => {
    const source = readFileSync(`src/apps/${file}`, 'utf8');
    return [...source.matchAll(/\b(openFile|saveFile|openFolder)\(\{(.*?)\}\)/gs)].map(([, method, body]) => {
      let own = body.replace(/'[^'\n]*'|`[^`]*`/g, '');
      while (/\([^()]*\)|\[[^[\]]*\]/.test(own)) own = own.replace(/\([^()]*\)|\[[^[\]]*\]/g, '');
      const names = own.split(',').map((part) => part.split(':')[0].trim());
      return { file, method, names: names.filter(Boolean) };
    });
  });

  it('get only options that they know', () => {
    expect(calls.length).toBeGreaterThan(20);
    const unknown = calls.filter((c) => c.names.some((name) => !options[c.method].includes(name)));
    expect(unknown).toEqual([]);
  });
});

describe('opening files', () => {
  let system;
  /** @type {any} */
  let ctx;
  /** @type {HTMLElement} */
  let host;
  beforeEach(async () => {
    stubBrowserGaps();
    ({ system } = await bootAllApps({ onMount: (_m, result, args) => (([host, ctx] = args), result) }));
  });
  afterEach(async () => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    await system?.stop();
    document.body.innerHTML = '';
  });

  /** Opens a file the way Files does. @returns {Promise<string>} the window */
  async function open(appId, name, data) {
    const path = `${system.vfs.home}/Documents/${name}`;
    await system.vfs.writeFile(path, data);
    return system.lifecycle.launch(appId, { intent: { action: 'open', path } });
  }
  const all = (name) => ctx.storage.collection(name).all();

  it('Beat Lab shows the saved project', async () => {
    const kick = Array(16).fill(0);
    kick[1] = 0.85;
    const trackConfig = { kick: { mute: true } };
    await open(
      'nexus.beatlab',
      'a.nbeat',
      JSON.stringify({ bpm: 77, swing: 20, patterns: { A: { kick } }, trackConfig }),
    );
    expect(host.textContent).toContain('77 BPM');
    expect(host.textContent).toContain('20% Swing');
    const row = /** @type {HTMLElement} */ (host.querySelector('.nx-beatlab-track'));
    expect([...row.querySelectorAll('.is-active')].map((e) => /** @type {HTMLElement} */ (e).dataset.step)).toEqual([
      '1',
    ]);
    expect(row.querySelector('.is-active-mute')).not.toBeNull();
  });

  it('Beat Lab asks before a preset replaces your pattern', async () => {
    const kick = Array(16).fill(1);
    await open('nexus.beatlab', 'a.nbeat', JSON.stringify({ bpm: 77, swing: 20, patterns: { A: { kick } } }));
    const select = /** @type {HTMLSelectElement} */ (host.querySelector('select[aria-label="Drum kit"]'));
    const choose = async (/** @type {string} */ value) => {
      select.value = value;
      select.dispatchEvent(new Event('change'));
      await new Promise((r) => setTimeout(r));
    };
    const step = /** @type {HTMLElement} */ (host.querySelector('.nx-beatlab-track [data-step="3"]'));
    step.click();
    ctx.dialog.confirm = vi.fn(async () => false);
    await choose('909-techno');
    expect(ctx.dialog.confirm).toHaveBeenCalledTimes(1);
    expect(host.textContent).toContain('77 BPM');
    expect(select.value).toBe('synthwave-arcade');
    ctx.dialog.confirm = vi.fn(async () => true);
    await choose('909-techno');
    expect(host.textContent).not.toContain('77 BPM');
    await choose('808-trap'); // only a preset is replaced: no question
    expect(ctx.dialog.confirm).toHaveBeenCalledTimes(1);
  });

  it('Synth shows the opened preset, and Load asks which one', async () => {
    const attack = () => /** @type {HTMLInputElement} */ (host.querySelector('[aria-label="Attack"]')).value;
    const { retroBrass } = SYNTH_PRESETS;
    const preset = (value) => JSON.stringify({ ...retroBrass, ampEnv: { ...retroBrass.ampEnv, attack: value } });
    await open('nexus.synth', 'a.nsynth', preset(1.5));
    expect(attack()).toBe('1.5');
    const path = `${system.vfs.home}/Music/b.nsynth`;
    await system.vfs.writeFile(path, preset(0.5), { createParents: true });
    ctx.dialog.openFile = vi.fn(async () => path);
    [...host.querySelectorAll('button')].find((b) => b.textContent === 'Load')?.click();
    await vi.waitFor(() => expect(attack()).toBe('0.5'));
  });

  it('Synth keeps its sound when a preset is broken', async () => {
    const values = () =>
      [...host.querySelectorAll('input[type="range"], .nx-synth-dashboard select')].map((e) => e.value);
    await system.lifecycle.launch('nexus.synth');
    const before = values();
    ctx.dialog.alert = vi.fn();
    const broken = { ...SYNTH_PRESETS.subBass, ampEnv: { attack: 1 }, delayMix: 0.9 };
    await open('nexus.synth', 'broken.nsynth', JSON.stringify(broken));
    expect(ctx.dialog.alert).toHaveBeenCalled();
    expect(values()).toEqual(before);
  });

  it('Files shows search results as results, also when the folder before them loads slowly', async () => {
    await system.vfs.writeFile(`${system.vfs.home}/Documents/plan.txt`, 'x');
    await system.lifecycle.launch('nexus.files');
    const status = () => host.querySelector('[data-testid="files-status"]')?.textContent;
    await vi.waitFor(() => expect(status()).toMatch(/items/));
    const { stat, search } = ctx.fs;
    let answer = () => {};
    const slow = new Promise((resolve) => (answer = () => resolve(undefined)));
    const asked = vi.spyOn(ctx.fs, 'stat').mockImplementationOnce((path) => slow.then(() => stat(path)));
    /** @type {HTMLElement} */ (host.querySelector('[data-testid="files-place"][data-location$="/Documents"]')).click();
    await vi.waitFor(() => expect(asked).toHaveBeenCalled());
    // The folder answers while the search still runs.
    vi.spyOn(ctx.fs, 'search').mockImplementationOnce(async (query) => {
      answer();
      await asked.mock.results[0].value;
      return search(query);
    });
    const kept = vi.spyOn(ctx.storage.kv, 'set'); // the last step of the click on the folder
    const input = /** @type {HTMLInputElement} */ (host.querySelector('[data-testid="files-search"]'));
    input.value = 'plan';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await vi.waitFor(() => expect(status()).toMatch(/result/));
    await vi.waitFor(() => expect(kept).toHaveBeenCalled());
    await kept.mock.results[0].value;
  });

  it('Music plays the opened file, also in a window that is already open', async () => {
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
    URL.createObjectURL = () => 'blob:song';
    URL.revokeObjectURL = () => {};
    const playing = () => getSharedAudioEngine().currentTrack?.path;
    const id = await open('nexus.music', 'one.mp3', new Blob(['x']));
    await vi.waitFor(() => expect(playing()).toMatch(/one\.mp3$/));
    expect(await open('nexus.music', 'two.mp3', new Blob(['x']))).toBe(id);
    await vi.waitFor(() => expect(playing()).toMatch(/two\.mp3$/));
  });

  it('Calendar adds the events once', async () => {
    const event = (title) => `BEGIN:VEVENT\nSUMMARY:${title}\nDTSTART:20260406T100000\nEND:VEVENT`;
    const id = await open('nexus.calendar', 'a.ics', event('Lecture'));
    const titles = async () => (await all('events')).map((e) => e.title).filter((x) => /^(Lecture|Exam)$/.test(x));
    expect(await titles()).toEqual(['Lecture']);
    await open('nexus.calendar', 'b.ics', event('Exam'));
    await vi.waitFor(async () => expect((await titles()).sort()).toEqual(['Exam', 'Lecture']));

    const { args } = system.lifecycle.get(id);
    const restoredState = structuredClone(system.lifecycle.appState(id));
    await system.lifecycle.close(id, { force: true });
    await system.lifecycle.launch('nexus.calendar', { ...args, restoredState });
    expect(await titles()).toHaveLength(2);
  });

  it('Flashcards puts the cards of a CSV file into a new deck', async () => {
    await open('nexus.flashcards', 'Biology.csv', 'Front,Back\ncell,Zelle\n"a,b",c');
    const deck = (await all('decks')).find((d) => d.name === 'Biology');
    const cards = (await all('cards')).filter((c) => c.deckId === deck.id);
    expect(cards.map((c) => c.front).sort()).toEqual(['a,b', 'cell']);
  });

  it.each([
    ['nexus.beatlab', 'a.nbeat'],
    ['nexus.synth', 'a.nsynth'],
    ['nexus.flashcards', 'a.apkg'],
  ])('%s says so when the file is damaged', async (appId, name) => {
    const alert = vi.fn();
    vi.stubGlobal('alert', alert);
    await open(appId, name, '{"cut of');
    expect(alert).toHaveBeenCalledWith(expect.stringContaining(`“${name}” cannot be opened`));
  });

  it('Files offers only apps that can open the file', () => {
    const openers = (path) => system.intents.openersFor(path).map((m) => m.id);
    expect(openers('/a.svg')).not.toContain('nexus.whiteboard');
    expect(openers('/a.gif')).not.toContain('nexus.pixelart');
    expect(system.intents.shareTargetsFor('text/plain').map((m) => m.id)).not.toContain('nexus.flashcards');
  });

  it('Photos shows the opened picture, and each picture once', async () => {
    const { vfs } = system;
    await vfs.writeFile(`${vfs.home}/Pictures/other.png`, new Blob(['x'], { type: 'image/png' }), {
      createParents: true,
    });
    vi.stubGlobal(
      'Image',
      class {
        set src(_url) {
          queueMicrotask(() => /** @type {any} */ (this).onload?.());
        }
      },
    );
    const read = vfs.readFile.bind(vfs);
    vi.spyOn(vfs, 'readFile').mockImplementation(async (...args) => {
      if (String(args[0]).endsWith('mine.png')) await new Promise((r) => setTimeout(r, 100)); // a big one
      return read(...args);
    });
    const title = () => host.querySelector('.nx-photos-viewer-topbar')?.textContent;
    const path = `${vfs.home}/Pictures/mine.png`;
    await vfs.writeFile(path, new Blob(['y'], { type: 'image/png' }));
    await system.lifecycle.launch('nexus.photos', { intent: { action: 'open', path } });
    await vi.waitFor(() => expect(title()).toMatch(/\.png/));
    expect(title()).toContain('mine.png');
    // The folder is read after that: one tile per picture.
    await vi.waitFor(() => expect(host.querySelectorAll('.nx-photos-thumb-card')).toHaveLength(2));
  });

  it.each([
    ['nexus.tasks', async () => (await all('tasks')).map((x) => x.title)],
    ['nexus.notes', async () => (await system.vfs.list(`${system.vfs.home}/Documents/Notes`)).map((x) => x.name)],
    [
      'nexus.editor',
      async () => [...host.querySelectorAll('*')].map((e) => e.shadowRoot?.querySelector('.cm-content')?.textContent),
    ],
  ])('%s takes shared text also when it was closed, and only once', async (appId, read) => {
    const intent = { action: 'share', type: 'text/plain', data: 'Buy milk' };
    const count = async () => (await read()).filter((x) => /Buy milk|^Untitled/.test(x ?? '')).length;
    document.execCommand = () => false; // CodeMirror reads the selection with it, jsdom has none
    const id = await system.lifecycle.launch(appId, { intent });
    await vi.waitFor(async () => expect(await count()).toBe(1));
    await new Promise((r) => setTimeout(r, 200)); // Edit writes its drafts after 100 ms
    const restoredState = structuredClone(system.lifecycle.appState(id));
    await system.lifecycle.close(id, { force: true });
    await system.lifecycle.launch(appId, { intent, restoredState });
    await new Promise((r) => setTimeout(r, 200));
    expect(await count()).toBe(1);
  });
});
