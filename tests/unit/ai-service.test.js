// @ts-check
import { describe, expect, it, vi } from 'vitest';
import { createEventBus } from '../../src/kernel/bus.js';
import { createAi } from '../../src/services/ai/ai.js';
import { chunkText, cosineSimilarity, createRagService } from '../../src/services/ai/rag.js';
import { decryptApiKey, encryptApiKey } from '../../src/services/ai/security.js';
import { appI18n } from '../helpers/i18n.js';
import { formatToolConfirmation, TOOL_DECLARATIONS } from '../../src/services/ai/tools.js';

function createMockStore() {
  /** @type {Map<string, any>} */
  const map = new Map();
  return {
    async get(/** @type {string} */ key) {
      return map.get(key);
    },
    async set(/** @type {string} */ key, /** @type {any} */ value) {
      map.set(key, value);
    },
    async update(/** @type {string} */ key, /** @type {(old: any) => any} */ change) {
      map.set(key, change(map.get(key)));
      return map.get(key);
    },
    has: (/** @type {string} */ key) => map.has(key),
  };
}

const { t } = await appI18n('system');

describe('AI Security: device-key encryption at rest', () => {
  it('encrypts and decrypts API keys round-trip', async () => {
    const rawKey = 'sk-proj-1234567890abcdef';
    const encrypted = await encryptApiKey(rawKey, null);
    expect(encrypted).not.toBe(rawKey);
    const decrypted = await decryptApiKey(encrypted, null);
    expect(decrypted).toBe(rawKey);
  });

  it('handles empty strings and plain text gracefully', async () => {
    expect(await encryptApiKey('', null)).toBe('');
    expect(await decryptApiKey('', null)).toBe('');
    expect(await decryptApiKey('plain-mock-key', null)).toBe('plain-mock-key');
  });
});

