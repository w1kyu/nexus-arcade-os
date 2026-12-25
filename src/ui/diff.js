// @ts-check
import { h, icon } from './dom.js';
import './diff.css';

const TEXTS = {
  en: {
    previous: 'Previous change',
    next: 'Next change',
    modeTitle: 'Toggle Split / Inline view',
    split: 'Split',
    inline: 'Inline',
    spaceTitle: 'Ignore whitespace',
    space: 'Ignore WS',
    caseTitle: 'Ignore case',
    case: 'Ignore Case',
    patchTitle: 'Export .patch unified diff',
    patch: 'Export Patch',
    ends: 'Line ends differ',
  },
  de: {
    previous: 'Vorherige Änderung',
    next: 'Nächste Änderung',
    modeTitle: 'Zwischen geteilter und fortlaufender Ansicht wechseln',
    split: 'Geteilt',
    inline: 'Fortlaufend',
    spaceTitle: 'Leerzeichen ignorieren',
    space: 'Ohne Leerzeichen',
    caseTitle: 'Groß-/Kleinschreibung ignorieren',
    case: 'Ohne Groß/Klein',
    patchTitle: 'Als .patch-Datei exportieren',
    patch: 'Patch exportieren',
    ends: 'Zeilenenden sind verschieden',
  },
};

/** Above this many cells the table for an exact comparison is too slow. */
const MAX_CELLS = 1e6;

/**
 * Compares two arrays: what is equal, deleted and inserted, in order.
 * @template T
 * @param {T[]} a
 * @param {T[]} b
 * @param {(x: T) => unknown} [key] items with the same key are equal
 * @returns {{ type: 'equal' | 'delete' | 'insert', aItem?: T, bItem?: T, aIndex?: number, bIndex?: number }[]}
 */
export function diffArrays(a, b, key = (x) => x) {
  const keysA = a.map((x) => key(x));
  const keysB = b.map((x) => key(x));
  /** @type {ReturnType<typeof diffArrays<T>>} */
  const result = [];
  const equal = (/** @type {number} */ i, /** @type {number} */ j) =>
    result.push({ type: 'equal', aItem: a[i], bItem: b[j], aIndex: i, bIndex: j });
  const remove = (/** @type {number} */ i) => result.push({ type: 'delete', aItem: a[i], aIndex: i });
  const insert = (/** @type {number} */ j) => result.push({ type: 'insert', bItem: b[j], bIndex: j });

  /** Compares a[i..n) with b[j..m). @param {number} i @param {number} n @param {number} j @param {number} m */
  function compare(i, n, j, m) {
    while (i < n && j < m && keysA[i] === keysB[j]) equal(i++, j++);
    let same = 0;
    while (i < n - same && j < m - same && keysA[n - same - 1] === keysB[m - same - 1]) same++;
    n -= same;
    m -= same;

    if ((n - i) * (m - j) <= MAX_CELLS) {
      // left[x][y]: the longest common part of what is left from x and y on
      const left = Array.from({ length: n - i + 1 }, () => new Uint32Array(m - j + 1));
      for (let x = n - i - 1; x >= 0; x--) {
        for (let y = m - j - 1; y >= 0; y--) {
          left[x][y] =
            keysA[i + x] === keysB[j + y] ? left[x + 1][y + 1] + 1 : Math.max(left[x + 1][y], left[x][y + 1]);
        }
      }
      const [i0, j0] = [i, j];
      while (i < n || j < m) {
        if (i < n && j < m && keysA[i] === keysB[j]) equal(i++, j++);
        else if (i < n && (j === m || left[i - i0 + 1][j - j0] >= left[i - i0][j - j0 + 1])) remove(i++);
        else insert(j++);
      }
    } else {
      // shortcut: a large part without a line that is unique on both sides counts as replaced, use Myers if that shows
      for (const [x, y] of anchors(keysA, i, n, keysB, j, m)) {
        compare(i, x, j, y);
        equal(x, y);
        i = x + 1;
        j = y + 1;
        if (i === n || j === m) break;
      }
      if ((n - i) * (m - j) <= MAX_CELLS) compare(i, n, j, m);
      else {
        while (i < n) remove(i++);
        while (j < m) insert(j++);
      }
    }
    for (; same > 0; same--) equal(n++, m++);
  }
  compare(0, a.length, 0, b.length);
  return result;
}

