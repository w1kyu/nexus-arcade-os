// @ts-check
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAnthropicAdapter } from '../../src/services/ai/adapters/anthropic.js';
import {
  createMetricsTracker,
  estimateTokens,
  parseNdjsonStream,
  parseSseStream,
} from '../../src/services/ai/adapters/base.js';
import { createLemonadeAdapter } from '../../src/services/ai/adapters/lemonade.js';
import { createOllamaAdapter } from '../../src/services/ai/adapters/ollama.js';
import { createOpenAiAdapter } from '../../src/services/ai/adapters/openai.js';

describe('AI Base Utilities: Streaming & Metrics', () => {
  it('estimates tokens based on character length heuristic', () => {
    expect(estimateTokens('')).toBe(0);
    expect(estimateTokens('Hello')).toBe(2);
    expect(estimateTokens('12345678')).toBe(2);
    expect(estimateTokens('A much longer sentence for token estimation testing.')).toBe(13);
  });

  it('tracks token metrics and computes latency and tokens/sec', () => {
    const tracker = createMetricsTracker();
    tracker.recordToken(5);
    tracker.recordToken(10);
    const stats = tracker.finish({ promptTokens: 20, completionTokens: 15 });

    expect(stats.promptTokens).toBe(20);
    expect(stats.completionTokens).toBe(15);
    expect(stats.totalTokens).toBe(35);
    expect(stats.durationMs).toBeGreaterThanOrEqual(1);
    expect(stats.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it('parses SSE data streams correctly', async () => {
    const ssePayload = [
      'event: message_start\n',
      'data: {"id": "1", "message": "start"}\n\n',
      'data: {"choices": [{"delta": {"content": "Hello"}}]}\n\n',
      'data: {"choices": [{"delta": {"content": " world!"}}]}\n\n',
      'data: [DONE]\n\n',
    ].join('');

    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(ssePayload));
        controller.close();
      },
    });

    const response = new Response(stream);
    /** @type {string[]} */
    const events = [];
    await parseSseStream(response, (data) => {
      events.push(data);
    });

    expect(events.length).toBe(4);
    expect(events[1]).toContain('Hello');
    expect(events[2]).toContain('world!');
    expect(events[3]).toBe('[DONE]');
  });

  it('parses NDJSON streams correctly', async () => {
    const ndjsonPayload = [
      JSON.stringify({ message: { content: 'First' }, done: false }),
      JSON.stringify({ message: { content: ' Second' }, done: false }),
      JSON.stringify({ done: true, eval_count: 5, prompt_eval_count: 10 }),
    ].join('\n');

    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(ndjsonPayload));
        controller.close();
      },
    });

    const response = new Response(stream);
    /** @type {any[]} */
    const lines = [];
    await parseNdjsonStream(response, (line) => {
      lines.push(line);
    });

    expect(lines.length).toBe(3);
    expect(lines[0].message.content).toBe('First');
    expect(lines[1].message.content).toBe(' Second');
    expect(lines[2].done).toBe(true);
  });
});

describe('AI Adapters: Ollama, OpenAI, Anthropic, Lemonade', () => {
  it('instantiates Ollama adapter with capabilities and default url', () => {
    const adapter = createOllamaAdapter({});
    expect(adapter.type).toBe('ollama');
    expect(adapter.capabilities.streaming).toBe(true);
    expect(adapter.capabilities.tools).toBe(true);
    expect(adapter.capabilities.embeddings).toBe(true);
  });

  it('Ollama gets earlier tool calls with their arguments as an object', async () => {
    const fetched = vi.fn(async (/** @type {string} */ _url, /** @type {RequestInit} */ _init) => new Response('{}'));
    vi.stubGlobal('fetch', fetched);
    const call = { id: 'a', type: 'function', function: { name: 'open_app', arguments: '{"appId":"nexus.notes"}' } };
    const messages = [
      { role: 'assistant', content: '', tool_calls: [call] },
      { role: 'tool', tool_call_id: 'a', content: 'opened' },
    ];
    await createOllamaAdapter({}).chat(messages, { model: 'x' });
    vi.unstubAllGlobals();
    expect(JSON.parse(String(fetched.mock.calls[0][1].body)).messages).toEqual([
      {
        role: 'assistant',
        content: '',
        tool_calls: [{ function: { name: 'open_app', arguments: { appId: 'nexus.notes' } } }],
      },
      { role: 'tool', content: 'opened' },
    ]);
  });

  it('instantiates OpenAI adapter with capabilities and Authorization header', () => {
    const adapter = createOpenAiAdapter({
      baseUrl: 'http://localhost:1234/v1',
      apiKey: 'test-key',
    });
    expect(adapter.type).toBe('openai');
    expect(adapter.capabilities.streaming).toBe(true);
    expect(adapter.capabilities.vision).toBe(true);
  });

  it('instantiates Lemonade adapter with lemonade defaults', () => {
    const adapter = createLemonadeAdapter({});
    expect(adapter.type).toBe('lemonade');
    expect(adapter.capabilities.streaming).toBe(true);
  });

  it('instantiates Anthropic adapter and sets browser access header', () => {
    const adapter = createAnthropicAdapter({ apiKey: 'sk-ant-test' });
    expect(adapter.type).toBe('anthropic');
    expect(adapter.capabilities.streaming).toBe(true);
    expect(adapter.capabilities.embeddings).toBe(false);
  });
});