describe('AI Service: Provider Management', () => {
  it('initializes with default presets and isAvailable is false initially', async () => {
    const bus = createEventBus();
    const store = createMockStore();
    const ai = createAi({ bus, store, t });
    await ai.load();

    expect(ai.isAvailable()).toBe(false);
    const profiles = await ai.listProfiles();
    expect(profiles.length).toBeGreaterThanOrEqual(4);
    expect(profiles.some((p) => p.type === 'ollama')).toBe(true);
    expect(profiles.some((p) => p.type === 'openai')).toBe(true);
    expect(profiles.some((p) => p.type === 'anthropic')).toBe(true);
  });

  it('saving an enabled profile updates isAvailable and notifies listeners', async () => {
    const bus = createEventBus();
    const store = createMockStore();
    const ai = createAi({ bus, store, t });
    await ai.load();

    let availabilityNotified = false;
    ai.onAvailabilityChange((available) => {
      availabilityNotified = available;
    });

    const saved = await ai.saveProfile({
      id: 'custom-ollama',
      name: 'My Ollama',
      type: 'ollama',
      baseUrl: 'http://localhost:11434',
      defaultModel: 'mistral:latest',
      enabled: true,
      rawApiKey: 'secret-key-123',
    });

    await ai.setActiveProfile(saved.id);

    expect(ai.isAvailable()).toBe(true);
    expect(availabilityNotified).toBe(true);

    const active = await ai.getActiveProfile();
    expect(active?.id).toBe('custom-ollama');
    expect(active?.apiKey).toBe('secret-key-123');
  });

  it('an empty answer is an error, unless the user stopped it or it calls a tool', async () => {
    const ai = createAi({ bus: createEventBus(), store: createMockStore() });
    await ai.load();
    await ai.saveProfile({ id: 'o', name: 'O', type: 'ollama', baseUrl: '', defaultModel: 'm', enabled: true });
    await ai.setActiveProfile('o');
    const answer = (/** @type {any} */ message) =>
      vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ message, done: true })));
    answer({ content: '' });
    await expect(ai.chat([])).rejects.toThrow('ai.emptyAnswer');
    await expect(ai.chat([], { signal: AbortSignal.abort() })).resolves.toMatchObject({ text: '' });
    answer({ content: '', tool_calls: [{ function: { name: 'list_today_tasks', arguments: {} } }] });
    await expect(ai.chat([])).resolves.toMatchObject({ text: '' });
    vi.unstubAllGlobals();
  });

  it('does not bring the presets back after the last provider was deleted', async () => {
    const store = createMockStore();
    const ai = createAi({ bus: createEventBus(), store });
    await ai.load();
    for (const p of await ai.listProfiles()) await ai.deleteProfile(p.id);
    const later = createAi({ bus: createEventBus(), store });
    await later.load();
    expect(await later.listProfiles()).toEqual([]);
  });

  it('stores the key encrypted when the active provider is switched on or off, and repairs a plain one', async () => {
    const store = createMockStore();
    const ai = createAi({ bus: createEventBus(), store });
    await ai.load();
    await ai.saveProfile({ id: 'p', name: 'P', type: 'openai', baseUrl: 'http://x', enabled: true, rawApiKey: 'sk-1' });
    await ai.setActiveProfile('p');
    const active = /** @type {any} */ (await ai.getActiveProfile());
    await ai.saveProfile({ ...active, enabled: false }); // what the switch in Settings does
    const stored = async () =>
      (await store.get('profiles_config')).profiles.find((/** @type {any} */ p) => p.id === 'p').apiKey;
    expect(await stored()).toMatch(/^(enc|b64):/);
    expect((await ai.getProfile('p'))?.apiKey).toBe('sk-1');

    const config = await store.get('profiles_config');
    config.profiles.find((/** @type {any} */ p) => p.id === 'p').apiKey = 'sk-1';
    const later = createAi({ bus: createEventBus(), store });
    await later.load();
    expect(await stored()).toMatch(/^(enc|b64):/);
    expect((await later.getProfile('p'))?.apiKey).toBe('sk-1');
  });

  it('masks API keys when listing profiles', async () => {
    const bus = createEventBus();
    const store = createMockStore();
    const ai = createAi({ bus, store, t });
    await ai.load();

    await ai.saveProfile({
      id: 'openai-test',
      name: 'OpenAI Test',
      type: 'openai',
      baseUrl: 'https://api.openai.com/v1',
      defaultModel: 'gpt-4o',
      enabled: true,
      rawApiKey: 'sk-super-secret-key',
    });

    const list = await ai.listProfiles();
    const item = list.find((p) => p.id === 'openai-test');
    expect(item).toBeDefined();
    expect(item?.apiKey).toBe('••••••••');
    expect(item?.hasKey).toBe(true);
  });
});

