// @ts-check
// Flashcards model: decks & subdecks, card types (basic, reversed, cloze, type_answer),
// cloze parsing, CSV/TSV import/export, and Anki .apkg import via fflate + sqlite.js.
import { unzipSync } from 'fflate';
import { parseCsv } from '../../ui/csv.js';
import { createNewCardFSRS } from './fsrs.js';
import { readTable } from './sqlite.js';

const CSV_HEADER = 'Front,Back,Type,Tags';
const CLOZE = /\{\{c(\d+)::(.+?)(?:::(.+?))?\}\}/gs;

/**
 * @typedef {'basic' | 'reversed' | 'cloze' | 'type_answer'} CardType
 */

/**
 * @typedef {object} Deck
 * @property {string} id
 * @property {string} name           e.g. 'Informatik' or 'Informatik::Betriebssysteme'
 * @property {string} [description]
 * @property {string} color          e.g. 'cyan', 'emerald', 'amber', 'purple', 'rose'
 * @property {number} newLimit       daily new card limit (default 20)
 * @property {number} reviewLimit    daily review limit (default 100)
 * @property {number} createdAt
 */

/**
 * @typedef {object} Flashcard
 * @property {string} id
 * @property {string} deckId
 * @property {CardType} type
 * @property {string} front          Markdown text with math
 * @property {string} back           Markdown text with math
 * @property {string} [answer]       Expected answer for type_answer cards
 * @property {string[]} tags
 * @property {import('./fsrs.js').FSRSCardData} fsrs   schedule of the first side
 * @property {Record<string, import('./fsrs.js').FSRSCardData>} [sides]   schedules of the other sides, once rated
 * @property {number} createdAt
 * @property {number} updatedAt
 */

/**
 * The questions of a card: front and back of a reversed card, each number of a cloze card.
 * @param {Flashcard} card
 * @returns {number[]}
 */
export function cardSides(card) {
  if (card.type === 'reversed') return [1, 2];
  if (card.type !== 'cloze') return [1];
  const numbers = new Set([...card.front.matchAll(CLOZE)].map((m) => Number.parseInt(m[1], 10)));
  return numbers.size ? [...numbers].sort((a, b) => a - b) : [1];
}

/** @param {Flashcard} card @param {number} side */
export function getSchedule(card, side) {
  return side === cardSides(card)[0] ? card.fsrs : (card.sides?.[side] ?? createNewCardFSRS());
}

/** @param {Flashcard} card @param {number} side @param {import('./fsrs.js').FSRSCardData} fsrs */
export function setSchedule(card, side, fsrs) {
  if (side === cardSides(card)[0]) card.fsrs = fsrs;
  else card.sides = { ...card.sides, [side]: fsrs };
}

/**
 * Extracts deck hierarchy name: e.g. 'Informatik::Betriebssysteme' -> ['Informatik', 'Betriebssysteme']
 * @param {string} deckName
 * @returns {string[]}
 */