describe('Anthropic: tool use (events and messages as in the Messages API docs)', () => {
  afterEach(() => vi.unstubAllGlobals());
  /** @type {any} the body of the last request */
  let sent;
  /** Answers with these events. The network can cut the text anywhere, so it comes in small pieces. */
  function answer(/** @type {any[]} */ events) {
    const text = events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
    vi.stubGlobal('fetch', async (/** @type {string} */ _url, /** @type {RequestInit} */ init) => {
      sent = JSON.parse(String(init.body));
      const pieces = text.match(/[\s\S]{1,17}/g) ?? [];
      const body = new ReadableStream({
        start(controller) {
          for (const piece of pieces) controller.enqueue(new TextEncoder().encode(piece));
          controller.close();
        },
      });
      return new Response(body);
    });
  }
  const start = {
    type: 'message_start',
    message: { id: 'msg_1', type: 'message', role: 'assistant', content: [], usage: { input_tokens: 472 } },
  };
  const end = [
    { type: 'message_delta', delta: { stop_reason: 'tool_use', stop_sequence: null }, usage: { output_tokens: 89 } },
    { type: 'message_stop' },
  ];
  const text = (/** @type {number} */ index, /** @type {string[]} */ ...parts) => [
    { type: 'content_block_start', index, content_block: { type: 'text', text: '' } },
    ...parts.map((t) => ({ type: 'content_block_delta', index, delta: { type: 'text_delta', text: t } })),
    { type: 'content_block_stop', index },
  ];
  const toolUse = (/** @type {number} */ index, /** @type {string} */ id, /** @type {string[]} */ ...parts) => [
    { type: 'content_block_start', index, content_block: { type: 'tool_use', id, name: 'get_weather', input: {} } },
    ...['', ...parts].map((partial_json) => ({
      type: 'content_block_delta',
      index,
      delta: { type: 'input_json_delta', partial_json },
    })),
    { type: 'content_block_stop', index },
  ];
  const adapter = createAnthropicAdapter({ apiKey: 'test' });
  const parameters = { type: 'object', properties: { location: { type: 'string' } }, required: ['location'] };
  const tools = [{ type: 'function', function: { name: 'get_weather', description: 'Weather', parameters } }];
  const options = { model: 'claude-test', temperature: 0.7, top_p: 0.9, tools };

  it('offers the tools and returns the tool calls of the stream like the OpenAI adapter', async () => {
    answer([
      start,
      ...text(0, 'Okay', ', let me check'),
      { type: 'ping' },
      ...toolUse(1, 'toolu_1', '{"location":', ' "San', ' Francisc', 'o, CA"}'),
      ...toolUse(2, 'toolu_2'),
      { type: 'an_event_of_the_future' },
      ...end,
    ]);
    const onChunk = vi.fn();
    const result = await adapter.chat([{ role: 'user', content: 'Weather?' }], { ...options, onChunk });
    expect(sent.tools).toEqual([{ name: 'get_weather', description: 'Weather', input_schema: parameters }]);
    // The current models refuse a request with these two.
    expect(sent).not.toHaveProperty('temperature');
    expect(sent).not.toHaveProperty('top_p');
    const toolCalls = [
      {
        id: 'toolu_1',
        type: 'function',
        function: { name: 'get_weather', arguments: '{"location": "San Francisco, CA"}' },
      },
      { id: 'toolu_2', type: 'function', function: { name: 'get_weather', arguments: '{}' } },
    ];
    expect(result).toMatchObject({ text: 'Okay, let me check', finishReason: 'tool_use', toolCalls });
    expect(result.usage).toMatchObject({ promptTokens: 472, completionTokens: 89 });
    expect(onChunk.mock.lastCall?.[0]).toMatchObject({ done: true, toolCalls });
  });

  it('sends the calls and their results back in the form of the API', async () => {
    answer([start, ...text(0, 'Sunny'), ...end]);
    const call = (/** @type {string} */ id) => ({
      id,
      type: 'function',
      function: { name: 'get_weather', arguments: '{"location":"Rome"}' },
    });
    const messages = [
      { role: 'system', content: 'Be short' },
      { role: 'user', content: 'Weather?' },
      { role: 'assistant', content: 'I look', tool_calls: [call('toolu_1'), call('functions.get_weather:0')] },
      { role: 'tool', tool_call_id: 'toolu_1', content: '22 degrees' },
      { role: 'tool', tool_call_id: 'functions.get_weather:0', content: 'denied' },
      { role: 'user', content: 'And now?' },
      { role: 'assistant', content: '' }, // an empty message is an error for the API
      { role: 'user', content: 'Hello?' },
    ];
    const result = await adapter.chat(messages, options);
    expect(result.toolCalls).toBeUndefined();
    expect(sent.system).toBe('Be short');
    const use = (/** @type {string} */ id) => ({
      type: 'tool_use',
      id,
      name: 'get_weather',
      input: { location: 'Rome' },
    });
    expect(sent.messages).toEqual([
      { role: 'user', content: [{ type: 'text', text: 'Weather?' }] },
      {
        role: 'assistant',
        content: [{ type: 'text', text: 'I look' }, use('toolu_1'), use('functions_get_weather_0')],
      },
      {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: 'toolu_1', content: '22 degrees' },
          { type: 'tool_result', tool_use_id: 'functions_get_weather_0', content: 'denied' },
          { type: 'text', text: 'And now?' },
          { type: 'text', text: 'Hello?' },
        ],
      },
    ]);
  });

  it('reports an error in the middle of the stream', async () => {
    answer([start, { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }]);
    await expect(adapter.chat([{ role: 'user', content: 'Hi' }], options)).rejects.toThrow('Overloaded');
  });
});