describe('AI Diagnostics', () => {
  it('correctly diagnoses unauthorized (401/403) errors', async () => {
    const bus = createEventBus();
    const store = createMockStore();
    const ai = createAi({ bus, store, t });
    await ai.load();

    const mockProfile = {
      id: 'mock-unauth',
      name: 'Mock',
      type: /** @type {const} */ ('openai'),
      baseUrl: 'http://mock-unauth',
      enabled: true,
    };

    // Override fetch temporarily
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () =>
      /** @type {any} */ ({
        ok: false,
        status: 401,
        statusText: 'Unauthorized',
        text: async () => 'Invalid API key provided',
      });

    try {
      const diag = await ai.testConnection(mockProfile);
      expect(diag.status).toBe('unauthorized');
      expect(diag.message).toContain('Unauthorized');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('correctly diagnoses not found (404) errors', async () => {
    const bus = createEventBus();
    const store = createMockStore();
    const ai = createAi({ bus, store, t });
    await ai.load();

    const mockProfile = {
      id: 'mock-404',
      name: 'Mock 404',
      type: /** @type {const} */ ('openai'),
      baseUrl: 'http://mock-404',
      enabled: true,
    };

    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () =>
      /** @type {any} */ ({
        ok: false,
        status: 404,
        statusText: 'Not Found',
        text: async () => 'Route not found',
      });

    try {
      const diag = await ai.testConnection(mockProfile);
      expect(diag.status).toBe('not_found');
      expect(diag.message).toContain('Endpoint not found');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('reports ok with model list and latency on success', async () => {
    const bus = createEventBus();
    const store = createMockStore();
    const ai = createAi({ bus, store, t });
    await ai.load();

    const mockProfile = {
      id: 'mock-ok',
      name: 'Mock OK',
      type: /** @type {const} */ ('openai'),
      baseUrl: 'http://mock-ok',
      defaultModel: 'gpt-4o',
      enabled: true,
    };

    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () =>
      /** @type {any} */ ({
        ok: true,
        status: 200,
        json: async () => ({
          data: [{ id: 'gpt-4o' }, { id: 'gpt-4o-mini' }],
        }),
      });

    try {
      const diag = await ai.testConnection(mockProfile);
      expect(diag.status).toBe('ok');
      expect(diag.models).toEqual(['gpt-4o', 'gpt-4o-mini']);
      expect(diag.latencyMs).toBeGreaterThanOrEqual(0);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe('RAG Knowledge & Text Chunking', () => {
  it('two tabs share one index: a cleared document does not come back', async () => {
    const store = createMockStore();
    const embedder = { embed: async (/** @type {string[]} */ texts) => texts.map(() => [1, 0]) };
    const tab = () => createRagService({ store, getEmbedder: () => embedder, t });
    const fs = {
      exists: async () => true,
      walk: async (/** @type {string} */ path) => [{ type: 'file', name: 'n.md', path: `${path}/n.md` }],
      readFile: async (/** @type {string} */ path) => `text of ${path}`,
    };
    const [a, b] = [tab(), tab()];
    await a.indexFolder(fs, '/private');
    expect((await b.getStatus()).documentCount).toBe(1);
    await a.clearIndex();
    expect(await b.search('text')).toEqual([]);
    await b.indexFolder(fs, '/school');
    await a.indexFolder(fs, '/work');
    expect((await b.search('text')).map((r) => r.chunk.docPath)).toEqual(['/school/n.md', '/work/n.md']);
    // A folder whose name starts with the same letters is another folder.
    await a.indexFolder(fs, '/work 2');
    await a.indexFolder(fs, '/work');
    expect((await b.getStatus()).documentCount).toBe(3);
  });

  it('splits text into chunks with overlap', () => {
    const sample =
      'First paragraph about AI systems.\n\nSecond paragraph discussing neural networks and embeddings in Nexus Arcade OS.\n\nThird paragraph about vector similarity search.';
    const chunks = chunkText(sample, 60, 15);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.join(' ')).toContain('First paragraph');
    expect(chunks.join(' ')).toContain('vector similarity search');
  });

  it('computes cosine similarity accurately', () => {
    const v1 = [1, 0, 0];
    const v2 = [1, 0, 0];
    const v3 = [0, 1, 0];
    const v4 = [0.7071, 0.7071, 0];

    expect(cosineSimilarity(v1, v2)).toBeCloseTo(1.0, 4);
    expect(cosineSimilarity(v1, v3)).toBeCloseTo(0.0, 4);
    expect(cosineSimilarity(v1, v4)).toBeCloseTo(0.7071, 2);
    expect(cosineSimilarity([], [])).toBe(0);
  });
});

describe('OS Tools & Execution', () => {
  it('exposes declared tools with schemas and confirmation metadata', async () => {
    expect(TOOL_DECLARATIONS.length).toBeGreaterThanOrEqual(8);
    const createNote = TOOL_DECLARATIONS.find((t) => t.name === 'create_note');
    expect(createNote).toBeDefined();
    expect(createNote?.isReadOnly).toBe(false);

    const searchNotes = TOOL_DECLARATIONS.find((t) => t.name === 'search_notes');
    expect(searchNotes).toBeDefined();
    expect(searchNotes?.isReadOnly).toBe(true);

    const summary = formatToolConfirmation('create_note', { title: 'Test Note', content: 'Hello' }, t);
    expect(summary.title).toBe('Create Note');
    expect(summary.summary).toContain('Test Note');
    expect(summary.isReadOnly).toBe(false);
    const german = formatToolConfirmation(
      'create_task',
      { title: 'Lesen', priority: 'high' },
      (await appI18n('system', 'de')).t,
    );
    expect(german).toMatchObject({ title: 'Aufgabe erstellen', details: 'Priorität: hoch · Fällig: heute' });
  });
});
