// @ts-check
import { Marked, Renderer } from 'marked';
import { escapeHtml } from '../../ui/dom.js';

/**
 * @typedef {object} PageSettings
 * @property {'A4' | 'Letter'} pageSize
 * @property {'portrait' | 'landscape'} orientation
 * @property {'normal' | 'narrow' | 'wide'} margins
 * @property {string} fontFamily
 * @property {number} fontSize
 * @property {number} lineHeight
 */

/**
 * @typedef {object} DocumentMetadata
 * @property {number} created
 * @property {number} modified
 * @property {string} [author]
 */

/**
 * @typedef {object} DocumentData
 * @property {number} version
 * @property {string} title
 * @property {PageSettings} settings
 * @property {string} content
 * @property {DocumentMetadata} metadata
 * @property {string} [frontMatter]  the YAML head of a Markdown file; the page does not show it
 */

/**
 * @typedef {object} OutlineItem
 * @property {string} id
 * @property {number} level
 * @property {string} text
 */

/**
 * @typedef {object} DocumentStats
 * @property {number} words
 * @property {number} characters
 * @property {number} charactersWithoutSpaces
 * @property {number} paragraphs
 * @property {number} readingTimeMinutes
 */

/** @type {PageSettings} */
export const DEFAULT_PAGE_SETTINGS = {
  pageSize: 'A4',
  orientation: 'portrait',
  margins: 'normal',
  fontFamily: 'sans',
  fontSize: 12,
  lineHeight: 1.6,
};

/** The paper of a printer. @param {PageSettings} settings @param {string} [name] of a named page */
export const pageRule = ({ pageSize, orientation, margins }, name = '') =>
  `@page ${name} { size: ${pageSize} ${orientation}; margin: ${{ normal: '25mm', narrow: '12.7mm', wide: '38mm' }[margins]}; }`;

/** The styles of an exported HTML page: its page setup, and the table borders that a browser does not draw by itself. @param {PageSettings} settings */
export function pageCss(settings) {
  const font = { serif: 'Georgia, serif', mono: 'ui-monospace, monospace' }[settings.fontFamily];
  return `${pageRule(settings)}
body { font-family: ${font ?? 'system-ui, sans-serif'}; }
table { width: 100%; border-collapse: collapse; }
th, td { border: 1px solid #999; padding: 8px 12px; }
th:not([align]) { text-align: left; }`;
}

/**
 * Create a new DocumentData structure.
 * @param {string} [title]
 * @param {string} [content]
 * @param {Partial<PageSettings>} [settings]
 * @returns {DocumentData}
 */
export function createDocument(title = 'Untitled Document', content = '<p><br></p>', settings = {}) {
  const now = Date.now();
  return {
    version: 1,
    title,
    settings: { ...DEFAULT_PAGE_SETTINGS, ...settings },
    content,
    metadata: {
      created: now,
      modified: now,
      author: 'User',
    },
  };
}

/**
 * Serialize document to JSON string.
 * @param {DocumentData} doc
 * @returns {string}
 */
export function serializeDocument(doc) {
  return JSON.stringify(doc, null, 2);
}

/**
 * Parse document from JSON string with fallback defaults.
 * @param {string} jsonStr
 * @returns {DocumentData}
 */
export function parseDocument(jsonStr) {
  try {
    const data = JSON.parse(jsonStr);
    if (!data || typeof data !== 'object') {
      return createDocument();
    }
    return {
      version: typeof data.version === 'number' ? data.version : 1,
      title: typeof data.title === 'string' ? data.title : 'Untitled Document',
      settings: {
        pageSize: data.settings?.pageSize === 'Letter' ? 'Letter' : 'A4',
        orientation: data.settings?.orientation === 'landscape' ? 'landscape' : 'portrait',
        margins: ['normal', 'narrow', 'wide'].includes(data.settings?.margins) ? data.settings.margins : 'normal',
        fontFamily: typeof data.settings?.fontFamily === 'string' ? data.settings.fontFamily : 'sans',
        fontSize: typeof data.settings?.fontSize === 'number' ? data.settings.fontSize : 12,
        lineHeight: typeof data.settings?.lineHeight === 'number' ? data.settings.lineHeight : 1.6,
      },
      content: typeof data.content === 'string' ? data.content : '<p><br></p>',
      metadata: {
        created: typeof data.metadata?.created === 'number' ? data.metadata.created : Date.now(),
        modified: typeof data.metadata?.modified === 'number' ? data.metadata.modified : Date.now(),
        author: typeof data.metadata?.author === 'string' ? data.metadata.author : 'User',
      },
      ...(typeof data.frontMatter === 'string' && { frontMatter: data.frontMatter }),
    };
  } catch {
    return createDocument();
  }
}

