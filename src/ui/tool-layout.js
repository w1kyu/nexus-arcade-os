// @ts-check
import { h, icon } from './dom.js';
import { createAppFrame } from './frame/app-frame.js';
import './tool-layout.css';

const TEXTS = {
  en: {
    input: 'Input',
    output: 'Output',
    inputHint: 'Enter input here...',
    outputHint: 'Output will appear here...',
    recent: 'Recent Inputs',
    clearTitle: 'Clear input',
    clear: 'Clear',
    pasteTitle: 'Paste from clipboard',
    paste: 'Paste',
    copyTitle: 'Copy output to clipboard',
    copy: 'Copy',
    copied: 'Copied to clipboard!',
    downloadTitle: 'Download output',
    download: 'Download',
    swapTitle: 'Swap input and output',
    swap: 'Swap',
    layoutTitle: 'Toggle layout (side-by-side / stacked)',
    historyTitle: 'History of recent inputs',
    noHistory: 'No history yet',
    chars: 'chars',
    lines: 'lines',
  },
  de: {
    input: 'Eingabe',
    output: 'Ausgabe',
    inputHint: 'Text hier eingeben…',
    outputHint: 'Hier erscheint die Ausgabe…',
    recent: 'Letzte Eingaben',
    clearTitle: 'Eingabe leeren',
    clear: 'Leeren',
    pasteTitle: 'Aus der Zwischenablage einfügen',
    paste: 'Einfügen',
    copyTitle: 'Ausgabe in die Zwischenablage kopieren',
    copy: 'Kopieren',
    copied: 'In die Zwischenablage kopiert!',
    downloadTitle: 'Ausgabe herunterladen',
    download: 'Herunterladen',
    swapTitle: 'Ausgabe als Eingabe verwenden',
    swap: 'Tauschen',
    layoutTitle: 'Anordnung wechseln (nebeneinander / übereinander)',
    historyTitle: 'Verlauf der letzten Eingaben',
    noHistory: 'Noch kein Verlauf',
    chars: 'Zeichen',
    lines: 'Zeilen',
  },
};

/**
 * @typedef {object} ToolLayoutOptions
 * @property {string} [locale] 'en' | 'de'
 * @property {string} [title]
 * @property {string} [iconName]
 * @property {string} [inputTitle]
 * @property {string} [outputTitle]
 * @property {string} [inputPlaceholder]
 * @property {string} [outputPlaceholder]
 * @property {boolean} [singlePane]
 * @property {boolean} [allowSwap]
 * @property {boolean} [showHistory]
 * @property {(text: string) => void} [onInput]
 * @property {(from: string) => void} [onRestoreHistory]
 * @property {HTMLElement[]} [optionsControls]
 * @property {HTMLElement[]} [headerActions]
 * @property {HTMLElement} [customInputContent]
 * @property {HTMLElement} [customOutputContent]
 */

/**
 * Creates a reusable developer tool layout.
 * @param {ToolLayoutOptions} opts
 */
