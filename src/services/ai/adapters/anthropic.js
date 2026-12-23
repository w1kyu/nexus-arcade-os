// @ts-check
// Adapter for Anthropic Messages API.
// Requires `anthropic-dangerous-direct-browser-access: true` when running client-side.
import { createMetricsTracker, estimateTokens, parseSseStream } from './base.js';

const KNOWN_MODELS = [
  { id: 'claude-3-5-sonnet-20241022', name: 'Claude 3.5 Sonnet' },
  { id: 'claude-3-5-haiku-20241022', name: 'Claude 3.5 Haiku' },
  { id: 'claude-3-opus-20240229', name: 'Claude 3 Opus' },
  { id: 'claude-3-haiku-20240307', name: 'Claude 3 Haiku' },
];

/** The API refuses other characters in the id of a tool call; an id can come from another provider. @param {string} id */
const toolId = (id) => id.replace(/[^\w-]/g, '_');

/**
 * The content of an OpenAI-style message as blocks of the Messages API, which refuses empty text.
 * @param {ChatMessage} m
 */
function toBlocks(m) {
  if (m.role === 'tool')
    return [{ type: 'tool_result', tool_use_id: toolId(m.tool_call_id ?? ''), content: m.content }];
  const blocks = [];
  for (const part of Array.isArray(m.content) ? m.content : [{ type: 'text', text: m.content }]) {
    if (part.type === 'text' && part.text?.trim()) {
      blocks.push({ type: 'text', text: part.text });
    } else if (part.type === 'image_url') {
      // Extract data URI media type and base64
      const match = /^data:(image\/[a-zA-Z]+);base64,(.+)$/.exec(part.image_url?.url ?? '');
      if (match) blocks.push({ type: 'image', source: { type: 'base64', media_type: match[1], data: match[2] } });
    }
  }
  for (const { id, function: fn } of m.tool_calls ?? [])
    blocks.push({ type: 'tool_use', id: toolId(id), name: fn.name, input: JSON.parse(fn.arguments) });
  return blocks;
}

/**
 * @typedef {{ role: string, content: string | any[], tool_calls?: any[], tool_call_id?: string }} ChatMessage
 */

/**
 * @param {object} config
 * @param {string} [config.baseUrl]
 * @param {string} [config.apiKey]
 * @param {Record<string, string>} [config.extraHeaders]
 */