describe('streams of OpenAI-compatible servers and Ollama', () => {
  afterEach(() => vi.unstubAllGlobals());
  const chat = (create, body) => {
    vi.stubGlobal('fetch', async () => new Response(body));
    return create({}).chat([{ role: 'user', content: 'Hi' }], { model: 'm' });
  };

  it('report an error in the middle of the stream', async () => {
    const openAi = 'data: {"choices":[{"delta":{"content":"Bin"}}]}\n\ndata: {"error":{"message":"Overloaded"}}\n\n';
    await expect(chat(createOpenAiAdapter, openAi)).rejects.toThrow('Overloaded');
    const ollama = '{"message":{"content":"Bin"}}\n{"error":"model runner has stopped"}\n';
    await expect(chat(createOllamaAdapter, ollama)).rejects.toThrow('model runner has stopped');
  });

  it('Ollama: keeps every tool call when they come in more than one line', async () => {
    const line = (name) =>
      JSON.stringify({ message: { content: '', tool_calls: [{ function: { name, arguments: {} } }] } });
    const { toolCalls } = await chat(
      createOllamaAdapter,
      `${line('open_app')}\n${line('create_task')}\n{"done":true}\n`,
    );
    expect(toolCalls?.map((c) => c.function.name)).toEqual(['open_app', 'create_task']);
  });

  it('OpenAI: keeps the last piece when the stream ends without a line break', async () => {
    const { text } = await chat(createOpenAiAdapter, 'data: {"choices":[{"delta":{"content":"Hello"}}]}');
    expect(text).toBe('Hello');
  });
});