/**
 * Extract plain text from an HTML string or element.
 * @param {string | Element} input
 * @returns {string}
 */
export function htmlToPlainText(input) {
  if (typeof input === 'string') {
    if (typeof DOMParser !== 'undefined') {
      const doc = new DOMParser().parseFromString(input, 'text/html');
      return doc.body.textContent || '';
    }
    // Fallback regex strip
    return input
      .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
      .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
  return input.textContent || '';
}

/**
 * The format Write reads and saves a file in: everything it does not know stays plain text.
 * @param {string} path
 * @returns {'ndoc' | 'markdown' | 'html' | 'text'}
 */
export function formatOf(path) {
  if (/\.ndoc$/i.test(path)) return 'ndoc';
  if (/\.(md|markdown)$/i.test(path)) return 'markdown';
  if (/\.html?$/i.test(path)) return 'html';
  return 'text';
}

/**
 * The document as a plain-text file: keeps the line breaks that `textContent` drops.
 * @param {Element} root
 * @returns {string}
 */
export function htmlToText(root) {
  const copy = /** @type {Element} */ (root.cloneNode(true));
  // The <br> of an empty line is a placeholder; its block already is the line.
  for (const br of copy.querySelectorAll('br')) br.replaceWith(br.parentNode?.childNodes.length === 1 ? '' : '\n');
  for (const cell of copy.querySelectorAll('td + td, th + th')) cell.before('\t');
  for (const block of copy.querySelectorAll('p,div,h1,h2,h3,h4,h5,h6,ul,ol,li,pre,blockquote,table,thead,tbody,tr'))
    if (block.previousSibling) block.before('\n');
  return copy.textContent ?? '';
}

/**
 * Compute document statistics (words, characters, paragraphs, reading time).
 * @param {string | Element} input
 * @returns {DocumentStats}
 */
export function computeStats(input) {
  const plainText = htmlToPlainText(input).trim();
  const characters = plainText.length;
  const charactersWithoutSpaces = plainText.replace(/\s/g, '').length;

  // textContent has nothing between two paragraphs: their last and first word would be one.
  const isPage = typeof input !== 'string';
  const words = (isPage ? htmlToText(input) : plainText).split(/\s+/).filter(Boolean).length;

  let paragraphs = 0;
  if (typeof input === 'string' && typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(input, 'text/html');
    const blocks = doc.querySelectorAll('p, h1, h2, h3, h4, h5, h6, li, blockquote, pre');
    paragraphs = Array.from(blocks).filter((b) => (b.textContent || '').trim().length > 0).length;
  } else if (typeof input !== 'string') {
    const blocks = input.querySelectorAll('p, h1, h2, h3, h4, h5, h6, li, blockquote, pre');
    paragraphs = Array.from(blocks).filter((b) => (b.textContent || '').trim().length > 0).length;
  }

  if (paragraphs === 0 && words > 0) {
    paragraphs = plainText.split(/\n+/).filter((line) => line.trim().length > 0).length || 1;
  }

  const readingTimeMinutes = Math.max(1, Math.ceil(words / 200));

  return {
    words,
    characters,
    charactersWithoutSpaces,
    paragraphs,
    readingTimeMinutes,
  };
}

/**
 * Extract headings outline from HTML string or DOM container.
 * @param {string | Element} input
 * @returns {OutlineItem[]}
 */
export function extractOutline(input) {
  /** @type {Element[]} */
  let headings = [];
  if (typeof input === 'string') {
    if (typeof DOMParser !== 'undefined') {
      const doc = new DOMParser().parseFromString(input, 'text/html');
      headings = Array.from(doc.querySelectorAll('h1, h2, h3'));
    }
  } else {
    headings = Array.from(input.querySelectorAll('h1, h2, h3'));
  }

  return headings.map((hEl, idx) => {
    const tag = hEl.tagName.toLowerCase();
    const level = parseInt(tag.substring(1), 10);
    const text = (hEl.textContent || '').trim();
    const id = hEl.getAttribute('id') || `heading-${idx + 1}`;
    return { id, level, text };
  });
}

/**
 * Generate a Table of Contents HTML block from an outline.
 * @param {OutlineItem[]} outline
 * @param {string} [title='Table of Contents']
 * @param {{ empty: string, untitled: string }} [texts]
 * @returns {string}
 */
export function generateTocHtml(
  outline,
  title = 'Table of Contents',
  texts = { empty: 'No headings found in document', untitled: 'Untitled Section' },
) {
  if (!outline || outline.length === 0) {
    return `<div class="nx-write-toc" contenteditable="false"><div class="nx-write-toc-title">${title}</div><p><em>(${texts.empty})</em></p></div>`;
  }

  const items = outline
    .map(
      (item) =>
        `<li class="nx-write-toc-item nx-write-toc-h${item.level}"><a href="#${escapeHtml(item.id)}" data-target-id="${escapeHtml(item.id)}">${escapeHtml(item.text || texts.untitled)}</a></li>`,
    )
    .join('\n');

  return `<div class="nx-write-toc" contenteditable="false"><div class="nx-write-toc-title">${title}</div><ul class="nx-write-toc-list">\n${items}\n</ul></div>`;
}

/**
 * Splits the YAML front matter from a Markdown text. Text between two rules is no front matter.
 * @param {string} markdown
 * @returns {[frontMatter: string, body: string]}
 */
export function splitFrontMatter(markdown) {
  const head = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n\s*|$)/.exec(markdown);
  return head && /^[\w-]+:(\s|$)/.test(head[1]) ? [head[0], markdown.slice(head[0].length)] : ['', markdown];
}

