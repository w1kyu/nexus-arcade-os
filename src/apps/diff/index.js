// @ts-check
import { createDiffViewer } from '../../ui/diff.js';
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
  const inputA = h('input', { type: 'text', placeholder: 'Path or paste text...', value: 'original.js' });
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
  const inputB = h('input', { type: 'text', placeholder: 'Path or paste text...', value: 'modified.js' });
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
  const diffViewer = createDiffViewer({ oldText, newText });
  body.append(diffViewer.root);

  root.append(bar, body);
  container.append(root);

  // Handle VFS file opens
  btnFileA.addEventListener('click', async () => {
    try {
      const path = await ctx.dialog.openFile();
      if (typeof path === 'string') {
        const content = await ctx.fs.readText(path);
        if (content !== undefined) {
          oldText = content;
          inputA.value = path;
          diffViewer.setValues(oldText, newText);
        }
      }
    } catch (e) {
      ctx.notify({ title: t('messages.fileError', { name: String(e) }) });
    }
  });

  btnFileB.addEventListener('click', async () => {
    try {
      const path = await ctx.dialog.openFile();
      if (typeof path === 'string') {
        const content = await ctx.fs.readText(path);
        if (content !== undefined) {
          newText = content;
          inputB.value = path;
          diffViewer.setValues(oldText, newText);
        }
      }
    } catch (e) {
      ctx.notify({ title: t('messages.fileError', { name: String(e) }) });
    }
  });

  btnPasteA.addEventListener('click', async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        oldText = text;
        inputA.value = '(pasted text)';
        diffViewer.setValues(oldText, newText);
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
        inputB.value = '(pasted text)';
        diffViewer.setValues(oldText, newText);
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

    diffViewer.setValues(oldText, newText);
  });

  // Check intent or launch parameters
  const files = /** @type {{ fileA?: string, fileB?: string } | undefined} */ (args.intent?.data);
  if (files?.fileA) {
    void (async () => {
      try {
        const a = await ctx.fs.readText(files.fileA);
        oldText = a;
        inputA.value = files.fileA;
        if (files.fileB) {
          const b = await ctx.fs.readText(files.fileB);
          newText = b;
          inputB.value = files.fileB;
        }
        diffViewer.setValues(oldText, newText);
      } catch {
        // ignore
      }
    })();
  }

  return () => {
    root.remove();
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
      const { diff } = diffLines(textA, textB);
      for (const item of diff) {
        if (item.type === 'delete') io.out(`\x1b[31m-${item.aItem}\x1b[0m\n`);
        else if (item.type === 'insert') io.out(`\x1b[32m+${item.bItem}\x1b[0m\n`);
        else io.out(` ${item.aItem}\n`);
      }
      return 0;
    } catch (err) {
      io.err(`diff: ${String(err.message || err)}\n`);
      return 1;
    }
  },
};
