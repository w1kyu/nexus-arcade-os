// @ts-check
import { createDiffViewer } from '../../ui/diff.js';
import { readAnyText } from '../../ui/document.js';
import { h, icon } from '../../ui/dom.js';
import { resolvePath } from '../../ui/paths.js';
import './styles.css';

/** @type {import('../../kernel/types').AppModule['mount']} */
export async function mount(container, ctx, args = {}) {
  const t = (/** @type {string} */ k, /** @type {Record<string, unknown>} */ v = {}) => ctx.i18n.t(k, v);
  let oldText = 'function hello() {\n  console.log("Hello World");\n}\n';
  let newText = 'function hello(name = "World") {\n  console.log(`Hello ${name}!`);\n}\n';

  const root = h('div', { class: 'nx-diff-app' });

  // Inputs Bar
  const bar = h('div', { class: 'nx-diff-inputs-bar' });

  // File A
  const slotA = h('div', { class: 'nx-diff-input-slot' });
  const labelA = h('label', {}, t('labels.original'));
  const inputA = h('input', { type: 'text', placeholder: t('labels.path'), value: 'original.js' });
  const btnFileA = h(
    'button',
    { class: 'nx-btn is-sm is-ghost', title: t('labels.openVfs') },
    icon('folder', { size: 14 }),
  );
  const btnPasteA = h(
    'button',
    { class: 'nx-btn is-sm is-ghost', title: t('labels.paste') },
    icon('clipboard', { size: 14 }),
  );
  slotA.append(labelA, inputA, btnFileA, btnPasteA);

  // Swap button
  const swapBtn = h(
    'button',
    { class: 'nx-btn is-sm is-ghost', title: t('labels.swap') },
    icon('arrow-left', { size: 14 }),
    icon('arrow-right', { size: 14 }),
  );

  // File B
  const slotB = h('div', { class: 'nx-diff-input-slot' });
  const labelB = h('label', {}, t('labels.modified'));
  const inputB = h('input', { type: 'text', placeholder: t('labels.path'), value: 'modified.js' });
  const btnFileB = h(
    'button',
    { class: 'nx-btn is-sm is-ghost', title: t('labels.openVfs') },
    icon('folder', { size: 14 }),
  );
  const btnPasteB = h(
    'button',
    { class: 'nx-btn is-sm is-ghost', title: t('labels.paste') },
    icon('clipboard', { size: 14 }),
  );
  slotB.append(labelB, inputB, btnFileB, btnPasteB);

  bar.append(slotA, swapBtn, slotB);

  // Diff Viewer Body
  const body = h('div', { class: 'nx-diff-body' });
  const name = (/** @type {HTMLInputElement} */ input) => input.value.split('/').pop() || undefined;
  const diffViewer = createDiffViewer({
    oldText,
    newText,
    oldTitle: name(inputA),
    newTitle: name(inputB),
    locale: ctx.i18n.locale,
  });
  body.append(diffViewer.root);

  root.append(bar, body);
  container.append(root);

  function show() {
    diffViewer.setValues(oldText, newText, name(inputA), name(inputB));
    ctx.window?.stateChanged();
  }

  /** Shows a file on one side. @param {'A' | 'B'} side @param {string} path */
  async function load(side, path) {
    const input = side === 'A' ? inputA : inputB;
    try {
      const text = await readAnyText(
        /** @type {Blob} */ (await ctx.fs.readFile(resolvePath(path, ctx.fs.home, ctx.fs.home), { as: 'blob' })),
      );
      if (side === 'A') oldText = text;
      else newText = text;
      input.value = path;
      show();
    } catch (error) {
      ctx.log.warn('Could not read the file', error);
      ctx.notify({ title: t('messages.fileError', { name: path }) });
    }
  }

  /** @param {'A' | 'B'} side */
  async function pick(side) {
    const path = await ctx.dialog.openFile();
    if (typeof path === 'string') await load(side, path);
  }
  btnFileA.addEventListener('click', () => pick('A'));
  btnFileB.addEventListener('click', () => pick('B'));
  inputA.addEventListener('change', () => inputA.value.trim() && load('A', inputA.value.trim()));
  inputB.addEventListener('change', () => inputB.value.trim() && load('B', inputB.value.trim()));

  btnPasteA.addEventListener('click', async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        oldText = text;
        inputA.value = t('labels.pasted');
        show();
      }
    } catch {
      // ignore
    }
  });

  btnPasteB.addEventListener('click', async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        newText = text;
        inputB.value = t('labels.pasted');
        show();
      }
    } catch {
      // ignore
    }
  });

  swapBtn.addEventListener('click', () => {
    const tempT = oldText;
    oldText = newText;
    newText = tempT;

    const tempVal = inputA.value;
    inputA.value = inputB.value;
    inputB.value = tempVal;

    show();
  });

  // Check intent or launch parameters
  const files = /** @type {{ fileA?: string, fileB?: string }} */ (args.intent?.data ?? args);
  const restored = /** @type {any} */ (args.restoredState);
  if (restored) {
    ({ oldText, newText } = restored);
    inputA.value = restored.nameA;
    inputB.value = restored.nameB;
    show();
  } else {
    if (files.fileA) void load('A', files.fileA);
    if (files.fileB) void load('B', files.fileB);
  }

  return {
    // Pasted text is in no file: the session keeps it.
    saveState: () => ({ oldText, newText, nameA: inputA.value, nameB: inputB.value }),
    unmount: () => root.remove(),
  };
}

export const commands = {
  'diff.open': (ctx, args) => {
    return ctx.commands?.execute?.('shell.launchApp', { appId: 'nexus.diff', args });
  },
};

export const terminal = {
  diff: async (ctx, io) => {
    const args = io.args || [];
    if (args.length < 2) {
      io.err('Usage: diff <file1> <file2>\n');
      return 1;
    }
    try {
      const fs = /** @type {any} */ (ctx.fs);
      const textA = await fs.readFile(resolvePath(args[0], io.cwd, fs.home), { as: 'text' });
      const textB = await fs.readFile(resolvePath(args[1], io.cwd, fs.home), { as: 'text' });
      const { diffLines } = await import('../../ui/diff.js');
      const { diff, endsDiffer } = diffLines(textA, textB);
      // Colours only on the screen: in a file or a pipe they are part of the text.
      const line = (/** @type {number} */ colour, /** @type {string} */ text) =>
        io.out(io.tty ? `\x1b[${colour}m${text}\x1b[0m\n` : `${text}\n`);
      for (const item of diff) {
        if (item.type === 'delete') line(31, `-${item.aItem}`);
        else if (item.type === 'insert') line(32, `+${item.bItem}`);
        else io.out(` ${item.aItem}\n`);
      }
      if (endsDiffer) io.out('\\ Line ends differ\n');
      return endsDiffer || diff.some((item) => item.type !== 'equal') ? 1 : 0; // as in Unix: `diff a b && echo same`
    } catch (err) {
      io.err(`diff: ${String(err.message || err)}\n`);
      return 2;
    }
  },
};