/**
 * The items that occur once on each side and are in the same order on both.
 * @param {unknown[]} a @param {number} i @param {number} n
 * @param {unknown[]} b @param {number} j @param {number} m
 * @returns {[number, number][]}
 */
function anchors(a, i, n, b, j, m) {
  const once = (/** @type {unknown[]} */ list, /** @type {number} */ from, /** @type {number} */ to) => {
    const at = new Map();
    for (let k = from; k < to; k++) at.set(list[k], at.has(list[k]) ? -1 : k);
    return at;
  };
  const inB = once(b, j, m);
  /** The longest increasing run: ends[k] is the pair that ends the best run of k + 1. */
  const ends = /** @type {{ x: number, y: number, before?: any }[]} */ ([]);
  for (const [item, x] of once(a, i, n)) {
    const y = inB.get(item) ?? -1;
    if (x < 0 || y < 0) continue;
    let [lo, hi] = [0, ends.length];
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (ends[mid].y < y) lo = mid + 1;
      else hi = mid;
    }
    ends[lo] = { x, y, before: ends[lo - 1] };
  }
  const pairs = /** @type {[number, number][]} */ ([]);
  for (let pair = ends.at(-1); pair; pair = pair.before) pairs.push([pair.x, pair.y]);
  return pairs.reverse();
}

/**
 * Word level diff for two strings.
 * @param {string} a
 * @param {string} b
 */
export function diffWords(a, b) {
  // tokenize words & spaces
  const tokenize = (/** @type {string} */ s) => s.match(/[\p{L}\p{M}\p{N}_]+|[^\p{L}\p{M}\p{N}_\s]+|\s+/gu) || [];
  const wordsA = tokenize(a);
  const wordsB = tokenize(b);
  return diffArrays(wordsA, wordsB);
}

/**
 * Line-level diff with options. A different line end (LF, CRLF, CR) is no change of the line: `endsDiffer` tells it.
 * @param {string} textA
 * @param {string} textB
 * @param {{ ignoreWhitespace?: boolean, ignoreCase?: boolean }} [options]
 */
export function diffLines(textA, textB, options = {}) {
  const linesA = textA.split(/\r\n?|\n/);
  const linesB = textB.split(/\r\n?|\n/);

  const normalize = (/** @type {string} */ s) => {
    let res = s;
    if (options.ignoreWhitespace) res = res.trim().replace(/\s+/g, ' ');
    if (options.ignoreCase) res = res.toLowerCase();
    return res;
  };

  const diff = diffArrays(linesA, linesB, normalize);

  // Count changes
  let added = 0;
  let deleted = 0;
  for (const item of diff) {
    if (item.type === 'insert') added++;
    else if (item.type === 'delete') deleted++;
  }

  const [endsA, endsB] = [textA, textB].map((text) => text.match(/\r\n?|\n/g) ?? []);
  const endsDiffer = diff.some(({ type, aIndex = 0, bIndex = 0 }) => {
    const [a, b] = [endsA[aIndex], endsB[bIndex]];
    return type === 'equal' && a && b && a !== b; // the last line may have no end
  });

  return { diff, linesA, linesB, added, deleted, endsDiffer };
}

/**
 * Generates unified diff patch (.patch).
 * @param {string} filename
 * @param {string} oldText
 * @param {string} newText
 * @param {string} [oldHeader]
 * @param {string} [newHeader]
 */
export function createUnifiedPatch(filename, oldText, newText, oldHeader = 'a/', newHeader = 'b/') {
  // With its line end: a last line without one is not the same line.
  const lines = (/** @type {string} */ text) => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  const [linesA, linesB] = [lines(oldText), lines(newText)];
  const range = (/** @type {string[]} */ { length }) => `${length && 1},${length}`;
  // As git does: without the tab, `patch` ends a name at the first space.
  const name = (/** @type {string} */ path) => (path.includes(' ') ? `${path}\t` : path);
  let patch = `--- ${name(oldHeader + filename)}\n+++ ${name(newHeader + filename)}\n`;
  patch += `@@ -${range(linesA)} +${range(linesB)} @@\n`;
  for (const { type, aItem, bItem } of diffArrays(linesA, linesB)) {
    const line = String(aItem ?? bItem);
    patch += { equal: ' ', delete: '-', insert: '+' }[type] + line;
    if (!line.endsWith('\n')) patch += '\n\\ No newline at end of file\n';
  }
  return patch;
}

