// @ts-check
// HTTP Client core logic: variable interpolation, curl & fetch generators,
// request execution, and CORS/offline diagnostics.

/**
 * Replaces `{{varName}}` with values from the environment dictionary.
 * @param {string} str
 * @param {Record<string, string>} vars
 */
export function interpolateVariables(str, vars = {}) {
  if (!str) return '';
  return str.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_, key) => {
    return key in vars ? vars[key] : `{{${key}}}`;
  });
}

/**
 * Builds the request from the text of the Params, Headers and Auth tabs.
 * @param {{ method: string, url: string, params?: string, headers?: string, body?: string, authType?: string, secret?: string }} form
 * @param {Record<string, string>} [vars] used for Basic auth, which hides the names of variables
 */
export function buildRequest({ method, url, params = '', headers = '', body, authType, secret = '' }, vars = {}) {
  /** Splits lines at the first separator. @param {string} text @param {string} separator */
  const pairs = (text, separator) =>
    text
      .split('\n')
      .map((line) => [line, line.indexOf(separator)])
      .filter(([, at]) => at > 0)
      .map(([line, at]) => [line.slice(0, at).trim(), line.slice(at + 1).trim()]);

  // Variables such as {{limit}} must stay readable for interpolateVariables().
  const encode = (/** @type {string} */ part) =>
    part.replace(/\{\{.*?\}\}|[^{]+|\{/g, (s) => (s.startsWith('{{') ? s : encodeURIComponent(s)));
  const query = pairs(params, '=')
    .map(([key, value]) => `${encode(key)}=${encode(value)}`)
    .join('&');
  const [base, hash] = url.split(/(?=#)/);
  const all = Object.fromEntries(pairs(headers, ':'));
  const text = secret.trim();
  if (authType === 'bearer' && text) all.Authorization = `Bearer ${text}`;
  if (authType === 'basic' && text) {
    const bytes = new TextEncoder().encode(interpolateVariables(text, vars));
    all.Authorization = `Basic ${btoa(String.fromCharCode(...bytes))}`;
  }
  return {
    method,
    url: query ? `${base}${base.includes('?') ? '&' : '?'}${query}${hash ?? ''}` : url,
    headers: all,
    body,
  };
}

/**
 * Generates a curl command string from a request configuration.
 * @param {object} req
 * @param {string} req.method
 * @param {string} req.url
 * @param {Record<string, string>} [req.headers]
 * @param {string} [req.body]
 */
export function generateCurlSnippet(req) {
  let cmd = `curl -X ${req.method} "${req.url}"`;
  if (req.headers) {
    for (const [k, v] of Object.entries(req.headers)) {
      if (k && v) cmd += ` \\\n  -H "${k}: ${v}"`;
    }
  }
  if (req.body && req.method !== 'GET' && req.method !== 'HEAD') {
    const escaped = req.body.replace(/"/g, '\\"');
    cmd += ` \\\n  -d "${escaped}"`;
  }
  return cmd;
}

/**
 * Generates a JavaScript fetch() code snippet.
 * @param {object} req
 * @param {string} req.method
 * @param {string} req.url
 * @param {Record<string, string>} [req.headers]
 * @param {string} [req.body]
 */
export function generateFetchSnippet(req) {
  const options = {
    method: req.method,
    headers: req.headers || {},
  };
  if (req.body && req.method !== 'GET' && req.method !== 'HEAD') {
    // @ts-ignore
    options.body = req.body;
  }
  return `fetch("${req.url}", ${JSON.stringify(options, null, 2)})\n  .then(res => res.json())\n  .then(data => console.log(data))\n  .catch(err => console.error(err));`;
}

/**
 * Executes an HTTP request with timing, status, and honest diagnostics.
 * @param {object} req
 * @param {string} req.method
 * @param {string} req.url
 * @param {Record<string, string>} [req.headers]
 * @param {string} [req.body]
 * @param {Record<string, string>} [envVars]
 */
export async function executeHttpRequest(req, envVars = {}) {
  const resolvedUrl = interpolateVariables(req.url, envVars);
  const resolvedHeaders = {};
  if (req.headers) {
    for (const [k, v] of Object.entries(req.headers)) {
      if (k.trim()) {
        resolvedHeaders[interpolateVariables(k, envVars)] = interpolateVariables(v, envVars);
      }
    }
  }
  const resolvedBody = req.body ? interpolateVariables(req.body, envVars) : undefined;

  // Without this, "example.com" is a path of Nexus, and its own start page comes back as the answer.
  if (!/^https?:\/\//i.test(resolvedUrl)) {
    return {
      ok: false,
      status: 0,
      statusText: 'Invalid URL',
      timeMs: 0,
      sizeBytes: 0,
      headers: {},
      body: '',
      error: { type: 'url', message: `The URL "${resolvedUrl}" must start with http:// or https://` },
    };
  }

  const startTime = performance.now();
  /** Headers that the browser takes out without an error, such as Cookie and Host. @type {string[]} */
  let dropped = [];

  // Offline check
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      ok: false,
      status: 0,
      statusText: 'Offline',
      timeMs: 0,
      sizeBytes: 0,
      headers: {},
      body: '',
      error: {
        type: 'offline',
        message: 'The system is currently offline. No network requests can be sent.',
      },
    };
  }

  try {
    const init = {
      method: req.method,
      headers: resolvedHeaders,
    };
    if (resolvedBody && req.method !== 'GET' && req.method !== 'HEAD') {
      init.body = resolvedBody;
    }

    const allowed = new Request(resolvedUrl, init).headers;
    dropped = Object.keys(resolvedHeaders).filter((name) => !allowed.has(name));
    const res = await fetch(resolvedUrl, init);
    const duration = Math.round(performance.now() - startTime);

    /** @type {Record<string, string>} */
    const resHeaders = {};
    res.headers.forEach((v, k) => {
      resHeaders[k] = v;
    });

    const blob = await res.blob();
    const sizeBytes = blob.size;
    const text = await blob.text();
    const contentType = res.headers.get('content-type') || '';

    return {
      ok: res.ok,
      status: res.status,
      statusText: res.statusText || 'OK',
      timeMs: duration,
      sizeBytes,
      contentType,
      headers: resHeaders,
      body: text,
      url: resolvedUrl,
      dropped,
    };
  } catch (err) {
    const duration = Math.round(performance.now() - startTime);
    const isCors = err instanceof TypeError && String(err.message).toLowerCase().includes('failed to fetch');

    return {
      ok: false,
      status: 0,
      statusText: isCors ? 'CORS / Network Error' : 'Request Failed',
      timeMs: duration,
      sizeBytes: 0,
      headers: {},
      body: '',
      dropped,
      error: {
        type: isCors ? 'cors' : 'network',
        message: isCors
          ? 'Cross-Origin Request Blocked: The target server did not include "Access-Control-Allow-Origin" headers, or the browser blocked the request. You can copy the curl command to run it in a native shell.'
          : String(err?.message || err),
        curl: generateCurlSnippet({
          method: req.method,
          url: resolvedUrl,
          headers: resolvedHeaders,
          body: resolvedBody,
        }),
      },
    };
  }
}
