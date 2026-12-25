// @ts-check
import { h, icon } from '../../ui/dom.js';
import { createAppFrame } from '../../ui/frame/app-frame.js';
import { buildRequest, executeHttpRequest, generateCurlSnippet, generateFetchSnippet } from './http-core.js';
import './styles.css';

/** @type {import('../../kernel/types').AppModule['mount']} */
export async function mount(container, ctx) {
  const t = (/** @type {string} */ k, /** @type {Record<string, unknown>} */ v = {}) => ctx.i18n.t(k, v);
  const root = h('div', { class: 'nx-http-app' });

  // Environment dictionary
  /** @type {Record<string, string>} */
  const envVars = {
    baseUrl: 'https://jsonplaceholder.typicode.com',
    token: 'nexus-dev-token-2026',
  };

  /** @type {{ method: string, url: string, headers: Record<string, string>, body: string, authType: string, authToken: string }} */
  const currentRequest = {
    method: 'GET',
    url: '{{baseUrl}}/todos/1',
    headers: {
      Accept: 'application/json',
    },
    body: '{\n  "title": "New Task",\n  "completed": false\n}',
    authType: 'none',
    authToken: '',
  };

  // Sidebar
  const sidebar = h('aside', { class: 'nx-http-sidebar' });
  const sidebarHeader = h(
    'div',
    { class: 'nx-http-sidebar-header' },
    h('span', { class: 'nx-http-sidebar-title' }, t('sidebar.requests')),
    h(
      'button',
      { class: 'nx-btn is-sm is-ghost', title: t('sidebar.newRequest'), onclick: () => newRequest() },
      icon('file-plus', { size: 14 }),
    ),
  );
  const requestsList = h('ul', { class: 'nx-http-sidebar-list' });
  sidebar.append(sidebarHeader, requestsList);

  const savedRequests = [
    { id: '1', name: t('samples.todo'), method: 'GET', url: '{{baseUrl}}/todos/1' },
    { id: '2', name: t('samples.users'), method: 'GET', url: '{{baseUrl}}/users' },
    { id: '3', name: t('samples.post'), method: 'POST', url: '{{baseUrl}}/posts' },
  ];

  function renderSavedRequests() {
    requestsList.replaceChildren();
    for (const item of savedRequests) {
      const li = h(
        'li',
        { class: `nx-http-request-item${currentRequest.url === item.url ? ' active' : ''}` },
        h('span', { class: `nx-http-method-badge ${item.method}` }, item.method),
        h('span', { style: 'flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;' }, item.name),
      );
      li.addEventListener('click', () => {
        const typed = isTyped();
        currentRequest.method = item.method;
        currentRequest.url = item.url;
        methodSelect.value = item.method;
        urlInput.value = item.url;
        if (!typed) untouched = formText();
        renderSavedRequests();
      });
      requestsList.append(li);
    }
  }

  // Main Area
  const mainArea = h('main', { class: 'nx-http-main' });
  // App frame (phase 14.5): saved requests become a sheet in narrow windows and on phones.
  const frame = createAppFrame({
    label: t('app.name'),
    locale: () => ctx.i18n.locale,
    sidebar: sidebar,
    content: mainArea,
    bare: true,
  });
  root.append(frame.root);
  container.append(root);

  // URL Bar
  const urlBar = h('div', { class: 'nx-http-url-bar' });
  const methodSelect = h(
    'select',
    { class: 'nx-select is-sm nx-http-method', 'aria-label': t('request.method') },
    h('option', { value: 'GET' }, 'GET'),
    h('option', { value: 'POST' }, 'POST'),
    h('option', { value: 'PUT' }, 'PUT'),
    h('option', { value: 'DELETE' }, 'DELETE'),
    h('option', { value: 'PATCH' }, 'PATCH'),
    h('option', { value: 'HEAD' }, 'HEAD'),
    h('option', { value: 'OPTIONS' }, 'OPTIONS'),
  );
  const urlInput = h('input', {
    type: 'text',
    class: 'nx-input is-sm is-mono nx-http-url',
    placeholder: t('request.urlPlaceholder'),
    value: currentRequest.url,
    spellcheck: 'false',
  });
  const sendBtn = h('button', { class: 'nx-btn is-primary' }, icon('play', { size: 14 }), t('request.send'));
  urlBar.append(methodSelect, urlInput, sendBtn);

  methodSelect.addEventListener('change', () => {
    // @ts-ignore
    currentRequest.method = methodSelect.value;
  });
  urlInput.addEventListener('input', () => {
    currentRequest.url = urlInput.value;
  });

  // Split container (Request tabs on top, Response on bottom)
  const split = h('div', { class: 'nx-http-split' });
  mainArea.append(urlBar, split);

  // Request Pane
  const reqPane = h('div', { class: 'nx-http-pane' });
  const reqTabsHeader = h('div', { class: 'nx-http-tabs-header' });
  const reqTabKeys = ['params', 'headers', 'body', 'auth', 'snippets'];
  /** @type {Record<string, HTMLButtonElement>} */
  const reqTabBtns = {};
  /** @type {Record<string, HTMLElement>} */
  const reqTabPanes = {};

  for (const key of reqTabKeys) {
    const btn = h(
      'button',
      { class: 'nx-btn is-xs is-ghost', 'aria-pressed': String(key === 'params') },
      t(`request.${key}`),
    );
    reqTabBtns[key] = btn;
    btn.addEventListener('click', () => switchReqTab(key));
    reqTabsHeader.append(btn);

    const p = h('div', { class: 'nx-http-pane-content' });
    if (key !== 'params') p.hidden = true;
    reqTabPanes[key] = p;
  }

  reqPane.append(reqTabsHeader);
  for (const p of Object.values(reqTabPanes)) reqPane.append(p);

  function switchReqTab(/** @type {string} */ target) {
    for (const k of reqTabKeys) {
      reqTabBtns[k].setAttribute('aria-pressed', String(k === target));
      reqTabPanes[k].hidden = k !== target;
    }
    if (target === 'snippets') updateSnippets();
  }

  // Params Tab
  const paramsText = h('textarea', {
    class: 'nx-textarea is-mono nx-http-editor',
    placeholder: t('request.paramsPlaceholder'),
    spellcheck: 'false',
  });
  reqTabPanes.params.append(paramsText);

  // Headers Tab
  const headersText = h('textarea', {
    class: 'nx-textarea is-mono nx-http-editor',
    placeholder: t('request.headersPlaceholder'),
    spellcheck: 'false',
  });
  const defaultHeaders = 'Accept: application/json\nContent-Type: application/json';
  headersText.value = defaultHeaders;
  reqTabPanes.headers.append(headersText);

  // Body Tab
  const bodyText = h('textarea', {
    class: 'nx-textarea is-mono nx-http-editor',
    placeholder: t('request.bodyPlaceholder'),
    spellcheck: 'false',
  });
  bodyText.value = currentRequest.body;
  reqTabPanes.body.append(bodyText);

  // Auth Tab
  const authBox = h('div', { style: 'display: flex; flex-direction: column; gap: 10px; max-width: 480px;' });
  const authSelect = h(
    'select',
    { class: 'nx-select' },
    h('option', { value: 'none' }, t('request.noAuth')),
    h('option', { value: 'bearer' }, t('request.bearer')),
    h('option', { value: 'basic' }, t('request.basic')),
  );
  const tokenInput = h('input', {
    type: 'text',
    class: 'nx-input is-sm is-mono',
    placeholder: t('request.tokenPlaceholder'),
    value: '{{token}}',
  });
  authSelect.addEventListener('change', () => {
    tokenInput.placeholder =
      authSelect.value === 'basic' ? t('request.userPlaceholder') : t('request.tokenPlaceholder');
  });
  authBox.append(h('label', { style: 'font-weight: 600;' }, t('request.type')), authSelect, tokenInput);
  reqTabPanes.auth.append(authBox);

  // Snippets Tab
  const snippetArea = h('textarea', {
    class: 'nx-textarea is-mono nx-http-editor',
    readonly: 'true',
    spellcheck: 'false',
  });
  reqTabPanes.snippets.append(snippetArea);

  /** The request as the tabs describe it, for Send and for the snippets. */
  const requestFromForm = () => {
    const method = methodSelect.value;
    return buildRequest(
      {
        method,
        url: urlInput.value,
        params: paramsText.value,
        headers: headersText.value,
        body: ['GET', 'HEAD'].includes(method) ? undefined : bodyText.value,
        authType: authSelect.value,
        secret: tokenInput.value,
      },
      envVars,
    );
  };

  // A request can hold a secret in every field, also in the path of the URL. So nothing is stored for the
  // next start: the browser asks before a reload drops what was typed.
  const formText = () =>
    JSON.stringify(
      [methodSelect, urlInput, paramsText, headersText, bodyText, authSelect, tokenInput].map((field) => field.value),
    );
  let untouched = formText();
  const isTyped = () => formText() !== untouched;
  window.addEventListener('beforeunload', (event) => isTyped() && event.preventDefault(), { signal: ctx.signal });

  function newRequest() {
    methodSelect.value = currentRequest.method = 'GET';
    urlInput.value = currentRequest.url = '';
    paramsText.value = '';
    headersText.value = defaultHeaders;
    bodyText.value = '';
    authSelect.value = 'none';
    tokenInput.value = '{{token}}';
    untouched = formText();
    updateSnippets();
    renderSavedRequests();
    urlInput.focus();
  }

  function updateSnippets() {
    const request = requestFromForm();
    const curl = generateCurlSnippet(request);
    const js = generateFetchSnippet(request);
    snippetArea.value = `─── cURL ───\n${curl}\n\n─── JavaScript fetch() ───\n${js}`;
  }

  // Response Pane
  const resPane = h('div', { class: 'nx-http-pane' });
  const resTabsHeader = h('div', { class: 'nx-http-tabs-header' });

  const resBodyBtn = h('button', { class: 'nx-btn is-xs is-ghost', 'aria-pressed': 'true' }, t('response.body'));
  const resHeadersBtn = h('button', { class: 'nx-btn is-xs is-ghost' }, t('response.headers'));

  const resMeta = h('div', { class: 'nx-http-response-meta' });
  const statusTag = h('span', { class: 'nx-http-status-tag ok', style: 'display: none;' }, '200 OK');
  const timeTag = h('span', { style: 'color: var(--text-2);' });
  const sizeTag = h('span', { style: 'color: var(--text-2);' });
  const copyResBtn = h(
    'button',
    { class: 'nx-btn is-sm is-ghost is-icon', title: t('response.copy') },
    icon('copy', { size: 14 }),
  );

  resMeta.append(statusTag, timeTag, sizeTag, copyResBtn);
  resTabsHeader.append(resBodyBtn, resHeadersBtn, resMeta);

  const resContent = h('div', { class: 'nx-http-pane-content' });
  const resPlaceholder = h('div', { style: 'color: var(--text-3); font-size: 13px;' }, t('response.empty'));
  const resTextarea = h('textarea', {
    class: 'nx-textarea is-mono nx-http-editor',
    readonly: 'true',
    style: 'display: none;',
    spellcheck: 'false',
  });
  const resHeadersList = h('textarea', {
    class: 'nx-textarea is-mono nx-http-editor',
    readonly: 'true',
    style: 'display: none;',
    spellcheck: 'false',
  });
  const diagCard = h('div', { class: 'nx-http-diag-card', style: 'display: none;' });
  const droppedNote = h('p', { class: 'nx-http-note', role: 'status', hidden: true });

  resContent.append(droppedNote, resPlaceholder, diagCard, resTextarea, resHeadersList);
  resPane.append(resTabsHeader, resContent);
  split.append(reqPane, resPane);

  /** Shows one of the two response tabs. @param {boolean} headers */
  function showResponse(headers) {
    resHeadersBtn.setAttribute('aria-pressed', String(headers));
    resBodyBtn.setAttribute('aria-pressed', String(!headers));
    resTextarea.style.display = !headers && resTextarea.value ? 'block' : 'none';
    resHeadersList.style.display = headers && resHeadersList.value ? 'block' : 'none';
  }
  resBodyBtn.addEventListener('click', () => showResponse(false));
  resHeadersBtn.addEventListener('click', () => showResponse(true));

  copyResBtn.addEventListener('click', async () => {
    if (resTextarea.value) {
      await navigator.clipboard.writeText(resTextarea.value);
      ctx.notify({ title: t('response.copied') });
    }
  });

  // Send Request Execution
  async function sendRequest() {
    sendBtn.disabled = true;
    sendBtn.textContent = t('request.sending');

    const res = await executeHttpRequest(requestFromForm(), envVars);
    sendBtn.disabled = false;
    sendBtn.replaceChildren(icon('play', { size: 14 }), t('request.send'));

    droppedNote.hidden = !res.dropped?.length;
    droppedNote.textContent = t('response.dropped', { headers: res.dropped?.join(', ') });
    resPlaceholder.style.display = 'none';
    statusTag.style.display = 'inline-block';
    statusTag.textContent = `${res.status} ${res.error ? t(`failed.${res.error.type}`) : res.statusText}`;
    statusTag.className = `nx-http-status-tag ${res.ok ? 'ok' : 'error'}`;

    timeTag.textContent = `${res.timeMs} ms`;
    sizeTag.textContent = res.sizeBytes > 1024 ? `${(res.sizeBytes / 1024).toFixed(1)} KB` : `${res.sizeBytes} B`;

    if (res.error) {
      diagCard.style.display = 'block';
      diagCard.replaceChildren();
      const isCors = res.error.type === 'cors';
      const isOffline = res.error.type === 'offline';

      const titleEl = h(
        'div',
        { class: 'nx-http-diag-title' },
        isCors ? t('error.corsTitle') : isOffline ? t('error.offlineTitle') : t('error.title'),
      );
      const descEl = h(
        'div',
        { class: 'nx-http-diag-desc' },
        isCors ? t('error.corsDesc') : isOffline ? t('error.offlineDesc') : errorText(res.error, t),
      );
      diagCard.append(titleEl, descEl);

      if (res.error.curl) {
        const curlBox = h(
          'textarea',
          {
            class: 'nx-tool-textarea',
            style: 'height: 80px; margin-top: 6px;',
            readonly: 'true',
            spellcheck: 'false',
          },
          res.error.curl,
        );
        diagCard.append(curlBox);
      }
      resTextarea.value = '';
      resHeadersList.value = '';
    } else {
      diagCard.style.display = 'none';

      // Pretty print if JSON
      let bodyFormatted = res.body;
      try {
        bodyFormatted = JSON.stringify(JSON.parse(res.body), null, 2);
      } catch {
        // keep as raw text
      }
      resTextarea.value = bodyFormatted;

      // Headers text
      const hList = Object.entries(res.headers)
        .map(([k, v]) => `${k}: ${v}`)
        .join('\n');
      resHeadersList.value = hList;
    }
    showResponse(resHeadersBtn.getAttribute('aria-pressed') === 'true');
  }

  sendBtn.addEventListener('click', sendRequest);
  renderSavedRequests();

  return () => {
    root.remove();
  };
}

