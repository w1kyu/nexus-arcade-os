// @ts-check
// Nexus Flashcards: decks & subdecks, Markdown + KaTeX math, cloze deletion,
// FSRS spaced repetition, keyboard-only study, CSV & Anki .apkg import.
import { formatLocalDate } from '../../ui/dates.js';
import { button, h, replace } from '../../ui/dom.js';
import { createAppFrame } from '../../ui/frame/app-frame.js';
import { renderMarkdownInto } from '../../ui/markdown.js';
import { openModal } from '../../ui/overlay.js';
import { changedFields, updateRecord } from '../../ui/record-form.js';
import { createNewCardFSRS, nextIntervalDays, scheduleCard } from './fsrs.js';
import {
  cardSides,
  computeDeckStudyCounts,
  exportCardsToCSV,
  getSchedule,
  importAnkiApkg,
  parseCardsCSV,
  renderClozeBack,
  renderClozeFront,
  setSchedule,
} from './model.js';
import './styles.css';

/** @typedef {import('./model.js').Deck} Deck */
/** @typedef {import('./model.js').Flashcard} Flashcard */
/** @typedef {import('./model.js').CardType} CardType */

/**
 * Terminal command handler: `flashcards [study | stats | decks]`.
 * @type {Record<string, (ctx: import('../../kernel/types').HeadlessContext, io: import('../../kernel/types').TerminalIo) => Promise<number>>}
 */
export const terminal = {
  async flashcards(ctx, io) {
    const decksCol = /** @type {import('../../kernel/types').Collection<Deck>} */ (ctx.storage.collection('decks'));
    const cardsCol = /** @type {import('../../kernel/types').Collection<Flashcard>} */ (
      ctx.storage.collection('cards')
    );

    const decks = await decksCol.all();
    const cards = await cardsCol.all();
    const sub = io.args[0] ?? 'decks';

    if (sub === 'decks' || sub === 'stats') {
      io.out(`${ctx.i18n.t('cli.title', { count: decks.length })}\n`);
      for (const d of decks) {
        const deckCards = cards.filter((c) => c.deckId === d.id);
        const counts = computeDeckStudyCounts(deckCards);
        io.out(
          `${ctx.i18n.t('cli.line', { name: d.name, due: counts.dueCount, learning: counts.learningCount, fresh: counts.newCount, total: counts.totalCount })}\n`,
        );
      }
      return 0;
    }

    if (sub === 'study') {
      await commands['flashcards.study'](ctx);
      io.out(`${ctx.i18n.t('cli.started')}\n`);
      return 0;
    }

    io.err('Usage: flashcards [study | stats | decks]\n');
    return 1;
  },
};

/** @type {import('../../kernel/types').AppModule['commands']} */
export const commands = {
  'flashcards.study': (ctx) =>
    ctx.commands.execute('shell.launchApp', {
      appId: 'nexus.flashcards',
      // An intent also reaches a window that is already open.
      args: { intent: { action: 'open', type: 'application/x-nexus-flashcards', data: { action: 'study' } } },
    }),
  /** Adds cards to the deck with this name, or to a new one. */
  'flashcards.create': async (ctx, args) => {
    const { deck: name, cards } = /** @type {{ deck: string, cards: { front: string, back: string }[] }} */ (args);
    const decksCol = /** @type {import('../../kernel/types').Collection<Deck>} */ (ctx.storage.collection('decks'));
    let deck = (await decksCol.all()).find((d) => d.name.toLowerCase() === name.toLowerCase());
    if (!deck) await decksCol.put((deck = newDeck(name)));
    const now = Date.now();
    for (const { front, back } of cards) {
      await ctx.storage.collection('cards').put({
        id: crypto.randomUUID(),
        deckId: deck.id,
        type: 'basic',
        front,
        back,
        tags: [],
        fsrs: createNewCardFSRS(),
        createdAt: now,
        updatedAt: now,
      });
    }
    ctx.events.emit('flashcards:added', {});
  },
};