/**
 * Puts the first deleted line of a changed block next to the first inserted one, the second next to the second, …
 * @param {ReturnType<typeof diffLines>['diff']} diff
 */
function pairChanges(diff) {
  /** @type {typeof diff} */
  const result = [];
  for (let i = 0; i < diff.length;) {
    let mid = i;
    while (diff[mid]?.type === 'delete') mid++;
    let end = mid;
    while (diff[end]?.type === 'insert') end++;
    if (end === i) result.push(diff[i++]);
    for (let k = 0; i + k < mid || mid + k < end; k++) {
      if (i + k < mid) result.push(diff[i + k]);
      if (mid + k < end) result.push(diff[mid + k]);
    }
    i = Math.max(i, end);
  }
  return result;
}

/**
 * Creates an interactive Diff Viewer component.
 * @param {object} opts
 * @param {string} [opts.oldText]
 * @param {string} [opts.newText]
 * @param {string} [opts.oldTitle]
 * @param {string} [opts.newTitle]
 * @param {'split' | 'inline'} [opts.mode]
 * @param {string} [opts.locale] 'en' | 'de'
 * @param {(patch: string) => void} [opts.onExportPatch]
 */
export function createDiffViewer(opts = {}) {
  const text = opts.locale === 'de' ? TEXTS.de : TEXTS.en;
  let oldText = opts.oldText || '';
  let newText = opts.newText || '';
  let oldTitle = opts.oldTitle || 'file.txt';
  let newTitle = opts.newTitle || 'file.txt';
  let mode = opts.mode || 'split';
  let ignoreWhitespace = false;
  let ignoreCase = false;
  let changeIndices = /** @type {number[]} */ ([]);
  let currentChangeIndex = -1;

  const root = h('div', { class: 'nx-diff-viewer' });

  // Toolbar
  const toolbar = h('div', { class: 'nx-diff-toolbar' });
  const statsEl = h('div', { class: 'nx-diff-stats' });
  const navEl = h('div', { style: 'display: flex; gap: 4px; align-items: center;' });

  const prevBtn = h(
    'button',
    { class: 'nx-btn is-sm is-ghost', title: text.previous },
    icon('chevron-up', { size: 14 }),
  );
  const nextBtn = h('button', { class: 'nx-btn is-sm is-ghost', title: text.next }, icon('chevron-down', { size: 14 }));
  const changeCountEl = h(
    'span',
    { style: 'font-size: 11px; color: var(--text-2); min-width: 48px; text-align: center;' },
    '0/0',
  );
  navEl.append(prevBtn, nextBtn, changeCountEl);

  // View toggles
  const modeLabel = h('span', {}, mode === 'split' ? text.split : text.inline);
  const modeBtn = h(
    'button',
    { class: 'nx-btn is-sm is-ghost', title: text.modeTitle },
    icon('layout-split', { size: 14 }),
    modeLabel,
  );
  modeBtn.addEventListener('click', () => {
    mode = mode === 'split' ? 'inline' : 'split';
    modeLabel.textContent = mode === 'split' ? text.split : text.inline;
    render();
  });

  const wsBtn = h('button', { class: 'nx-btn is-sm is-ghost', title: text.spaceTitle }, text.space);
  wsBtn.addEventListener('click', () => {
    ignoreWhitespace = !ignoreWhitespace;
    wsBtn.classList.toggle('primary', ignoreWhitespace);
    render();
  });

  const caseBtn = h('button', { class: 'nx-btn is-sm is-ghost', title: text.caseTitle }, text.case);
  caseBtn.addEventListener('click', () => {
    ignoreCase = !ignoreCase;
    caseBtn.classList.toggle('primary', ignoreCase);
    render();
  });

  const patchBtn = h(
    'button',
    { class: 'nx-btn is-sm is-ghost', title: text.patchTitle },
    icon('download', { size: 14 }),
    text.patch,
  );
  const exportPatch = () => createUnifiedPatch('', oldText, newText, `a/${oldTitle}`, `b/${newTitle}`);
  patchBtn.addEventListener('click', () => {
    const patch = exportPatch();
    const blob = new Blob([patch], { type: 'text/x-diff;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'changes.patch';
    a.click();
    URL.revokeObjectURL(url);
    opts.onExportPatch?.(patch);
  });

  toolbar.append(statsEl, navEl, modeBtn, wsBtn, caseBtn, patchBtn);

  // Diff Container
  const container = h('div', { class: 'nx-diff-container' });
  root.append(toolbar, container);

  function render() {
    container.replaceChildren();
    const { diff, added, deleted, endsDiffer } = diffLines(oldText, newText, { ignoreWhitespace, ignoreCase });

    statsEl.innerHTML = `<span class="nx-diff-stat-add">+${added}</span> <span class="nx-diff-stat-del">-${deleted}</span>`;
    if (endsDiffer) statsEl.append(h('span', {}, text.ends));

    changeIndices = [];
    currentChangeIndex = -1;

    if (mode === 'split') {
      renderSplit(pairChanges(diff));
    } else {
      renderInline(diff);
    }

    updateNav();
  }

  /** @param {ReturnType<typeof diffLines>['diff']} diff */
  function renderInline(diff) {
    let lineA = 1;
    let lineB = 1;
    let rowIdx = 0;

    for (let k = 0; k < diff.length; k++) {
      const item = diff[k];
      let lineCls = 'nx-diff-line';
      let prefix = ' ';
      let line = '';
      let numText = '';

      if (item.type === 'equal') {
        line = item.aItem ?? '';
        numText = `${lineA++} ${lineB++}`;
      } else if (item.type === 'delete') {
        lineCls += ' nx-diff-deleted';
        prefix = '-';
        line = item.aItem ?? '';
        numText = `${lineA++}   `;
        changeIndices.push(rowIdx);
      } else if (item.type === 'insert') {
        lineCls += ' nx-diff-added';
        prefix = '+';
        line = item.bItem ?? '';
        numText = `   ${lineB++}`;
        changeIndices.push(rowIdx);
      }

      const row = h(
        'div',
        { class: lineCls, 'data-row-index': String(rowIdx) },
        h('span', { class: 'nx-diff-line-num' }, numText),
        h('span', { class: 'nx-diff-line-prefix' }, prefix),
        h('span', { class: 'nx-diff-line-content' }, line),
      );
      container.append(row);
      rowIdx++;
    }
  }

  /** @param {ReturnType<typeof diffLines>['diff']} diff */
  function renderSplit(diff) {
    const splitWrapper = h('div', { class: 'nx-diff-split' });
    const leftSide = h('div', { class: 'nx-diff-split-side' });
    const rightSide = h('div', { class: 'nx-diff-split-side' });
    splitWrapper.append(leftSide, rightSide);
    container.append(splitWrapper);

    let lineA = 1;
    let lineB = 1;
    let rowIdx = 0;

    let idx = 0;
    while (idx < diff.length) {
      const item = diff[idx];
      if (item.type === 'equal') {
        const leftRow = h(
          'div',
          { class: 'nx-diff-line', 'data-row-index': String(rowIdx) },
          h('span', { class: 'nx-diff-line-num' }, String(lineA++)),
          h('span', { class: 'nx-diff-line-prefix' }, ' '),
          h('span', { class: 'nx-diff-line-content' }, item.aItem ?? ''),
        );
        const rightRow = h(
          'div',
          { class: 'nx-diff-line', 'data-row-index': String(rowIdx) },
          h('span', { class: 'nx-diff-line-num' }, String(lineB++)),
          h('span', { class: 'nx-diff-line-prefix' }, ' '),
          h('span', { class: 'nx-diff-line-content' }, item.bItem ?? ''),
        );
        leftSide.append(leftRow);
        rightSide.append(rightRow);
        rowIdx++;
        idx++;
      } else if (item.type === 'delete') {
        // check if next is insert (modification)
        const next = diff[idx + 1];
        if (next && next.type === 'insert') {
          // Word diff highlighting
          const wDiff = diffWords(item.aItem ?? '', next.bItem ?? '');
          const leftContent = h('span', { class: 'nx-diff-line-content' });
          const rightContent = h('span', { class: 'nx-diff-line-content' });

          for (const w of wDiff) {
            if (w.type === 'equal') {
              leftContent.append(document.createTextNode(w.aItem ?? ''));
              rightContent.append(document.createTextNode(w.bItem ?? ''));
            } else if (w.type === 'delete') {
              leftContent.append(h('span', { class: 'nx-diff-word-change' }, w.aItem ?? ''));
            } else if (w.type === 'insert') {
              rightContent.append(h('span', { class: 'nx-diff-word-change' }, w.bItem ?? ''));
            }
          }

          const leftRow = h(
            'div',
            { class: 'nx-diff-line nx-diff-deleted', 'data-row-index': String(rowIdx) },
            h('span', { class: 'nx-diff-line-num' }, String(lineA++)),
            h('span', { class: 'nx-diff-line-prefix' }, '-'),
            leftContent,
          );
          const rightRow = h(
            'div',
            { class: 'nx-diff-line nx-diff-added', 'data-row-index': String(rowIdx) },
            h('span', { class: 'nx-diff-line-num' }, String(lineB++)),
            h('span', { class: 'nx-diff-line-prefix' }, '+'),
            rightContent,
          );
          leftSide.append(leftRow);
          rightSide.append(rightRow);
          changeIndices.push(rowIdx);
          rowIdx++;
          idx += 2;
        } else {
          // pure deletion
          const leftRow = h(
            'div',
            { class: 'nx-diff-line nx-diff-deleted', 'data-row-index': String(rowIdx) },
            h('span', { class: 'nx-diff-line-num' }, String(lineA++)),
            h('span', { class: 'nx-diff-line-prefix' }, '-'),
            h('span', { class: 'nx-diff-line-content' }, item.aItem ?? ''),
          );
          const rightRow = h(
            'div',
            { class: 'nx-diff-line nx-diff-empty', 'data-row-index': String(rowIdx) },
            h('span', { class: 'nx-diff-line-num' }, ''),
            h('span', { class: 'nx-diff-line-prefix' }, ''),
            h('span', { class: 'nx-diff-line-content' }, ''),
          );
          leftSide.append(leftRow);
          rightSide.append(rightRow);
          changeIndices.push(rowIdx);
          rowIdx++;
          idx++;
        }
      } else if (item.type === 'insert') {
        // pure insertion
        const leftRow = h(
          'div',
          { class: 'nx-diff-line nx-diff-empty', 'data-row-index': String(rowIdx) },
          h('span', { class: 'nx-diff-line-num' }, ''),
          h('span', { class: 'nx-diff-line-prefix' }, ''),
          h('span', { class: 'nx-diff-line-content' }, ''),
        );
        const rightRow = h(
          'div',
          { class: 'nx-diff-line nx-diff-added', 'data-row-index': String(rowIdx) },
          h('span', { class: 'nx-diff-line-num' }, String(lineB++)),
          h('span', { class: 'nx-diff-line-prefix' }, '+'),
          h('span', { class: 'nx-diff-line-content' }, item.bItem ?? ''),
        );
        leftSide.append(leftRow);
        rightSide.append(rightRow);
        changeIndices.push(rowIdx);
        rowIdx++;
        idx++;
      }
    }
  }

  function updateNav() {
    changeCountEl.textContent = `${changeIndices.length > 0 ? currentChangeIndex + 1 : 0}/${changeIndices.length}`;
  }

  function jumpToChange(/** @type {number} */ delta) {
    if (changeIndices.length === 0) return;
    if (currentChangeIndex < 0 && delta < 0) currentChangeIndex = 0; // back from the start: the last change
    currentChangeIndex = (currentChangeIndex + delta + changeIndices.length) % changeIndices.length;
    const targetRowIdx = changeIndices[currentChangeIndex];

    const prevActive = container.querySelectorAll('.active-change');
    prevActive.forEach((el) => el.classList.remove('active-change'));

    const rows = container.querySelectorAll(`[data-row-index="${targetRowIdx}"]`);
    rows.forEach((row) => row.classList.add('active-change'));
    if (rows[0]) {
      rows[0].scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
    updateNav();
  }

  prevBtn.addEventListener('click', () => jumpToChange(-1));
  nextBtn.addEventListener('click', () => jumpToChange(1));

  // Initial render
  render();

  return {
    root,
    /** The titles name the files in the patch. @param {string} nextOld @param {string} nextNew @param {string} [nextOldTitle] @param {string} [nextNewTitle] */
    setValues(nextOld, nextNew, nextOldTitle = oldTitle, nextNewTitle = newTitle) {
      oldText = nextOld;
      newText = nextNew;
      oldTitle = nextOldTitle;
      newTitle = nextNewTitle;
      render();
    },
    exportPatch,
  };
}