export const commands = {
  'httpclient.open': (ctx, args) => ctx.commands?.execute?.('shell.launchApp', { appId: 'nexus.httpclient', args }),
  'httpclient.new': (ctx) => ctx.commands?.execute?.('shell.launchApp', { appId: 'nexus.httpclient' }),
};

/** @param {{ type: string, message: string }} error @param {(key: string) => string} t */
const errorText = ({ type, message }, t) => (type === 'url' ? t('error.url') : message);

/** The options of curl that work here. @type {Record<string, string>} */
const CURL_OPTIONS = { '-X': '-X', '--request': '-X', '-H': '-H', '--header': '-H', '-d': '-d', '--data': '-d' };

/**
 * Reads the arguments of curl. Throws an error with a readable text.
 * @param {string[]} args
 * @param {(key: string, vars?: Record<string, unknown>) => string} t
 */
function parseCurl(args, t) {
  let method = '';
  let url = '';
  const headers = new Headers();
  /** @type {string[]} */
  const data = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!arg.startsWith('-')) {
      if (url) throw new Error(t('terminal.oneUrl'));
      url = arg;
      continue;
    }
    // "-XPOST" is the same as "-X POST".
    const isLong = arg.startsWith('--');
    const name = isLong ? arg : arg.slice(0, 2);
    const option = CURL_OPTIONS[name];
    if (!option) throw new Error(t('terminal.unknownOption', { option: arg }));
    const value = !isLong && arg.length > 2 ? arg.slice(2) : args[++i];
    if (value === undefined) throw new Error(t('terminal.missingValue', { option: name }));
    if (option === '-X') {
      method = value.toUpperCase();
    } else if (option === '-H') {
      const [, key, text] = /^([^:]+):\s*(.+)$/.exec(value) ?? [];
      if (!key) throw new Error(t('terminal.badHeader', { header: value }));
      headers.append(key, text);
      // The browser drops some headers, such as Cookie and Host, without an error.
      if (!new Request('http://localhost', { headers: { [key]: text } }).headers.has(key))
        throw new Error(t('terminal.forbiddenHeader', { header: key }));
    } else {
      if (value.startsWith('@')) throw new Error(t('terminal.noFile'));
      data.push(value);
    }
  }
  if (!url) throw new Error(t('terminal.noUrl'));
  if (data.length) {
    method ||= 'POST';
    if (method === 'GET' || method === 'HEAD') throw new Error(t('terminal.noBody', { method }));
    if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/x-www-form-urlencoded');
  }
  return { method: method || 'GET', url, headers: Object.fromEntries(headers), body: data.join('&') };
}

export const terminal = {
  curl: async (ctx, io) => {
    const args = io.args || [];
    if (args.length === 0) {
      io.err('Usage: curl [-X METHOD] [-H "Name: value"] [-d DATA] <url>\n');
      return 1;
    }
    try {
      const res = await executeHttpRequest(parseCurl(args, ctx.i18n.t));
      if (res.error) {
        io.err(`curl: (${res.error.type}) ${errorText(res.error, ctx.i18n.t)}\n`);
        return 1;
      }
      io.out(`${res.body}\n`);
      return 0;
    } catch (err) {
      io.err(`curl: ${String(err?.message || err)}\n`);
      return 1;
    }
  },
};
