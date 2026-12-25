// @ts-check
// Diagnostic test connection utility for AI provider profiles.

/**
 * @typedef {object} DiagnosticResult
 * @property {'ok' | 'offline' | 'unreachable' | 'cors_blocked' | 'unauthorized' | 'not_found' | 'error'} status
 * @property {string} message
 * @property {number} [latencyMs]
 * @property {string[]} [models]
 * @property {string} [details]
 */

/**
 * Tests connection to a provider adapter and diagnoses failure reasons.
 * @param {any} adapter
 * @param {object} profile
 * @param {string} [profile.baseUrl]
 * @param {string} [profile.type]
 * @param {string} [profile.defaultModel]
 * @param {(key: string, vars?: Record<string, unknown>) => string} t system messages
 * @returns {Promise<DiagnosticResult>}
 */
export async function testProviderConnection(adapter, profile, t) {
  if (typeof window !== 'undefined' && typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      status: 'offline',
      message: t('ai.test.offline'),
    };
  }

  const startTime = Date.now();
  const baseUrl = profile.baseUrl || 'endpoint';

  try {
    const models = await adapter.listModels();
    const latencyMs = Date.now() - startTime;
    const modelNames = models.map((/** @type {any} */ m) => m.name || m.id);

    let details = t('ai.test.found', { count: modelNames.length, ms: latencyMs });
    if (profile.defaultModel) {
      const hasDefault = modelNames.includes(profile.defaultModel);
      if (!hasDefault && modelNames.length > 0) {
        details += ` ${t('ai.test.noDefault', { model: profile.defaultModel })}`;
      }
    }

    return {
      status: 'ok',
      message: t('ai.test.ok', { ms: latencyMs }),
      latencyMs,
      models: modelNames,
      details,
    };
  } catch (err) {
    const latencyMs = Date.now() - startTime;
    const error = /** @type {Error} */ (err);
    const msg = error.message || String(error);

    // 401 / 403 Unauthorized
    if (msg.includes('401') || msg.includes('403') || msg.toLowerCase().includes('unauthorized')) {
      return {
        status: 'unauthorized',
        message: t('ai.test.unauthorized'),
        latencyMs,
        details: msg,
      };
    }

    // 404 Not Found
    if (msg.includes('404') || msg.toLowerCase().includes('not found')) {
      return {
        status: 'not_found',
        message: t('ai.test.notFound'),
        latencyMs,
        details: msg,
      };
    }

    // Network / CORS / Mixed-Content errors
    if (
      msg.toLowerCase().includes('failed to fetch') ||
      msg.toLowerCase().includes('networkerror') ||
      msg.toLowerCase().includes('load failed')
    ) {
      const isHttps = typeof window !== 'undefined' && window.location.protocol === 'https:';
      const isRemoteHttp =
        baseUrl.startsWith('http://') && !baseUrl.includes('localhost') && !baseUrl.includes('127.0.0.1');

      if (isHttps && isRemoteHttp) {
        return {
          status: 'cors_blocked',
          message: t('ai.test.mixed'),
          latencyMs,
          details: t('ai.test.mixedHelp'),
        };
      }

      if (profile.type === 'ollama') {
        return {
          status: 'cors_blocked',
          message: t('ai.test.cors'),
          latencyMs,
          details: t('ai.test.corsHelp'),
        };
      }

      return {
        status: 'unreachable',
        message: t('ai.test.unreachable'),
        latencyMs,
        details: t('ai.test.unreachableHelp', { url: baseUrl, origin: globalThis.location?.origin ?? '' }),
      };
    }

    return {
      status: 'error',
      message: t('ai.test.failed'),
      latencyMs,
      details: msg,
    };
  }
}