export function createAnthropicAdapter(config) {
  const baseUrl = (config.baseUrl || 'https://api.anthropic.com').replace(/\/+$/, '');
  const apiKey = config.apiKey || '';
  const extraHeaders = config.extraHeaders || {};

  function getHeaders() {
    /** @type {Record<string, string>} */
    const headers = {
      'Content-Type': 'application/json',
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
      ...extraHeaders,
    };
    if (apiKey) {
      headers['x-api-key'] = apiKey;
    }
    return headers;
  }

  const capabilities = {
    streaming: true,
    tools: true,
    vision: true,
    embeddings: false,
    jsonMode: true,
  };

  return {
    type: 'anthropic',
    capabilities,

    async listModels() {
      const res = await fetch(`${baseUrl}/v1/models`, { headers: getHeaders() });
      if (res.status === 404) return KNOWN_MODELS; // a proxy without this endpoint
      if (!res.ok) throw new Error(`Anthropic listModels failed: HTTP ${res.status}`);
      const data = await res.json();
      if (!Array.isArray(data.data) || !data.data.length) return KNOWN_MODELS;
      return data.data.map((/** @type {any} */ m) => ({
        id: m.id,
        name: m.display_name || m.id,
      }));
    },

    /**
     * @param {ChatMessage[]} messages
     * @param {object} options
     * @param {string} options.model
     * @param {number} [options.temperature] not sent
     * @param {number} [options.top_p] not sent
     * @param {number} [options.max_tokens]
     * @param {any[]} [options.tools]
     * @param {AbortSignal} [options.signal]
     * @param {(token: string) => void} [options.onToken]
     * @param {(chunk: { delta: string, text: string, done: boolean, usage?: any, toolCalls?: any[] }) => void} [options.onChunk]
     */
    async chat(messages, options) {
      const metrics = createMetricsTracker();
      const model = options.model || 'claude-3-5-sonnet-20241022';

      // Extract system messages to top-level system parameter
      let systemPrompt = '';
      /** @type {Array<{ role: 'user' | 'assistant', content: any[] }>} */
      const anthropicMessages = [];

      for (const m of messages) {
        if (m.role === 'system') {
          systemPrompt += (systemPrompt ? '\n\n' : '') + (typeof m.content === 'string' ? m.content : '');
          continue;
        }

        const role = m.role === 'assistant' ? 'assistant' : 'user';
        const content = toBlocks(m);
        if (!content.length) continue;
        // Merge consecutive messages of the same role
        const last = anthropicMessages[anthropicMessages.length - 1];
        if (last?.role === role) last.content.push(...content);
        else anthropicMessages.push({ role, content });
      }

      if (anthropicMessages.length === 0) {
        anthropicMessages.push({ role: 'user', content: [{ type: 'text', text: 'Hello' }] });
      }

      // No temperature and top_p: the current models refuse a request that sets them.
      const body = {
        model,
        messages: anthropicMessages,
        max_tokens: options.max_tokens || 4096,
        stream: true,
        ...(systemPrompt ? { system: systemPrompt } : {}),
        ...(options.tools?.length
          ? {
              tools: options.tools.map(({ function: fn }) => ({
                name: fn.name,
                description: fn.description,
                input_schema: fn.parameters,
              })),
            }
          : {}),
      };

      const res = await fetch(`${baseUrl}/v1/messages`, {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify(body),
        signal: options.signal,
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(`Anthropic chat failed (HTTP ${res.status}): ${errText || res.statusText}`);
      }

      let fullText = '';
      let finishReason = 'stop';
      let reportedUsage = { promptTokens: 0, completionTokens: 0 };

      /** @type {Map<number, { id: string, name: string, arguments: string }>} by the index of the content block */
      const toolUses = new Map();

      await parseSseStream(
        res,
        (data) => {
          let parsed;
          try {
            parsed = JSON.parse(data);
          } catch {
            return; // Ignore parse errors on individual SSE chunks
          }
          const { type, index, delta, content_block: block } = parsed;
          if (type === 'error') {
            throw new Error(`Anthropic chat failed: ${parsed.error?.message || parsed.error?.type}`);
          } else if (type === 'message_start' && parsed.message?.usage) {
            reportedUsage.promptTokens = parsed.message.usage.input_tokens || 0;
          } else if (type === 'content_block_start' && block?.type === 'tool_use') {
            toolUses.set(index, { id: block.id, name: block.name, arguments: '' });
          } else if (type === 'content_block_delta' && delta?.type === 'input_json_delta') {
            const toolUse = toolUses.get(index);
            if (toolUse) toolUse.arguments += delta.partial_json;
          } else if (type === 'content_block_delta' && delta?.text) {
            fullText += delta.text;
            metrics.recordToken(1);
            options.onToken?.(delta.text);
            options.onChunk?.({ delta: delta.text, text: fullText, done: false });
          } else if (type === 'message_delta') {
            if (parsed.usage?.output_tokens) reportedUsage.completionTokens = parsed.usage.output_tokens;
            if (delta?.stop_reason) finishReason = delta.stop_reason;
          }
        },
        options.signal,
      );

      const toolCalls = toolUses.size
        ? [...toolUses.values()].map((tool) => ({
            id: tool.id,
            type: 'function',
            function: { name: tool.name, arguments: tool.arguments || '{}' },
          }))
        : undefined;

      if (!reportedUsage.promptTokens && !reportedUsage.completionTokens) {
        reportedUsage = {
          promptTokens: estimateTokens(systemPrompt + JSON.stringify(anthropicMessages)),
          completionTokens: estimateTokens(fullText),
        };
      }

      const stats = metrics.finish(reportedUsage);
      options.onChunk?.({
        delta: '',
        text: fullText,
        done: true,
        usage: {
          promptTokens: stats.promptTokens,
          completionTokens: stats.completionTokens,
          totalTokens: stats.totalTokens,
        },
        toolCalls,
      });

      return {
        text: fullText,
        toolCalls,
        finishReason,
        usage: {
          promptTokens: stats.promptTokens,
          completionTokens: stats.completionTokens,
          totalTokens: stats.totalTokens,
        },
        stats,
      };
    },

    /**
     * Anthropic does not provide an embeddings endpoint.
     */
    async embed() {
      throw new Error(
        'Anthropic does not offer an embeddings endpoint. Use Ollama or an OpenAI-compatible server for embeddings.',
      );
    },
  };
}
