import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it, vi } from 'vitest';
import {
  calculateRetrievability,
  createNewCardFSRS,
  nextIntervalDays,
  scheduleCard,
} from '../../src/apps/flashcards/fsrs.js';
import {
  computeDeckStudyCounts,
  exportCardsToCSV,
  importAnkiApkg,
  parseCardsCSV,
  renderClozeBack,
  renderClozeFront,
  splitDeckHierarchy,
} from '../../src/apps/flashcards/model.js';

describe('Flashcards & FSRS Model', () => {
  it('schedules new cards according to FSRS', () => {
    const card = createNewCardFSRS();
    expect(card.state).toBe('new');

    // Review as Good (3)
    const reviewed = scheduleCard(card, 3);
    expect(reviewed.reps).toBe(1);
    expect(reviewed.state).toBe('review');
    expect(reviewed.stability).toBeGreaterThanOrEqual(2.0);
    expect(reviewed.due).toBeGreaterThan(Date.now());
  });

  it('handles lapses and relearning', () => {
    const card = createNewCardFSRS();
    const goodCard = scheduleCard(card, 3);
    // Now fail it with rating 1 (Again)
    const lapsed = scheduleCard(goodCard, 1);
    expect(lapsed.lapses).toBe(1);
    expect(lapsed.state).toBe('relearning');
    expect(lapsed.stability).toBeLessThan(goodCard.stability);
  });

  it('calculates retrievability and intervals', () => {
    const r0 = calculateRetrievability(0, 10);
    expect(r0).toBe(1.0);
    const r10 = calculateRetrievability(10, 10);
    expect(r10).toBeCloseTo(0.9, 1);

    const ivl = nextIntervalDays(10, 0.9);
    expect(ivl).toBeGreaterThanOrEqual(1);
  });

  it('parses and renders cloze deletion', () => {
    const text = 'The capital of France is {{c1::Paris::City}} and Germany is {{c2::Berlin}}.';
    const front1 = renderClozeFront(text, 1);
    expect(front1).toContain('[City]');
    expect(front1).toContain('Berlin');

    const back1 = renderClozeBack(text, 1);
    expect(back1).toContain('**Paris**');
  });

  it('handles CSV export and parsing', () => {
    /** @type {import('../../src/apps/flashcards/model.js').Flashcard[]} */
    const cards = [
      {
        id: '1',
        deckId: 'd1',
        type: 'basic',
        front: 'Question',
        back: 'Answer',
        tags: ['tag1', 'tag2'],
        fsrs: createNewCardFSRS(),
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
    ];

    const csv = exportCardsToCSV(cards);
    expect(csv).toContain('Front,Back,Type,Tags');
    expect(csv).toContain('"Question","Answer","basic","tag1;tag2"');

    const parsed = parseCardsCSV(csv, 'd2');
    expect(parsed.length).toBe(1);
    expect(parsed[0].front).toBe('Question');
    expect(parsed[0].back).toBe('Answer');
    expect(parsed[0].tags).toEqual(['tag1', 'tag2']);
  });

  it('splits deck hierarchy correctly', () => {
    expect(splitDeckHierarchy('CS::OS::Memory')).toEqual(['CS', 'OS', 'Memory']);
    expect(splitDeckHierarchy('SingleDeck')).toEqual(['SingleDeck']);
  });

  it('computes deck study counts', () => {
    /** @type {import('../../src/apps/flashcards/model.js').Flashcard[]} */
    const cards = [
      {
        id: '1',
        deckId: 'd1',
        type: 'basic',
        front: 'Q1',
        back: 'A1',
        tags: [],
        fsrs: createNewCardFSRS(),
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
      {
        id: '2',
        deckId: 'd1',
        type: 'basic',
        front: 'Q2',
        back: 'A2',
        tags: [],
        fsrs: { ...createNewCardFSRS(), state: 'review', due: Date.now() - 1000 },
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
    ];

    const counts = computeDeckStudyCounts(cards);
    expect(counts.totalCount).toBe(2);
    expect(counts.newCount).toBe(1);
    expect(counts.dueCount).toBe(1);
  });
});

describe('Anki import', () => {
  /** A real database with the notes table of Anki. @param {string[][]} notes  [fields, tags] @param {number} pageSize */
  function collection(notes, pageSize) {
    const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
    const dir = mkdtempSync(join(tmpdir(), 'nexus-anki-'));
    try {
      const db = new DatabaseSync(join(dir, 'a'));
      db.exec(`PRAGMA page_size = ${pageSize};
        CREATE TABLE col (id integer PRIMARY KEY, conf text NOT NULL);
        CREATE TABLE notes (id integer PRIMARY KEY, guid text NOT NULL, mid integer NOT NULL, mod integer NOT NULL,
          usn integer NOT NULL, tags text NOT NULL, flds text NOT NULL, sfld integer NOT NULL, csum integer NOT NULL,
          flags integer NOT NULL, data text NOT NULL);
        CREATE INDEX ix_notes_usn ON notes (usn); BEGIN`);
      const add = db.prepare("INSERT INTO notes VALUES (?, ?, 1607392319, 1700000000, -1, ?, ?, ?, 4294967295, 0, '')");
      notes.forEach(([flds, tags], i) => add.run(1700000000000 + i, `g${i}`, tags, flds, i % 2 ? i : 'text'));
      db.exec('COMMIT');
      db.close();
      return new Uint8Array(readFileSync(join(dir, 'a')));
    } finally {
      rmSync(dir, { recursive: true });
    }
  }

  // WebAssembly is what the Content Security Policy of the built app blocks.
  it.each([512, 4096, 65536])('reads every note without WebAssembly (pages of %i bytes)', async (pageSize) => {
    vi.stubGlobal('WebAssembly', undefined);
    const long = (i) => `${i} ` + 'Größe 🚀 '.repeat(i * 7); // from one cell to many overflow pages
    const notes = Array.from({ length: 600 }, (_, i) => [`<b>Q${i}</b>\x1f${long(i)}`, i % 3 ? ' a  b ' : '']);
    const cards = await importAnkiApkg(zipSync({ 'collection.anki2': collection(notes, pageSize) }), 'deck');
    vi.unstubAllGlobals();
    expect(cards.map((c) => c.front)).toEqual(notes.map((_, i) => `Q${i}`));
    expect(cards.map((c) => c.back)).toEqual(notes.map((_, i) => long(i).trim()));
    expect([cards[0].tags, cards[1].tags]).toEqual([[], ['a', 'b']]);
  });

  it('refuses what it cannot read', async () => {
    const good = collection([['a\x1fb', '']], 4096);
    const load = (files) => importAnkiApkg(zipSync(files), 'deck');
    await expect(load({ 'collection.anki2': good.slice(0, 5000) })).rejects.toThrow();
    await expect(load({ 'collection.anki2': strToU8('no database') })).rejects.toThrow('Not an SQLite database');
    // New packages keep the cards in a compressed file, next to an old database with a note "Please update".
    await expect(load({ 'collection.anki2': good, 'collection.anki21b': strToU8('x') })).rejects.toThrow('older Anki');
  });
});

describe('CSV and cloze with real text', () => {
  const card = (/** @type {any} */ c) => ({ type: 'basic', back: 'b', tags: [], ...c });

  it('gives the same cards back, with line breaks, quotes and LaTeX', () => {
    const cards = [
      card({ front: 'What is "front"?\nTwo lines, one comma', back: '$\\nabla f$', tags: ['math', 'exam'] }),
      card({ front: 'b', type: 'cloze' }),
    ];
    const pick = (/** @type {any[]} */ list) =>
      list.map(({ front, back, type, tags }) => ({ front, back, type, tags }));
    expect(pick(parseCardsCSV(exportCardsToCSV(cards), 'd'))).toEqual(pick(cards));
  });

  it('keeps a first card that contains "front", and reads the line breaks of an older export', () => {
    expect(parseCardsCSV('Frontend?,HTML\nBackend?,SQL', 'd').map((c) => c.front)).toEqual(['Frontend?', 'Backend?']);
    expect(parseCardsCSV('Front,Back,Type,Tags\n"a\\nb","c","basic",""', 'd')[0].front).toBe('a\nb');
  });

  it('hides a cloze answer with a colon', () => {
    expect(renderClozeFront('At {{c1::10:30::time}} in {{c1::A}}', 1)).toBe('At [time] in [ ... ]');
    expect(renderClozeBack('At {{c1::10:30::time}}', 1)).toBe('At **10:30**');
  });
});