// "[^1]: https://…" is a footnote, which stays text, and not the address of a link "^1".
const marked = new Marked({
  gfm: true,
  breaks: true,
  tokenizer: { def: (src) => (/^ {0,3}\[\^/.test(src) ? undefined : false) },
  walkTokens(token) {
    // For marked, a task without a text is an item with the text "[ ]".
    const first = token.type === 'list_item' && !token.task && token.tokens[0];
    if (!first || !/^\[[ x]\]\s*$/i.test(first.raw)) return;
    token.task = true;
    first.tokens = [{ type: 'checkbox', raw: '[ ] ', checked: first.raw[1] !== ' ' }];
  },
  renderer: {
    list(token) {
      const html = Renderer.prototype.list.call(this, token);
      return token.items.every((item) => item.task) ? html.replace(/^<ul>/, '<ul class="checklist">') : html;
    },
  },
});

/**
 * True if the text has link definitions that no link uses, such as "[//]: # (remark)": the page cannot show them.
 * Also true for a definition directly below a footnote, which marked takes for a part of its text.
 * @param {string} markdown
 */
export function hasUnusedDefinitions(markdown) {
  /** @type {Set<string>} */
  const defined = new Set();
  /** @type {Set<string>} */
  const used = new Set();
  marked.walkTokens(marked.lexer(markdown), (token) => {
    if (token.type === 'def') defined.add(token.tag);
    if (token.type !== 'link' && token.type !== 'image') return;
    const label = /\[((?:\\.|[^[\]\\])+)\](?:\[\])?$/.exec(token.raw)?.[1]; // [text][label], [label][] or [label]
    if (label) used.add(label.replace(/\s+/g, ' ').toLowerCase());
  });
  const isInFootnote = /^ {0,3}\[\^.*\n {0,3}\[(?!\^)[^\]\n]+\]:/m.test(markdown);
  return isInFootnote || [...defined].some((label) => !used.has(label));
}

/**
 * Convert Markdown text to HTML.
 * @param {string} markdown
 * @returns {string}
 */
export function markdownToHtml(markdown) {
  if (!markdown) return '<p><br></p>';
  try {
    const html = marked.parse(markdown);
    // marked makes task boxes read-only; in the page a click ticks them.
    return String(html).replace(/(<input (?:checked="" )?)disabled="" (?=type="checkbox">)/g, '$1');
  } catch {
    return `<p>${markdown.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`;
  }
}

export const BLOCK_TAGS =
  'address,article,aside,blockquote,dd,details,div,dl,dt,figcaption,figure,footer,h1,h2,h3,h4,h5,h6,header,hr,li,main,nav,ol,p,pre,section,summary,table,ul';

/**
 * Text as Markdown: a character that would start formatting gets a backslash, all others stay as they are.
 * @param {string} text
 */
function escapeMarkdown(text) {
  const escaped = text
    .replace(/[ \t\r\n]+/g, ' ')
    .replace(/\\(?=[!-/:-@[-`{-~]|$)/g, '\\\\')
    .replace(/`|(?<!\s)\*|\*(?!\s)|<(?=[a-z/!?])|&(?=#?\w+;)|(?<=\])\(/gi, '\\$&')
    .replace(/(?<![\p{L}\p{N}])_(?!\s)|(?<!\s)_(?![\p{L}\p{N}])/gu, '\\_');
  return text.split('~').length > 2 ? escaped.replace(/~/g, '\\~') : escaped;
}

/**
 * Convert HTML or a DOM Element to clean Markdown.
 * @param {string | Element} input
 * @returns {string}
 */
export function htmlToMarkdown(input) {
  /** @type {Element} */
  let container;
  if (typeof input === 'string') {
    if (typeof DOMParser !== 'undefined') {
      const doc = new DOMParser().parseFromString(input, 'text/html');
      container = doc.body;
    } else {
      return input.replace(/<[^>]+>/g, '');
    }
  } else {
    container = input;
  }

  /** Puts a mark such as ** around text; spaces go outside, where Markdown wants them. */
  function wrap(/** @type {Element} */ el, /** @type {string} */ mark, /** @type {string} */ tag) {
    const [, before, text, after] = /** @type {string[]} */ (/^(\s*)([\s\S]*?)(\s*)$/.exec(inlines(el)));
    if (!text) return before + after;
    // Markdown does not see a mark between a letter and a punctuation character.
    const isWord = /[\p{L}\p{N}]/u;
    const hidden =
      (!before &&
        (mark === '_' || !isWord.test(text[0])) &&
        isWord.test(el.previousSibling?.textContent?.slice(-1) ?? '')) ||
      (!after && (mark === '_' || !isWord.test(text.slice(-1))) && isWord.test(el.nextSibling?.textContent?.[0] ?? ''));
    return before + (hidden ? `<${tag}>${text}</${tag}>` : mark + text + mark) + after;
  }

  const inlines = (/** @type {Node} */ parent) => Array.from(parent.childNodes).map(inline).join('');
  const titleOf = (/** @type {Element} */ el) =>
    el.getAttribute('title') ? ` "${el.getAttribute('title')?.replace(/["\\]/g, '\\$&')}"` : '';
  const target = (/** @type {string} */ url) => (/[\s()]/.test(url) ? `<${url}>` : url);

  /** @param {Node} node @returns {string} */
  function inline(node) {
    if (node.nodeType === 3) return escapeMarkdown(node.textContent ?? '');
    if (node.nodeType !== 1) return '';
    const el = /** @type {HTMLElement} */ (node);
    const tag = el.tagName.toLowerCase();
    switch (tag) {
      case 'code': {
        const code = el.textContent ?? '';
        const ticks = '`'.repeat(Math.max(0, ...(code.match(/`+/g) ?? []).map((run) => run.length)) + 1);
        const pad = /^`|`$/.test(code) ? ' ' : '';
        return code && ticks + pad + code + pad + ticks;
      }
      case 'strong':
      case 'b':
        return wrap(el, '**', 'strong');
      case 'em':
      case 'i':
        return wrap(el, el.querySelector('b, strong') ? '_' : '*', 'em'); // *a **b*** is ambiguous
      case 's':
      case 'del':
      case 'strike':
        return wrap(el, '~~', 'del');
      case 'u':
      case 'ins':
      case 'sub':
      case 'sup':
      case 'kbd':
      case 'mark':
        return `<${tag}>${inlines(el)}</${tag}>`; // Markdown has no sign for these
      case 'a': {
        const href = el.getAttribute('href');
        if (href === null) return inlines(el);
        const isPlainAddress =
          !el.title &&
          /^(https?|mailto):/.test(href) &&
          (el.textContent === href || `mailto:${el.textContent}` === href) &&
          /^[.,;:!?)]*(\s|$)/.test(el.nextSibling?.textContent ?? '');
        return isPlainAddress ? (el.textContent ?? '') : `[${inlines(el).trim()}](${target(href)}${titleOf(el)})`;
      }
      case 'img': {
        if (el.hasAttribute('width') || el.hasAttribute('height')) return el.outerHTML;
        const alt = (el.getAttribute('alt') ?? '').replace(/[[\]\\]/g, '\\$&');
        return `![${alt}](${target(el.getAttribute('src') ?? '')}${titleOf(el)})`;
      }
      case 'audio':
      case 'video':
        return el.outerHTML;
      case 'input':
        return /** @type {HTMLInputElement} */ (el).checked ? '[x]' : '[ ]';
      case 'br':
        return '\n';
      default:
        return inlines(el);
    }
  }

  const isBlock = (/** @type {Node} */ node) =>
    node instanceof Element &&
    (node.matches(BLOCK_TAGS) || (!node.matches('a[href]') && !!node.querySelector(BLOCK_TAGS)));

  /**
   * The content of an element: its blocks, and its loose text as paragraphs.
   * @param {Node} parent
   * @param {string} [gap]
   */
  function blocks(parent, gap = '\n\n') {
    /** @type {string[]} */
    const parts = [];
    let text = '';
    const flush = () => {
      const paragraph = text
        .replace(/ *\n */g, '\n')
        .replace(/^[ \n]+|[ \n]+$/g, '')
        // Text that looks like a heading, a list, a quote, a rule or a link definition stays text.
        .replace(/^(?=(?:[-+*]|#{1,6})(?:\s|$)|>|(?:=+|-+)$|\[[^\]^][^\]]*\]:)/gm, '\\')
        .replace(/^(\d{1,9})(?=[.)](?:\s|$))/gm, '$1\\');
      if (paragraph) parts.push(paragraph);
      text = '';
    };
    for (const node of parent.childNodes) {
      if (!isBlock(node)) {
        text += inline(node);
        continue;
      }
      flush();
      const markdown = block(/** @type {HTMLElement} */ (node));
      if (markdown) parts.push(markdown);
    }
    flush();
    return parts.join(gap);
  }

  const oneLine = (/** @type {Element} */ el) => blocks(el).replace(/\n+/g, '<br>');

  /** @param {HTMLElement} el @returns {string} */
  function list(el) {
    let number = Number(el.getAttribute('start') ?? 1);
    /** @type {string[]} */
    const items = [];
    let isLoose = false;
    for (const child of el.children) {
      const isItem = child.matches('li');
      const marker = el.matches('ol') ? `${isItem ? number++ : number - 1}. ` : '- ';
      const loose = !!child.querySelector(':scope > p, :scope > hr, :scope > table');
      isLoose ||= loose;
      const body = (isItem ? blocks(child, loose ? '\n\n' : '\n') : block(/** @type {HTMLElement} */ (child)))
        .replace(/^(\[[ x]\])(?!\n(?:-|\d+\.) )\s*/, '$1 ') // but a list below an empty task stays below it
        .replace(/\n(?!\n)/g, `\n${' '.repeat(marker.length)}`);
      // A list directly in a list belongs to the item before it.
      items.push(isItem || !items.length ? (marker + body).trimEnd() : ' '.repeat(marker.length) + body);
    }
    return items.join(isLoose ? '\n\n' : '\n');
  }

  /** @param {HTMLTableElement} el */
  function table(el) {
    const matrix = Array.from(el.rows, (tr) => Array.from(tr.cells, (cell) => oneLine(cell).replace(/\|/g, '\\|')));
    const colCount = Math.max(0, ...matrix.map((row) => row.length));
    if (colCount === 0) return '';
    const line = (/** @type {string[]} */ row) =>
      `| ${Array.from({ length: colCount }, (_, i) => row[i] ?? '').join(' | ')} |`;
    const divider = Array.from({ length: colCount }, (_, i) => {
      const cell = el.rows[0].cells[i];
      const align = cell?.getAttribute('align') || cell?.style.textAlign;
      return { left: ':---', center: ':---:', right: '---:' }[align ?? ''] ?? '---';
    });
    const caption = el.caption ? `${blocks(el.caption)}\n\n` : '';
    return caption + [line(matrix[0]), line(divider), ...matrix.slice(1).map(line)].join('\n');
  }

  /** @param {HTMLElement} el @returns {string} */
  function block(el) {
    // Ignore TOC block in markdown export
    if (el.classList.contains('nx-write-toc')) return '';
    const tag = el.tagName.toLowerCase();
    if (/^h[1-6]$/.test(tag)) return `${'#'.repeat(Number(tag[1]))} ${oneLine(el)}`.trimEnd();
    switch (tag) {
      case 'blockquote':
        return blocks(el).replace(/^(?=(.?))/gm, (_, next) => (next ? '> ' : '>'));
      case 'pre': {
        const code = htmlToText(el).replace(/\n$/, '');
        const language = /language-(\S+)/.exec(el.querySelector('code')?.className ?? '')?.[1] ?? '';
        const fence = '`'.repeat(Math.max(2, ...(code.match(/`{3,}/g) ?? []).map((run) => run.length)) + 1);
        return `${fence}${language}\n${code}\n${fence}`;
      }
      case 'hr':
        return '---';
      case 'ul':
      case 'ol':
        return list(el);
      case 'table':
        return table(/** @type {HTMLTableElement} */ (el));
      case 'details':
        return `<details${el.hasAttribute('open') ? ' open' : ''}>\n${blocks(el)}\n\n</details>`;
      case 'summary':
        return el.outerHTML; // Markdown signs are plain text in here
      default:
        return blocks(el);
    }
  }

  return blocks(container);
}

/**
 * Built-in professional templates.
 */
export const TEMPLATES = {
  blank: {
    id: 'blank',
    name: { en: 'Blank Document', de: 'Leeres Dokument' },
    description: { en: 'Start with an empty document', de: 'Mit einem leeren Dokument starten' },
    create: () => createDocument('Untitled Document', '<p><br></p>'),
  },

  letter: {
    id: 'letter',
    name: { en: 'Business Letter (DIN 5008)', de: 'Geschäftsbrief (DIN 5008)' },
    description: {
      en: 'Standard DIN 5008 letter format with sender, address field and date',
      de: 'Standard DIN 5008 Briefformat mit Absenderzeile, Anschriftfeld und Datum',
    },
    create: () => {
      const content = `
<div class="nx-write-letter-sender">Max Mustermann • Musterstraße 1 • 12345 Musterstadt</div>
<div class="nx-write-letter-recipient">
  <p><strong>Musterfirma GmbH</strong><br>
  Personalabteilung<br>
  Herrn Dr. Beispiel<br>
  Hauptstraße 42<br>
  10115 Berlin</p>
</div>
<div class="nx-write-letter-meta">
  <p style="text-align: right;">Musterstadt, 10. November 2026</p>
</div>
<p><br></p>
<h3 style="font-weight: bold; margin-bottom: 1rem;">Bewerbung als Lead Systems Engineer — Kennziffer 2026-NEXUS</h3>
<p>Sehr geehrte Damen und Herren,</p>
<p>mit großem Interesse habe ich Ihre Stellenausschreibung für die Position als Lead Systems Engineer im Bereich moderner Web- und Cloud-Architekturen gelesen. Durch meine mehrjährige Erfahrung in der Entwicklung hochperformanter, sicherer Desktop- und Web-Applikationen möchte ich Ihr Team maßgeblich verstärken.</p>
<p>In meiner bisherigen Tätigkeit konnte ich komplexe Systeme von Grund auf konzipieren, virtualisierte Arbeitsumgebungen realisieren und maßgeschneiderte Softwarelösungen für anspruchsvolle Nutzer bereitstellen. Dabei lege ich besonderen Wert auf Barrierefreiheit, saubere Softwarearchitektur und modernste Standards.</p>
<p>Über die Gelegenheit, mich Ihnen in einem persönlichen Gespräch vorzustellen, freue ich mich sehr.</p>
<p><br></p>
<p>Mit freundlichen Grüßen,</p>
<p><br></p>
<p><strong>Max Mustermann</strong></p>
<p><br></p>
<p><em>Anlagen</em></p>
      `.trim();
      return createDocument('Geschäftsbrief', content, { pageSize: 'A4', margins: 'normal' });
    },
  },

  cv: {
    id: 'cv',
    name: { en: 'Curriculum Vitae', de: 'Lebenslauf' },
    description: {
      en: 'Modern resume layout with profile, experience timeline and skills',
      de: 'Moderner Lebenslauf mit Profil, Berufsstationen und Fähigkeiten',
    },
    create: () => {
      const content = `
<h1 style="margin-bottom: 0.2rem;">Jane Doe</h1>
<h3 style="color: var(--accent); margin-top: 0;">Senior Software Architect & Systems Designer</h3>
<p><em>Email: jane.doe@example.com • Phone: +49 170 1234567 • Portfolio: nexus.arcade/janedoe</em></p>
<hr>
<h2>Profile</h2>
<p>Innovative software architect with 8+ years of engineering robust, scalable distributed applications. Deep expertise in browser operating systems, offline-first architectures, low-latency rendering engines, and team leadership.</p>
<h2>Professional Experience</h2>
<h3>Principal Engineer — Nexus Innovations (2022 – Present)</h3>
<ul>
  <li>Designed and shipped high-performance browser desktop environments serving thousands of active users.</li>
  <li>Implemented virtualized spreadsheet, mindmap and rich text engines with zero framework dependencies.</li>
  <li>Mentored engineering teams and elevated test coverage from 65% to 98%.</li>
</ul>
<h3>Senior Full-Stack Developer — CloudScale Systems (2018 – 2022)</h3>
<ul>
  <li>Led development of real-time collaborative document processing platforms.</li>
  <li>Architected end-to-end encrypted storage pipelines and local-first synchronization protocols.</li>
</ul>
<h2>Education</h2>
<h3>Master of Science in Computer Science — Technical University (2016 – 2018)</h3>
<p>Specialization: Distributed Systems & Human-Computer Interaction. Graduated with Honors.</p>
<h2>Technical Skills</h2>
<table>
  <tr><th>Domain</th><th>Technologies</th></tr>
  <tr><td>Languages</td><td>JavaScript (ES2022+), TypeScript, Rust, Python, C/C++</td></tr>
  <tr><td>Web & Architecture</td><td>Web Standards, Canvas API, IndexedDB, Service Workers, WebSockets</td></tr>
  <tr><td>Tools & DevOps</td><td>Git, Linux, Docker, CI/CD Pipelines, Vitest, Playwright</td></tr>
</table>
      `.trim();
      return createDocument('Curriculum Vitae', content, { pageSize: 'A4', margins: 'normal' });
    },
  },

  report: {
    id: 'report',
    name: { en: 'Formal Report', de: 'Formeller Bericht' },
    description: {
      en: 'Executive report layout with title, executive summary, tables and recommendations',
      de: 'Berichtslayout mit Titel, Zusammenfassung, Tabellen und Handlungsempfehlungen',
    },
    create: () => {
      const content = `
<h1 style="text-align: center; margin-top: 2rem;">Technical Evaluation & Performance Report</h1>
<p style="text-align: center; color: var(--text-2);"><em>Nexus Arcade OS Architecture Review • Q4 2026</em></p>
<p style="text-align: center;"><strong>Prepared by: Architecture Working Group</strong></p>
<hr>
<h2>Executive Summary</h2>
<p>This report presents an in-depth evaluation of the modern office suite components within Nexus Arcade OS. Performance metrics indicate instant load times (&lt;100ms), zero external telemetry, and strict adherence to open document standards.</p>
<h2>1. Objectives and Methodology</h2>
<p>The primary objective is providing fully featured, lightweight office applications that save directly to the Virtual File System (VFS) in open JSON and standard formats without relying on remote servers or subscription services.</p>
<h2>2. Benchmark Findings</h2>
<table>
  <tr><th>Application</th><th>Initial Render</th><th>Memory Footprint</th><th>Compliance</th></tr>
  <tr><td>Nexus Sheets</td><td>16 ms</td><td>4.2 MB</td><td>100% Passing</td></tr>
  <tr><td>Nexus Write</td><td>12 ms</td><td>3.8 MB</td><td>100% Passing</td></tr>
  <tr><td>Nexus Whiteboard</td><td>24 ms</td><td>5.1 MB</td><td>100% Passing</td></tr>
</table>
<h2>3. Recommendations</h2>
<ol>
  <li>Continue maintaining strict zero-UI-framework policy for minimal bundle weight.</li>
  <li>Ensure bidirectional compatibility between .ndoc, Markdown and sanitized HTML.</li>
  <li>Retain comprehensive unit test coverage and offline reliability.</li>
</ol>
<h2>Conclusion</h2>
<p>Nexus Write and associated office tools demonstrate enterprise-grade reliability and seamless desktop ergonomics within the browser environment.</p>
      `.trim();
      return createDocument('Formal Report', content, { pageSize: 'A4', margins: 'normal' });
    },
  },

  labReport: {
    id: 'labReport',
    name: { en: 'Scientific Lab Report', de: 'Wissenschaftlicher Laborbericht' },
    description: {
      en: 'Scientific experiment report with hypothesis, methodology, results and discussion',
      de: 'Wissenschaftlicher Versuchsbericht mit Hypothese, Methodik, Messdaten und Diskussion',
    },
    create: () => {
      const content = `
<h1>Laboratory Experiment: Frequency Response and Transient Analysis</h1>
<p><strong>Course:</strong> Advanced Electronics & Systems Lab (PHY-402)<br>
<strong>Date:</strong> November 10, 2026<br>
<strong>Investigators:</strong> Alex Rivera, Morgan Smith</p>
<hr>
<h2>Abstract</h2>
<p>In this investigation, we analyzed the frequency response and transient behavior of first- and second-order passive filter circuits. Experimental cutoff frequencies aligned with theoretical predictions within an error margin of 2.4%.</p>
<h2>1. Theoretical Hypothesis</h2>
<p>The cutoff frequency for an RC low-pass filter is governed by the relation <code>f_c = 1 / (2 * pi * R * C)</code>. It is hypothesized that signal attenuation above this threshold will exhibit a consistent -20 dB/decade roll-off rate.</p>
<h2>2. Materials & Equipment</h2>
<ul>
  <li>Precision Resistors: 1.0 kΩ (±1%) and 10.0 kΩ (±1%)</li>
  <li>Ceramic Capacitors: 100 nF and 10 nF</li>
  <li>Digital Storage Oscilloscope & Arbitrary Function Generator</li>
</ul>
<h2>3. Experimental Data</h2>
<table>
  <tr><th>Frequency (Hz)</th><th>Input Voltage (V_pp)</th><th>Output Voltage (V_pp)</th><th>Gain (dB)</th></tr>
  <tr><td>100</td><td>5.00</td><td>4.98</td><td>-0.03</td></tr>
  <tr><td>500</td><td>5.00</td><td>4.82</td><td>-0.32</td></tr>
  <tr><td>1,000</td><td>5.00</td><td>4.31</td><td>-1.29</td></tr>
  <tr><td>1,592 (Cutoff)</td><td>5.00</td><td>3.54</td><td>-3.00</td></tr>
  <tr><td>5,000</td><td>5.00</td><td>1.52</td><td>-10.34</td></tr>
</table>
<h2>4. Discussion & Conclusion</h2>
<p>The observed experimental cutoff at 1.59 kHz confirms the theoretical model. Slight discrepancies are attributable to probe capacitance and component tolerance.</p>
      `.trim();
      return createDocument('Lab Report', content, { pageSize: 'A4', margins: 'normal' });
    },
  },
};