/** @param {string} name @returns {Deck} */
const newDeck = (name) => ({ id: crypto.randomUUID(), name, color: 'cyan', createdAt: Date.now() });

const TYPE_KEYS = { basic: 'typeBasic', reversed: 'typeReversed', cloze: 'typeCloze', type_answer: 'typeAnswer' };

/**
 * Mounts the Flashcards window.
 * @param {HTMLElement} container
 * @param {import('../../kernel/types').AppContext} ctx
 * @param {import('../../kernel/types').LaunchArgs} args
 */
export async function mount(container, ctx, args = {}) {
  const t = (/** @type {string} */ k, /** @type {Record<string, unknown>} */ v) => ctx.i18n.t(k, v);
  const decksCol = /** @type {import('../../kernel/types').Collection<Deck>} */ (ctx.storage.collection('decks'));
  const cardsCol = /** @type {import('../../kernel/types').Collection<Flashcard>} */ (ctx.storage.collection('cards'));

  /** @type {Deck[]} */
  let decks = [];
  /** @type {Flashcard[]} */
  let cards = [];
  /** @type {string} */
  let selectedDeckId = '';

  // Study session state
  let isStudying = false;
  /** @type {{ card: Flashcard, side: number }[]} */
  let studyQueue = [];
  let currentCardIndex = 0;
  let isFlipped = false;
  let typedAnswer = '';
  /** @type {{ card: Flashcard, side: number, prevFSRS: import('./fsrs.js').FSRSCardData } | null} */
  let lastUndo = null;

  /**
   * How many new cards and reviews were rated today, for the daily limits. Every window counts in this record.
   * @typedef {{ date: string, new: number, review: number }} Studied
   * @param {Studied | undefined} saved @returns {Studied}
   */
  function today(saved) {
    const date = formatLocalDate();
    return saved?.date === date ? saved : { date, new: 0, review: 0 };
  }

  /** @param {import('./fsrs.js').CardState} state  before the rating @param {1 | -1} by */
  function countStudied(state, by) {
    if (state !== 'new' && state !== 'review') return; // learning steps have no limit
    void ctx.storage.kv.update('studied', (saved) => {
      const count = today(saved);
      return { ...count, [state]: Math.max(0, count[state] + by) };
    });
  }

  async function loadData() {
    decks = await decksCol.all();
    cards = await cardsCol.all();

    if (!decks.length) {
      await addDeck('Informatik::Betriebssysteme');
    }
    const lastDeck = /** @type {{ selectedDeckId?: string } | undefined} */ (args.restoredState)?.selectedDeckId;
    selectedDeckId = (decks.find((d) => d.id === lastDeck) ?? decks[0]).id;

    // The samples come once: a person who deletes them does not want them back.
    const samplesAdded = await ctx.storage.kv.get('samplesAdded', false);
    if (!samplesAdded) await ctx.storage.kv.set('samplesAdded', true);
    if (!samplesAdded && !cards.length) {
      const seeded = [
        {
          id: crypto.randomUUID(),
          deckId: selectedDeckId,
          type: /** @type {const} */ ('basic'),
          front: 'What is **virtual memory**?',
          back: 'An abstraction providing each process with its own contiguous address space, isolated via page tables.',
          tags: ['os', 'memory'],
          fsrs: createNewCardFSRS(),
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
        {
          id: crypto.randomUUID(),
          deckId: selectedDeckId,
          type: /** @type {const} */ ('cloze'),
          front: 'In paging, the MMU translates a {{c1::virtual address}} into a {{c1::physical address}}.',
          back: '',
          tags: ['os', 'mmu'],
          fsrs: createNewCardFSRS(),
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
        {
          id: crypto.randomUUID(),
          deckId: selectedDeckId,
          type: /** @type {const} */ ('basic'),
          front: "State **Amdahl's Law** for parallel speedup:",
          back: '$$S = \\frac{1}{(1 - p) + \\frac{p}{s}}$$\n\nWhere $p$ is the parallel fraction and $s$ is the speedup of that part.',
          tags: ['concurrency', 'math'],
          fsrs: createNewCardFSRS(),
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
      ];
      for (const c of seeded) await cardsCol.put(c);
      cards = seeded;
    }
  }

  const root = h('div', { class: 'nx-fc' });
  // App frame (phase 14.5): the deck list becomes a sheet in narrow windows and on phones.
  const frame = createAppFrame({
    label: ctx.i18n.t('appTitle'),
    locale: () => ctx.i18n.locale,
    sidebar: h('div'),
    content: h('div'),
    bare: true,
  });
  container.replaceChildren(root);

  function render() {
    replace(root);

    // 1. Sidebar with decks
    const sidebar = h('aside', { class: 'nx-fc-sidebar' });
    const sbHeader = h(
      'div',
      { class: 'nx-fc-sidebar-header' },
      h('strong', { text: t('decks') }),
      button({
        icon: 'plus',
        label: t('newDeck'),
        onClick: () => promptNewDeck(),
      }),
    );
    const deckList = h('div', { class: 'nx-fc-deck-list' });

    for (const d of decks) {
      const deckCards = cards.filter((c) => c.deckId === d.id);
      const counts = computeDeckStudyCounts(deckCards);
      const isSel = d.id === selectedDeckId;

      const item = h(
        'div',
        {
          class: `nx-fc-deck-item${isSel ? ' is-selected' : ''}`,
          onclick: () => {
            selectedDeckId = d.id;
            isStudying = false;
            render();
          },
        },
        h('span', { style: { fontWeight: '600', fontSize: '13px' }, text: d.name }),
        h(
          'div',
          { class: 'nx-fc-counts-pill' },
          h('span', { class: 'nx-fc-pill-due', text: String(counts.dueCount) }),
          h('span', { class: 'nx-fc-pill-learn', text: String(counts.learningCount) }),
          h('span', { class: 'nx-fc-pill-new', text: String(counts.newCount) }),
        ),
      );
      deckList.append(item);
    }
    sidebar.append(sbHeader, deckList);

    // 2. Main content: study mode OR deck manager
    const main = h('main', { class: 'nx-fc-main' });

    if (isStudying && studyQueue.length > 0 && currentCardIndex < studyQueue.length) {
      renderStudySession(main);
    } else {
      renderDeckManager(main);
    }

    frame.setSidebar(sidebar);
    frame.setContent(main);
    root.append(frame.root);
    /** @type {HTMLElement | null} */ (root.querySelector('.nx-fc-study-box .nx-input'))?.focus();
  }

  function renderDeckManager(main) {
    const curDeck = decks.find((d) => d.id === selectedDeckId) || decks[0];
    const deckCards = cards.filter((c) => c.deckId === curDeck.id);
    const counts = computeDeckStudyCounts(deckCards);

    const toolbar = h(
      'div',
      { class: 'nx-fc-toolbar' },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
        h('strong', { text: curDeck.name }),
        h('span', {
          class: 'nx-grades-badge is-passed',
          text: t('cardCount', { count: deckCards.length, due: counts.dueCount }),
        }),
      ),
      h(
        'div',
        { style: { display: 'flex', flexWrap: 'wrap', gap: '8px' } },
        button({
          label: t('studyNow'),
          icon: 'play',
          variant: 'primary',
          onClick: () => startStudySession(false),
        }),
        button({
          label: t('newCard'),
          icon: 'plus',
          onClick: () => promptEditCard(),
        }),
        button({
          label: t('importAnki'),
          icon: 'upload',
          onClick: () => promptImportAnki(),
        }),
        button({
          label: t('exportCSV'),
          icon: 'download',
          onClick: () => {
            const csv = exportCardsToCSV(deckCards);
            ctx.fs.downloadBlob(new Blob([csv], { type: 'text/csv' }), `${curDeck.name.replace(/::/g, '_')}.csv`);
          },
        }),
        button({
          icon: 'trash',
          title: t('deleteDeck'),
          onClick: () => void deleteDeck(curDeck),
        }),
      ),
    );

    const content = h('div', { class: 'nx-fc-content' });

    // Table of cards in current deck
    const table = h('table', { class: 'nx-grades-module-table' });
    const thead = h(
      'thead',
      {},
      h(
        'tr',
        {},
        h('th', { text: t('cardType') }),
        h('th', { text: t('front') }),
        h('th', { text: t('interval') }),
        h('th', { text: '' }),
      ),
    );
    const tbody = h('tbody');

    for (const card of deckCards) {
      const row = h(
        'tr',
        { class: 'nx-grades-module-row' },
        h('td', {}, h('span', { class: 'nx-grades-badge is-planned', text: t(TYPE_KEYS[card.type]) })),
        h('td', {
          style: { maxWidth: '360px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
          text: card.front.replace(/(\*\*|`)(.+?)\1/g, '$2'), // one line of plain text
        }),
        h('td', { text: card.fsrs.stability ? `${card.fsrs.stability}d` : t('newCount') }),
        h(
          'td',
          { style: { textAlign: 'right' } },
          button({
            icon: 'edit',
            title: ctx.i18n.t('editCard'),
            onClick: () => promptEditCard(card),
          }),
        ),
      );
      tbody.append(row);
    }
    table.append(thead, tbody);
    content.append(table);

    main.append(toolbar, content);
  }

  async function startStudySession(cram = false) {
    const count = today(await ctx.storage.kv.get('studied'));
    const curDeck = decks.find((d) => d.id === selectedDeckId) || decks[0];
    const deckCards = cards.filter((c) => c.deckId === curDeck.id);
    const now = Date.now();

    studyQueue = deckCards.flatMap((card) => cardSides(card).map((side) => ({ card, side })));
    let isLimited = false;
    if (!cram) {
      const left = {
        new: Number(ctx.settings.get('dailyNewLimit')) - count.new,
        review: Number(ctx.settings.get('dailyReviewLimit')) - count.review,
      };
      studyQueue = studyQueue.filter(({ card, side }) => {
        const { state, due } = getSchedule(card, side);
        if (state !== 'new' && due > now) return false;
        if (state !== 'new' && state !== 'review') return true; // learning steps have no limit
        if (left[state]-- > 0) return true;
        isLimited = true;
        return false;
      });
    }

    if (!studyQueue.length) {
      ctx.notify({ title: t('appTitle'), body: t(isLimited ? 'limitReached' : 'noCardsDue') });
      return;
    }

    currentCardIndex = 0;
    isFlipped = false;
    typedAnswer = '';
    isStudying = true;
    render();
  }

  function renderStudySession(main) {
    const { card, side } = studyQueue[currentCardIndex];
    const progressText = `${currentCardIndex + 1} / ${studyQueue.length}`;

    const toolbar = h(
      'div',
      { class: 'nx-fc-toolbar' },
      h('strong', { text: `${t('study')}: ${progressText}` }),
      h(
        'div',
        { style: { display: 'flex', flexWrap: 'wrap', gap: '8px' } },
        lastUndo
          ? button({
              label: t('undo'),
              icon: 'undo',
              onClick: () => {
                if (lastUndo) {
                  setSchedule(lastUndo.card, lastUndo.side, lastUndo.prevFSRS);
                  countStudied(lastUndo.prevFSRS.state, -1);
                  void saveSchedule(lastUndo.card, lastUndo.side);
                  currentCardIndex = Math.max(0, currentCardIndex - 1);
                  typedAnswer = '';
                  lastUndo = null;
                  render();
                }
              },
            })
          : null,
        button({
          label: t('close'),
          icon: 'close',
          onClick: () => {
            isStudying = false;
            render();
          },
        }),
      ),
    );

    const studyBox = h('div', { class: 'nx-fc-study-box' });

    // Card face container
    const cardContainer = h('div', {
      class: 'nx-fc-card-container',
      onclick: () => {
        if (!isFlipped) {
          isFlipped = true;
          render();
        }
      },
    });

    const frontFace = h('div', { class: 'nx-fc-card-face nx-markdown' });
    const isTurned = card.type === 'reversed' && side === 2;
    const frontText = card.type === 'cloze' ? renderClozeFront(card.front, side) : isTurned ? card.back : card.front;
    void renderMarkdownInto(frontFace, frontText);
    cardContainer.append(frontFace);

    if (isFlipped) {
      cardContainer.append(h('div', { class: 'nx-fc-divider' }));
      const backFace = h('div', { class: 'nx-fc-card-face nx-markdown' });
      const backText = card.type === 'cloze' ? renderClozeBack(card.front, side) : isTurned ? card.front : card.back;
      void renderMarkdownInto(backFace, backText);
      cardContainer.append(backFace);
    }

    studyBox.append(cardContainer);

    // Rating buttons bar if flipped
    if (isFlipped) {
      if (typedAnswer) {
        const plain = (/** @type {string} */ s) => s.trim().toLowerCase();
        const isCorrect = plain(typedAnswer) === plain(card.answer ?? card.back);
        const verdict = isCorrect ? t('answerCorrect') : `${t('answerIncorrect')}: ${typedAnswer}`;
        studyBox.append(h('strong', { role: 'status', text: verdict }));
      }
      const ratingBar = h('div', { class: 'nx-fc-rating-bar' });

      for (let r = 1; r <= 4; r++) {
        const rating = /** @type {import('./fsrs.js').Rating} */ (r);
        const previewNext = scheduleCard(getSchedule(card, side), rating);
        const labelKey = rating === 1 ? 'again' : rating === 2 ? 'hard' : rating === 3 ? 'good' : 'easy';
        const ivl = nextIntervalDays(previewNext.stability);

        const btn = h(
          'button',
          {
            class: `nx-fc-rating nx-fc-rating-${r}`,
            type: 'button',
            onclick: () => handleCardRating(rating),
          },
          h('span', { text: t(labelKey) }),
          h('span', { style: { fontSize: '11px', opacity: '0.8' }, text: `${ivl}d` }),
        );
        ratingBar.append(btn);
      }
      studyBox.append(ratingBar);
    } else if (card.type === 'type_answer') {
      const input = h('input', { class: 'nx-input', placeholder: t('yourAnswer'), 'aria-label': t('yourAnswer') });
      const check = () => {
        typedAnswer = input.value.trim();
        isFlipped = true;
        render();
      };
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.isComposing) check();
      });
      studyBox.append(input, button({ label: t('checkAnswer'), variant: 'primary', onClick: check }));
    } else {
      studyBox.append(
        button({
          label: t('flipCard'),
          variant: 'primary',
          onClick: () => {
            isFlipped = true;
            render();
          },
        }),
      );
    }

    const content = h('div', { class: 'nx-fc-content' }, studyBox);
    main.append(toolbar, content);
  }

  /**
   * Stores only the schedule of one side: another window can have changed the card. A deleted card stays deleted.
   * @param {Flashcard} card
   * @param {number} side
   */
  async function saveSchedule(card, side) {
    try {
      await cardsCol.update(card.id, (stored) => {
        const next = { ...stored, updatedAt: Date.now() };
        setSchedule(next, side, getSchedule(card, side));
        return next;
      });
    } catch (error) {
      if (await cardsCol.get(card.id)) throw error;
    }
  }

  async function handleCardRating(/** @type {import('./fsrs.js').Rating} */ rating) {
    if (!isFlipped) return; // a second click before the next card is drawn
    const { card, side } = studyQueue[currentCardIndex];
    const prevFSRS = getSchedule(card, side);
    lastUndo = { card, side, prevFSRS };

    setSchedule(card, side, scheduleCard(prevFSRS, rating));
    countStudied(prevFSRS.state, 1);
    card.updatedAt = Date.now();

    // Before the save: a second quick key press must not rate the same card again.
    currentCardIndex++;
    isFlipped = false;
    typedAnswer = '';
    if (currentCardIndex >= studyQueue.length) isStudying = false;
    await saveSchedule(card, side);
    if (!isStudying) ctx.notify({ title: t('appTitle'), body: t('sessionComplete') });
    render();
  }

  // Keyboard shortcut for study: Space to flip, 1-4 to rate
  ctx.shortcuts?.register('Space', () => {
    if (isStudying && !isFlipped) {
      isFlipped = true;
      render();
    }
  });
  for (let r = 1; r <= 4; r++) {
    const rating = /** @type {import('./fsrs.js').Rating} */ (r);
    ctx.shortcuts?.register(String(r), () => {
      if (isStudying) void handleCardRating(rating);
    });
  }

  async function promptNewDeck() {
    const name = await ctx.dialog.prompt(t('deckName'), ctx.i18n.t('deckExample'));
    if (name?.trim()) {
      await addDeck(name.trim());
      render();
    }
  }

  /** @param {string} name */
  async function addDeck(name) {
    const d = newDeck(name);
    await decksCol.put(d);
    decks.push(d);
    selectedDeckId = d.id;
  }

  /** @param {Deck} deck */
  async function deleteDeck(deck) {
    if (!(await ctx.dialog.confirm(t('confirmDelete')))) return;
    for (const c of cards.filter((c) => c.deckId === deck.id)) await cardsCol.delete(c.id);
    await decksCol.delete(deck.id);
    cards = cards.filter((c) => c.deckId !== deck.id);
    decks = decks.filter((d) => d.id !== deck.id);
    lastUndo = null; // an undo would store its card again
    if (decks.length) selectedDeckId = decks[0].id;
    else await addDeck(t('newDeck')); // new cards need a deck
    render();
  }

  /** Imports an .apkg or .csv file from the VFS into a new deck. @param {string} path */
  async function openCards(path) {
    const file = path.split('/').pop() ?? '';
    const name = file.replace(/\.\w+$/, '');
    try {
      const imported = /\.apkg$/i.test(file)
        ? await importAnkiApkg(new Uint8Array(await (await ctx.fs.readFile(path, { as: 'blob' })).arrayBuffer()), '')
        : parseCardsCSV(await ctx.fs.readText(path), '');
      if (!imported.length) throw new Error('No cards in the file');
      await addDeck(name);
      for (const c of imported) {
        c.deckId = selectedDeckId;
        await cardsCol.put(c);
        cards.push(c);
      }
      ctx.notify({ title: t('appTitle'), body: t('importedCards', { count: imported.length, name }) });
    } catch (error) {
      ctx.log.warn('Could not import the file', error);
      void ctx.dialog.alert(t('openFailed', { name: file }));
    }
    render();
  }

  async function promptEditCard(/** @type {Flashcard | undefined} */ existing) {
    const frontArea = h('textarea', {
      class: 'nx-input',
      rows: '4',
      text: existing?.front || '',
      placeholder: t('frontPlaceholder'),
    });
    const backArea = h('textarea', {
      class: 'nx-input',
      rows: '4',
      text: existing?.back || '',
      placeholder: t('backPlaceholder'),
    });
    const typeSelect = h('select', { class: 'nx-select' });
    typeSelect.append(
      h('option', { value: 'basic', text: t('typeBasic'), selected: existing?.type === 'basic' }),
      h('option', { value: 'reversed', text: t('typeReversed'), selected: existing?.type === 'reversed' }),
      h('option', { value: 'cloze', text: t('typeCloze'), selected: existing?.type === 'cloze' }),
      h('option', { value: 'type_answer', text: t('typeAnswer'), selected: existing?.type === 'type_answer' }),
    );

    const form = h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
      h('label', {}, t('cardType'), typeSelect),
      h('label', {}, t('front'), frontArea),
      h('label', {}, t('back'), backArea),
    );

    const read = () => ({
      type: /** @type {any} */ (typeSelect.value),
      front: frontArea.value.trim(),
      back: backArea.value.trim(),
      updatedAt: Date.now(),
    });
    const opened = read();
    await openModal({
      title: existing ? t('editCard') : t('newCard'),
      body: form,
      actions: [
        ...(existing
          ? [
              {
                label: t('delete'),
                value: false,
                variant: /** @type {const} */ ('danger'),
                accept: async () => {
                  if (!(await ctx.dialog.confirm(t('confirmDeleteCard')))) return false;
                  await cardsCol.delete(existing.id);
                  cards = cards.filter((c) => c.id !== existing.id);
                  if (lastUndo?.card.id === existing.id) lastUndo = null; // an undo would store the card again
                  render();
                  return true;
                },
              },
            ]
          : []),
        { label: t('cancel'), value: false },
        {
          label: t('save'),
          value: true,
          variant: 'primary',
          accept: async () => {
            const fields = read();
            if (!fields.front) return false;
            const item = existing
              ? await updateRecord(ctx, cardsCol, existing.id, changedFields(opened, fields))
              : await cardsCol.put({
                  id: crypto.randomUUID(),
                  deckId: selectedDeckId,
                  tags: [],
                  fsrs: createNewCardFSRS(),
                  createdAt: Date.now(),
                  ...fields,
                });
            if (!item) return false;
            const idx = cards.findIndex((c) => c.id === item.id);
            if (idx === -1) cards.push(item);
            else cards[idx] = item;
            render();
            return true;
          },
        },
      ],
    });
  }

  async function promptImportAnki() {
    const input = h('input', { type: 'file', accept: '.apkg' });
    input.click();
    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      if (!file) return;
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const imported = await importAnkiApkg(bytes, selectedDeckId);
        for (const c of imported) {
          await cardsCol.put(c);
          cards.push(c);
        }
        ctx.notify({ title: t('appTitle'), body: t('importedAnki', { count: imported.length }) });
        render();
      } catch (err) {
        ctx.notify({ title: t('importFailed'), body: String(err) });
      }
    });
  }

  await loadData();
  render();

  // The command above adds cards while this window is open. Known ones stay: a study session holds them.
  ctx.events.on('flashcards:added', async () => {
    const [allDecks, allCards] = [await decksCol.all(), await cardsCol.all()];
    decks.push(...allDecks.filter((d) => !decks.some((known) => known.id === d.id)));
    cards.push(...allCards.filter((c) => !cards.some((known) => known.id === c.id)));
    if (!isStudying) render();
  });

  /** @param {import('../../kernel/types').Intent} intent */
  async function onIntent({ path, data }) {
    if (path) await openCards(path);
    else if (/** @type {{ action?: string } | undefined} */ (data)?.action === 'study' && !isStudying) {
      await startStudySession(false);
    }
    const name = /** @type {{ deckName?: string } | undefined} */ (data)?.deckName?.toLowerCase();
    const deck = name && decks.find((d) => [d.name, d.name.split('::').at(-1)].some((n) => n?.toLowerCase() === name));
    if (deck && !isStudying) {
      selectedDeckId = deck.id;
      render();
    }
  }
  if (args.intent && args.restoredState === undefined) await onIntent(args.intent); // not again after a reload

  return {
    onIntent,
    saveState: () => ({ selectedDeckId }),
  };
}