export function splitDeckHierarchy(deckName) {
  return deckName
    .split('::')
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Renders front of a cloze card by replacing {{c1::answer}} with [...]
 * @param {string} text
 * @param {number} [targetIndex]
 * @returns {string}
 */
export function renderClozeFront(text, targetIndex = 1) {
  return text.replace(CLOZE, (_, indexStr, answer, hint) => {
    const idx = Number.parseInt(indexStr, 10);
    if (idx === targetIndex) {
      return hint ? `[${hint}]` : '[ ... ]';
    }
    return answer;
  });
}

/**
 * Renders back of a cloze card by highlighting the answer.
 * @param {string} text
 * @param {number} [targetIndex]
 * @returns {string}
 */
export function renderClozeBack(text, targetIndex = 1) {
  return text.replace(CLOZE, (_, indexStr, answer) => {
    const idx = Number.parseInt(indexStr, 10);
    if (idx === targetIndex) {
      return `**${answer}**`;
    }
    return answer;
  });
}

/**
 * Exports cards of a deck to CSV format.
 * @param {Flashcard[]} cards
 * @returns {string}
 */
export function exportCardsToCSV(cards) {
  const lines = [CSV_HEADER];
  for (const c of cards) {
    const escape = (/** @type {string} */ s) => `"${(s || '').replace(/"/g, '""')}"`;
    lines.push([escape(c.front), escape(c.back), escape(c.type), escape(c.tags.join(';'))].join(','));
  }
  return lines.join('\r\n');
}

/**
 * Parses CSV or TSV string into card records.
 * @param {string} text
 * @param {string} deckId
 * @returns {Flashcard[]}
 */
export function parseCardsCSV(text, deckId) {
  const rows = parseCsv(text, text.split('\n', 1)[0].includes('\t') ? '\t' : ',');
  // Our older exports wrote a line break as "\n". Elsewhere that is the start of LaTeX, such as "\nabla".
  const oldExport = text.startsWith(`${CSV_HEADER}\n`);
  const read = (/** @type {string | undefined} */ s = '') => (oldExport ? s.replace(/\\n/g, '\n') : s).trim();
  /** @type {Flashcard[]} */
  const cards = [];

  for (const row of rows[0]?.[0].trim().toLowerCase() === 'front' ? rows.slice(1) : rows) {
    const [front, back, type, tags] = row.map(read);
    if (!front || row.length < 2) continue;
    cards.push({
      id: crypto.randomUUID(),
      deckId,
      type: /** @type {CardType} */ (['basic', 'reversed', 'cloze', 'type_answer'].includes(type) ? type : 'basic'),
      front,
      back,
      tags: (tags ?? '')
        .split(';')
        .map((t) => t.trim())
        .filter(Boolean),
      fsrs: createNewCardFSRS(),
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
  }
  return cards;
}

/**
 * Imports cards from an Anki .apkg package.
 * @param {Uint8Array} fileBytes
 * @param {string} targetDeckId
 * @returns {Promise<Flashcard[]>}
 */
export async function importAnkiApkg(fileBytes, targetDeckId) {
  // 1. Unzip .apkg
  const unzipped = unzipSync(fileBytes);
  // The other database in such a package holds only one note: "Please update".
  if (unzipped['collection.anki21b']) {
    throw new Error('Export the deck again with "Support older Anki versions" turned on');
  }
  const dbBytes = unzipped['collection.anki21'] || unzipped['collection.anki2'];
  if (!dbBytes) {
    throw new Error('Invalid .apkg: collection database not found');
  }

  // 2. Read the notes: id, guid, mid, mod, usn, tags, flds, …
  const cards = [];

  for (const row of readTable(dbBytes, 'notes')) {
    const rawFlds = String(row[6] || '');
    const fields = rawFlds.split('\x1f'); // Anki uses 0x1F unit separator
    const front = fields[0] ? stripHtml(fields[0]).trim() : '';
    const back = fields[1] ? stripHtml(fields[1]).trim() : '';
    const tags = String(row[5] || '')
      .split(' ')
      .map((t) => t.trim())
      .filter(Boolean);

    if (front) {
      cards.push({
        id: crypto.randomUUID(),
        deckId: targetDeckId,
        type: /** @type {CardType} */ ('basic'),
        front,
        back: back || front,
        tags,
        fsrs: createNewCardFSRS(),
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
    }
  }

  return cards;
}

/** @param {string} html */
function stripHtml(html) {
  return html.replace(/<br\s*[/]?>/gi, '\n').replace(/<[^>]+>/g, '');
}

/**
 * Computes study statistics: reviews by day, forecast, retention, hardest cards.
 * @param {Flashcard[]} cards
 * @returns {{ dueCount: number, newCount: number, learningCount: number, totalCount: number, hardestCards: Flashcard[] }}
 */
export function computeDeckStudyCounts(cards) {
  const now = Date.now();
  let dueCount = 0;
  let newCount = 0;
  let learningCount = 0;

  for (const fsrs of cards.flatMap((c) => cardSides(c).map((side) => getSchedule(c, side)))) {
    if (fsrs.state === 'new') {
      newCount++;
    } else if (fsrs.state === 'learning' || fsrs.state === 'relearning') {
      learningCount++;
    } else if (fsrs.due <= now) {
      dueCount++;
    }
  }

  const hardestCards = [...cards]
    .filter((c) => c.fsrs.reps > 0)
    .sort((a, b) => b.fsrs.difficulty - a.fsrs.difficulty || b.fsrs.lapses - a.fsrs.lapses)
    .slice(0, 5);

  return {
    dueCount,
    newCount,
    learningCount,
    totalCount: cards.length,
    hardestCards,
  };
}
