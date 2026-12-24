// @ts-check
import { escapeHtml, h, icon } from '../../ui/dom.js';
import { baseName, joinPath, parentOf } from '../../ui/paths.js';
import { buildPreviewDocument, TEMPLATES } from './templates.js';
import './styles.css';

/** @type {import('../../kernel/types').AppModule['mount']} */
export async function mount(container, ctx, args) {
  const t = (/** @type {string} */ k, /** @type {Record<string, unknown>} */ v) => ctx.i18n.t(k, v);
  const root = h('div', { class: 'nx-playground-app' });

  const wanted = String(args?.template);
  let templateKey = Object.hasOwn(TEMPLATES, wanted) ? wanted : 'blank';
  const start = args?.restoredState?.code ?? /** @type {any} */ (TEMPLATES)[templateKey];
  let htmlCode = start.html;
  let cssCode = start.css;
  let jsCode = start.js;
  /** The project that was saved last. */
  let projectName = args?.restoredState?.projectName ?? '';
  let layoutMode = 'side-by-side'; // 'side-by-side' | 'stacked' | 'preview-only' | 'editor-only'
  /** @type {ReturnType<typeof setTimeout> | null} */
  let debounceTimer = null;

  // Toolbar
  const toolbar = h('div', { class: 'nx-playground-toolbar' });
  const runBtn = h('button', { class: 'nx-btn is-sm is-primary' }, icon('play', { size: 14 }), t('toolbar.run'));

  // Templates select
  const templateSelect = h('select', { class: 'nx-select', 'aria-label': t('toolbar.templates') });
  for (const [key, item] of Object.entries(TEMPLATES)) {
    templateSelect.append(h('option', { value: key }, item.name[ctx.i18n.locale]));
  }
  templateSelect.value = templateKey;

  // Layout select
  const layoutSelect = h(
    'select',
    { class: 'nx-select', 'aria-label': t('toolbar.layout') },
    h('option', { value: 'side-by-side' }, t('toolbar.sideBySide')),
    h('option', { value: 'stacked' }, t('toolbar.stacked')),
    h('option', { value: 'preview-only' }, t('toolbar.previewOnly')),
    h('option', { value: 'editor-only' }, t('toolbar.editorOnly')),
  );

  const exportBtn = h(
    'button',
    { class: 'nx-btn is-sm is-ghost' },
    icon('download', { size: 14 }),
    t('toolbar.exportHtml'),
  );
  const importBtn = h(
    'button',
    { class: 'nx-btn is-sm is-ghost' },
    icon('upload', { size: 14 }),
    t('toolbar.importHtml'),
  );
  const saveBtn = h('button', { class: 'nx-btn is-sm is-ghost' }, icon('check', { size: 14 }), t('toolbar.save'));
  const shareBtn = h('button', { class: 'nx-btn is-sm is-ghost' }, icon('share', { size: 14 }), t('toolbar.share'));

  const leftToolbar = h(
    'div',
    { style: 'display: flex; flex-wrap: wrap; gap: 6px; align-items: center;' },
    runBtn,
    templateSelect,
    layoutSelect,
  );
  const rightToolbar = h(
    'div',
    { style: 'display: flex; flex-wrap: wrap; gap: 6px; align-items: center;' },
    exportBtn,
    importBtn,
    saveBtn,
    shareBtn,
    ...(ctx.ai?.isAvailable()
      ? [
          h(
            'button',
            {
              class: 'nx-btn is-sm is-ghost',
              title: t('toolbar.askAi'),
              onclick: () => {
                const codeToAssist = jsCode ? `// JavaScript:\n${jsCode}` : htmlCode;
                ctx.commands.execute('shell.launchApp', {
                  appId: 'nexus.assistant',
                  args: { text: codeToAssist },
                });
              },
            },
            icon('sparkles', { size: 14 }),
            t('toolbar.ai'),
          ),
        ]
      : []),
  );
  toolbar.append(leftToolbar, rightToolbar);

  // Body
  const body = h('div', { class: `nx-playground-body ${layoutMode}` });

  // Editors Pane
  const editorsPane = h('div', { class: 'nx-playground-editors' });
  const editorTabs = h('div', { class: 'nx-playground-editor-tabs' });

  const htmlTab = h('button', { class: 'nx-playground-editor-tab active' }, 'HTML');
  const cssTab = h('button', { class: 'nx-playground-editor-tab' }, 'CSS');
  const jsTab = h('button', { class: 'nx-playground-editor-tab' }, 'JavaScript');
  editorTabs.append(htmlTab, cssTab, jsTab);

  // Editors content
  const htmlPanel = h('div', { class: 'nx-playground-editor-panel' });
  const htmlTextarea = h('textarea', {
    class: 'nx-playground-code',
    value: htmlCode,
    spellcheck: 'false',
    'aria-label': t('editors.html'),
  });
  htmlPanel.append(htmlTextarea);

  const cssPanel = h('div', { class: 'nx-playground-editor-panel', hidden: true });
  const cssTextarea = h('textarea', {
    class: 'nx-playground-code',
    value: cssCode,
    spellcheck: 'false',
    'aria-label': t('editors.css'),
  });
  cssPanel.append(cssTextarea);

  const jsPanel = h('div', { class: 'nx-playground-editor-panel', hidden: true });
  const jsTextarea = h('textarea', {
    class: 'nx-playground-code',
    value: jsCode,
    spellcheck: 'false',
    'aria-label': 'JavaScript',
  });
  jsPanel.append(jsTextarea);

  editorsPane.append(editorTabs, htmlPanel, cssPanel, jsPanel);

  function switchEditorTab(/** @type {string} */ lang) {
    htmlTab.classList.toggle('active', lang === 'html');
    cssTab.classList.toggle('active', lang === 'css');
    jsTab.classList.toggle('active', lang === 'js');

    htmlPanel.hidden = lang !== 'html';
    cssPanel.hidden = lang !== 'css';
    jsPanel.hidden = lang !== 'js';
  }

  htmlTab.addEventListener('click', () => switchEditorTab('html'));
  cssTab.addEventListener('click', () => switchEditorTab('css'));
  jsTab.addEventListener('click', () => switchEditorTab('js'));

  // Preview Pane
  const previewPane = h('div', { class: 'nx-playground-preview-container' });
  const iframe = h('iframe', {
    class: 'nx-playground-iframe',
    sandbox: 'allow-scripts',
    title: t('preview'),
  });

  // Console Panel
  const consolePanel = h('div', { class: 'nx-playground-console' });
  const consoleHeader = h(
    'div',
    { class: 'nx-playground-console-header' },
    h('span', {}, t('console.title')),
    h('button', { class: 'nx-btn is-sm is-ghost', style: 'padding: 2px 6px; font-size: 10px;' }, t('console.clear')),
  );
  const consoleLogs = h('div', { class: 'nx-playground-console-logs' });
  const consoleInputBar = h('div', { class: 'nx-playground-console-input-bar' });
  const promptSym = h('span', { class: 'nx-playground-console-prompt' }, '>');
  const consoleInput = h('input', {
    type: 'text',
    class: 'nx-playground-console-field',
    placeholder: t('console.placeholder'),
    spellcheck: 'false',
  });
  consoleInputBar.append(promptSym, consoleInput);
  consolePanel.append(consoleHeader, consoleLogs, consoleInputBar);

  consoleHeader.querySelector('button')?.addEventListener('click', () => {
    consoleLogs.replaceChildren();
  });

  consoleInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && consoleInput.value.trim()) {
      const expr = consoleInput.value.trim();
      addConsoleLine('log', `> ${expr}`);
      iframe.contentWindow?.postMessage({ type: 'EVAL_EXPR', code: expr }, '*');
      consoleInput.value = '';
    }
  });

  previewPane.append(iframe, consolePanel);
  body.append(editorsPane, previewPane);
  root.append(toolbar, body);
  container.append(root);

  function addConsoleLine(/** @type {string} */ level, /** @type {string} */ text) {
    const line = h('div', { class: `nx-console-line ${level}` }, text);
    consoleLogs.append(line);
    consoleLogs.scrollTop = consoleLogs.scrollHeight;
  }

  // Listen to console messages from sandboxed iframe
  const messageHandler = (/** @type {MessageEvent} */ e) => {
    if (e.source === iframe.contentWindow && e.data?.type === 'CONSOLE_LOG') {
      const text = Array.isArray(e.data.args) ? e.data.args.join(' ') : String(e.data.args);
      addConsoleLine(e.data.level || 'log', text);
    }
  };
  window.addEventListener('message', messageHandler, { signal: ctx.signal });

  const code = () => ({ html: htmlTextarea.value, css: cssTextarea.value, js: jsTextarea.value });
  /** The code in the file or the template it came from. */
  let savedCode = args?.restoredState?.savedCode ?? JSON.stringify(code());
  const mayDiscard = async () =>
    JSON.stringify(code()) === savedCode || Boolean(await ctx.dialog.confirm(t('dialog.confirmUnsaved')));

  function showCode(/** @type {{ html: string, css: string, js: string }} */ next) {
    htmlTextarea.value = next.html;
    cssTextarea.value = next.css;
    jsTextarea.value = next.js;
    savedCode = JSON.stringify(code());
    ctx.window?.stateChanged();
    triggerPreview();
  }

  function triggerPreview() {
    htmlCode = htmlTextarea.value;
    cssCode = cssTextarea.value;
    jsCode = jsTextarea.value;

    consoleLogs.replaceChildren();
    const doc = buildPreviewDocument(htmlCode, cssCode, jsCode);
    iframe.src = `data:text/html;charset=utf-8,${encodeURIComponent(doc)}`;
  }

  function scheduleDebouncedPreview() {
    ctx.window?.stateChanged();
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      triggerPreview();
    }, 500);
  }

  htmlTextarea.addEventListener('input', scheduleDebouncedPreview);
  cssTextarea.addEventListener('input', scheduleDebouncedPreview);
  jsTextarea.addEventListener('input', scheduleDebouncedPreview);

  runBtn.addEventListener('click', triggerPreview);

  // Template selection
  templateSelect.addEventListener('change', async () => {
    if (!(await mayDiscard())) {
      templateSelect.value = templateKey;
      return;
    }
    templateKey = templateSelect.value;
    projectName = '';
    showCode(/** @type {any} */ (TEMPLATES)[templateKey]);
  });

  // Layout selection
  layoutSelect.addEventListener('change', () => {
    // @ts-ignore
    layoutMode = layoutSelect.value;
    body.className = `nx-playground-body ${layoutMode}`;
  });

  // Mod+Enter shortcut to run
  const keyHandler = (/** @type {KeyboardEvent} */ e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      triggerPreview();
    }
  };
  root.addEventListener('keydown', keyHandler);

  // Export single HTML
  exportBtn.addEventListener('click', () => {
    const doc =
      `<!DOCTYPE html>\n<html>\n<head>\n  <meta charset="utf-8">\n  <title>Nexus Playground Export</title>\n  <style>\n${cssTextarea.value}\n  </style>\n</head>\n<body>\n${htmlTextarea.value}\n  <script>\n${jsTextarea.value}\n  <` +
      `/script>\n</body>\n</html>`;
    const blob = new Blob([doc], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'playground-export.html';
    a.click();
    ctx.notify({ title: t('messages.exported') });
  });

  // Import HTML
  importBtn.addEventListener('click', async () => {
    if (!(await mayDiscard())) return;
    const path = await ctx.dialog.openFile({ accept: ['.html', '.htm'] });
    if (typeof path !== 'string') return;
    try {
      const content = await ctx.fs.readText(path);
      const all = (/** @type {RegExp} */ re) => [...content.matchAll(re)].map((m) => m[1].trim()).filter(Boolean);
      // A saved project has its CSS and JavaScript in the files next to the page.
      const linked = async (/** @type {RegExp} */ re, /** @type {string} */ file) =>
        re.test(content) ? [await ctx.fs.readText(joinPath(parentOf(path), file))] : [];
      const css = [
        ...(await linked(/<link[^>]*href="style\.css"/i, 'style.css')),
        ...all(/<style[^>]*>([\s\S]*?)<\/style>/gi),
      ];
      const js = [
        ...(await linked(/<script[^>]*src="script\.js"/i, 'script.js')),
        ...all(/<script[^>]*>([\s\S]*?)<\/script>/gi),
      ];
      const page = content
        .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
        .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '');
      const html = (page.match(/<body[^>]*>([\s\S]*?)<\/body>/i)?.[1] ?? page).trim();
      projectName = '';
      showCode({ html, css: css.join('\n'), js: js.join('\n') });
    } catch {
      await ctx.dialog.alert(t('dialog.openFailed', { name: baseName(path) }));
    }
  });

  /** The files of a project. @param {string} name @param {{ html: string, css: string, js: string }} parts */
  const projectFiles = (name, { html, css, js }) => ({
    'index.html': `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>${escapeHtml(name)}</title>
  <link rel="stylesheet" href="style.css">
</head>
<body>
${html}
  <script src="script.js"></${'script'}>
</body>
</html>
`,
    'style.css': css,
    'script.js': js,
  });

  /** True if the project still has the files that this window saved last. @param {string} name @param {string} dir */
  async function isUnchanged(name, dir) {
    if (name !== projectName) return false;
    const saved = Object.entries(projectFiles(name, JSON.parse(savedCode)));
    const same = saved.map(async ([file, text]) => (await ctx.fs.readText(joinPath(dir, file))) === text);
    return (await Promise.all(same).catch(() => [false])).every(Boolean);
  }

  // Save project in VFS
  saveBtn.addEventListener('click', async () => {
    const name = (await ctx.dialog.prompt(t('dialog.projectName'), projectName || 'MyPlayground'))?.trim();
    if (!name) return;
    const dir = joinPath(joinPath(ctx.fs.home, 'Projects'), name);
    try {
      if ((await ctx.fs.exists(dir)) && !(await isUnchanged(name, dir))) {
        if (!(await ctx.dialog.confirm(t('dialog.confirmReplace', { name })))) return;
      }
      const saving = code();
      for (const [file, text] of Object.entries(projectFiles(name, saving))) {
        await ctx.fs.writeFile(joinPath(dir, file), text, { createParents: true });
      }
      projectName = name;
      savedCode = JSON.stringify(saving);
      ctx.window?.stateChanged();
      ctx.notify({ title: t('messages.saved', { path: dir }) });
    } catch {
      await ctx.dialog.alert(t('dialog.saveFailed', { name }));
    }
  });

  // Share URL
  shareBtn.addEventListener('click', async () => {
    const payload = JSON.stringify({ h: htmlTextarea.value, c: cssTextarea.value, j: jsTextarea.value });
    const hash = encodeURIComponent(btoa(unescape(encodeURIComponent(payload))));
    const shareUrl = `${window.location.origin}${window.location.pathname}#playground=${hash}`;
    await navigator.clipboard.writeText(shareUrl);
    ctx.notify({ title: t('messages.copiedUrl') });
  });

  // Initial run
  triggerPreview();

  return {
    canClose: mayDiscard,
    saveState: () => ({ code: code(), savedCode, projectName }),
    unmount: () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      root.remove();
    },
  };
}

export const commands = {
  'playground.open': (ctx, args) => ctx.commands?.execute?.('shell.launchApp', { appId: 'nexus.playground', args }),
  'playground.new': (ctx) => ctx.commands?.execute?.('shell.launchApp', { appId: 'nexus.playground' }),
};

export const terminal = {
  playground: async (ctx, io) => {
    const template = io?.args?.[0];
    await ctx.commands?.execute?.('shell.launchApp', { appId: 'nexus.playground', args: { template } });
    return 0;
  },
};