export function createToolLayout(opts) {
  const text = opts.locale === 'de' ? TEXTS.de : TEXTS.en;
  // 1. Header: the app frame's toolbar.
  const header = h('div', { class: 'nx-toolbar nx-tool-header', role: 'toolbar', 'aria-label': opts.title || '' });
  const titleEl = h(
    'div',
    { class: 'nx-tool-header-title', 'data-overflow': 'never' },
    opts.iconName ? icon(opts.iconName, { size: 16 }) : '',
    h('span', {}, opts.title || ''),
  );
  const headerActions = h('div', { class: 'nx-tool-header-actions' });
  header.append(titleEl, headerActions);

  // 2. Options Bar
  const optionsBar = h('div', { class: 'nx-tool-options-bar' });
  if (opts.optionsControls && opts.optionsControls.length > 0) {
    for (const ctrl of opts.optionsControls) {
      optionsBar.append(ctrl);
    }
  } else {
    optionsBar.hidden = true;
  }

  // 3. Panes container
  const panes = h('div', { class: `nx-tool-panes${opts.singlePane ? ' single-pane' : ''}` });

  // Input Pane
  const inputPane = h('div', { class: 'nx-tool-pane' });
  const inputStats = h('span', { class: 'nx-tool-pane-stats' });
  const inputActions = h('div', { class: 'nx-tool-pane-actions' });
  const inputHeader = h(
    'div',
    { class: 'nx-tool-pane-header' },
    h('div', { class: 'nx-tool-pane-title' }, icon('edit', { size: 14 }), opts.inputTitle || text.input),
    inputStats,
    inputActions,
  );

  const inputContent = h('div', { class: 'nx-tool-pane-content' });
  /** @type {HTMLTextAreaElement} */
  const inputTextarea = h('textarea', {
    class: 'nx-tool-textarea',
    placeholder: opts.inputPlaceholder || text.inputHint,
    spellcheck: 'false',
  });

  if (opts.customInputContent) {
    inputContent.append(opts.customInputContent);
  } else {
    inputContent.append(inputTextarea);
  }
  inputPane.append(inputHeader, inputContent);

  // Output Pane
  const outputPane = h('div', { class: 'nx-tool-pane' });
  const outputStats = h('span', { class: 'nx-tool-pane-stats' });
  const outputActions = h('div', { class: 'nx-tool-pane-actions' });
  const outputHeader = h(
    'div',
    { class: 'nx-tool-pane-header' },
    h('div', { class: 'nx-tool-pane-title' }, icon('terminal', { size: 14 }), opts.outputTitle || text.output),
    outputStats,
    outputActions,
  );

  const outputContent = h('div', { class: 'nx-tool-pane-content' });
  /** @type {HTMLTextAreaElement} */
  const outputTextarea = h('textarea', {
    class: 'nx-tool-textarea',
    placeholder: opts.outputPlaceholder || text.outputHint,
    readonly: 'true',
    spellcheck: 'false',
  });

  if (opts.customOutputContent) {
    outputContent.append(opts.customOutputContent);
  } else {
    outputContent.append(outputTextarea);
  }
  outputPane.append(outputHeader, outputContent);

  panes.append(inputPane);
  if (!opts.singlePane) {
    panes.append(outputPane);
  }

  // Status line
  const statusBar = h('div', { class: 'nx-tool-status' });
  statusBar.hidden = true;

  // History Drawer
  const historyDrawer = h('div', { class: 'nx-tool-history-drawer', hidden: true });
  const historyHeader = h(
    'div',
    { class: 'nx-tool-pane-header' },
    h('div', { class: 'nx-tool-pane-title' }, icon('clock', { size: 14 }), text.recent),
  );
  const historyList = h('ul', { class: 'nx-tool-history-list' });
  historyDrawer.append(historyHeader, historyList);
  panes.append(historyDrawer);

  // A tool is an app frame: toolbar, content (options + panes), status line.
  const frame = createAppFrame({
    locale: opts.locale,
    label: opts.title || '',
    toolbar: header,
    content: h('div', { class: 'nx-tool-body' }, optionsBar, panes),
    status: statusBar,
  });
  const root = frame.root;
  root.classList.add('nx-tool-layout');

  // Buttons & standard actions
  const clearBtn = h(
    'button',
    { class: 'nx-btn is-sm is-ghost', title: text.clearTitle },
    icon('trash', { size: 14 }),
    text.clear,
  );
  clearBtn.addEventListener('click', () => {
    inputTextarea.value = '';
    updateStats();
    opts.onInput?.('');
  });
  inputActions.append(clearBtn);

  const pasteBtn = h(
    'button',
    { class: 'nx-btn is-sm is-ghost', title: text.pasteTitle },
    icon('clipboard', { size: 14 }),
    text.paste,
  );
  pasteBtn.addEventListener('click', async () => {
    try {
      const pasted = await navigator.clipboard.readText();
      if (pasted) {
        inputTextarea.value = pasted;
        updateStats();
        recordHistory(pasted);
        opts.onInput?.(pasted);
      }
    } catch {
      // ignore
    }
  });
  inputActions.append(pasteBtn);

  const copyBtn = h(
    'button',
    { class: 'nx-btn is-sm is-ghost', title: text.copyTitle },
    icon('copy', { size: 14 }),
    text.copy,
  );
  copyBtn.addEventListener('click', async () => {
    const output = outputTextarea.value;
    if (!output) return;
    try {
      await navigator.clipboard.writeText(output);
      setStatus(text.copied, 'success', 2000);
    } catch {
      // fallback
    }
  });
  outputActions.append(copyBtn);

  const downloadBtn = h(
    'button',
    { class: 'nx-btn is-sm is-ghost', title: text.downloadTitle },
    icon('download', { size: 14 }),
    text.download,
  );
  downloadBtn.addEventListener('click', () => {
    const output = outputTextarea.value;
    if (!output) return;
    const blob = new Blob([output], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'output.txt';
    a.click();
    URL.revokeObjectURL(url);
  });
  outputActions.append(downloadBtn);

  if (opts.allowSwap) {
    const swapBtn = h(
      'button',
      { class: 'nx-btn is-sm is-ghost', title: text.swapTitle },
      icon('arrow-left', { size: 14 }),
      text.swap,
    );
    swapBtn.addEventListener('click', () => {
      const temp = outputTextarea.value;
      inputTextarea.value = temp;
      updateStats();
      opts.onInput?.(temp);
    });
    outputActions.append(swapBtn);
  }

  // Layout toggle (side-by-side / stacked)
  let isStacked = false;
  const layoutBtn = h(
    'button',
    { class: 'nx-btn is-sm is-ghost', title: text.layoutTitle },
    icon('layout-split', { size: 14 }),
  );
  layoutBtn.addEventListener('click', () => {
    isStacked = !isStacked;
    panes.classList.toggle('stacked', isStacked);
  });
  headerActions.append(layoutBtn);

  // History button
  const historyItems = /** @type {string[]} */ ([]);
  const historyBtn = h(
    'button',
    { class: 'nx-btn is-sm is-ghost', title: text.historyTitle },
    icon('clock', { size: 14 }),
  );
  historyBtn.addEventListener('click', () => {
    historyDrawer.hidden = !historyDrawer.hidden;
  });
  headerActions.append(historyBtn);

  function recordHistory(/** @type {string} */ val) {
    if (!val || val.trim().length === 0) return;
    const existing = historyItems.indexOf(val);
    if (existing >= 0) historyItems.splice(existing, 1);
    historyItems.unshift(val);
    if (historyItems.length > 20) historyItems.pop();
    renderHistory();
  }

  function renderHistory() {
    historyList.replaceChildren();
    if (historyItems.length === 0) {
      historyList.append(h('li', { style: 'padding: 8px; color: var(--text-3); font-size: 11px;' }, text.noHistory));
      return;
    }
    for (const item of historyItems) {
      const li = h('li', { class: 'nx-tool-history-item' }, item.slice(0, 150));
      li.addEventListener('click', () => {
        inputTextarea.value = item;
        updateStats();
        opts.onInput?.(item);
        historyDrawer.hidden = true;
      });
      historyList.append(li);
    }
  }

  function updateStats() {
    const inVal = inputTextarea.value;
    inputStats.textContent = `${inVal.length} ${text.chars}, ${inVal ? inVal.split('\n').length : 0} ${text.lines}`;
    const outVal = outputTextarea.value;
    outputStats.textContent = `${outVal.length} ${text.chars}, ${outVal ? outVal.split('\n').length : 0} ${text.lines}`;
  }

  inputTextarea.addEventListener('input', () => {
    updateStats();
    opts.onInput?.(inputTextarea.value);
  });
  inputTextarea.addEventListener('change', () => {
    recordHistory(inputTextarea.value);
  });

  /**
   * Sets the status message.
   * @param {string} msg
   * @param {'info' | 'success' | 'error'} [type]
   * @param {number} [timeout]
   */
  function setStatus(msg, type = 'info', timeout = 0) {
    if (!msg) {
      statusBar.hidden = true;
      statusBar.textContent = '';
      return;
    }
    statusBar.hidden = false;
    statusBar.className = `nx-tool-status ${type}`;
    statusBar.textContent = msg;
    if (timeout > 0) {
      setTimeout(() => {
        if (statusBar.textContent === msg) {
          statusBar.hidden = true;
        }
      }, timeout);
    }
  }

  return {
    root,
    header,
    optionsBar,
    panes,
    inputTextarea,
    outputTextarea,
    inputContent,
    outputContent,
    inputActions,
    outputActions,
    headerActions,
    setStatus,
    recordHistory,
    updateStats,
    setInput(/** @type {string} */ val) {
      inputTextarea.value = val;
      updateStats();
      recordHistory(val);
      opts.onInput?.(val);
    },
    setOutput(/** @type {string} */ val) {
      outputTextarea.value = val;
      updateStats();
    },
  };
}
