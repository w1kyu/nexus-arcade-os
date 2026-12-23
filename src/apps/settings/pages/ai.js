// @ts-check
// Settings page for AI Workspace: providers, encryption, diagnostics, and RAG knowledge.
import { h, icon } from '../../../ui/dom.js';
import { openModal } from '../../../ui/overlay.js';
import { group, infoRow } from '../form.js';

/** @type {import('./types.js').Page} */
export const ai = {
  id: 'ai',
  icon: 'bot',
  keys: [],
  async render(pc) {
    const { ctx, t } = pc;
    const aiService = ctx.ai;

    if (!aiService) {
      return [infoRow(t('pages.ai.title'), t('ai.notAvailable'))];
    }

    const profiles = await aiService.listProfiles();
    const activeProfile = await aiService.getActiveProfile();
    const stats = aiService.getStats();
    const ragStatus = await aiService.rag?.getStatus();

    /** @type {Map<string, { status: string, message: string, details?: string }>} */
    const testResults = new Map();

    // ─── 1. Active Provider Group ──────────────────────────────────────
    const activeSelect = h(
      'select',
      {
        id: 'ai-active-provider-select',
        'aria-label': t('ai.activeProfile'),
        class: 'nx-select',
        dataset: { testid: 'settings-active-provider' },
        onchange: async (e) => {
          const id = /** @type {HTMLSelectElement} */ (e.target).value;
          await aiService.setActiveProfile(id);
          pc.toast(t('ai.activeChanged'));
          pc.refresh();
        },
      },
      ...profiles.map((p) =>
        h('option', { value: p.id, selected: activeProfile?.id === p.id }, `${p.name} (${p.type})`),
      ),
    );

    const activeToggle = h('input', {
      type: 'checkbox',
      role: 'switch',
      'aria-label': t('ai.enabledLabel'),
      checked: activeProfile?.enabled ?? false,
      dataset: { testid: 'settings-active-toggle' },
      onchange: async (e) => {
        if (!activeProfile) return;
        activeProfile.enabled = /** @type {HTMLInputElement} */ (e.target).checked;
        await aiService.saveProfile(activeProfile);
        pc.toast(activeProfile.enabled ? t('ai.turnedOn') : t('ai.turnedOff'));
        pc.refresh();
      },
    });

    const activeRow = infoRow(
      t('ai.activeProfile'),
      activeProfile
        ? `${activeProfile.baseUrl} · ${t('ai.modelShort')}: ${activeProfile.defaultModel || t('ai.default')}`
        : t('ai.noActive'),
      h('label', { class: 'nx-toggle nx-set-switch' }, activeToggle, h('span')),
      activeSelect,
    );

    // ─── 2. Saved Provider Profiles List ──────────────────────────────
    const profileCards = [];
    for (const p of profiles) {
      const diag = testResults.get(p.id);

      const testBtn = h(
        'button',
        {
          type: 'button',
          class: 'nx-btn',
          dataset: { testid: `btn-test-profile-${p.id}` },
          onclick: async (e) => {
            const btn = /** @type {HTMLButtonElement} */ (e.target);
            btn.disabled = true;
            btn.textContent = t('ai.testing');
            try {
              const res = await aiService.testConnection(p.id);
              testResults.set(p.id, res);
              pc.toast(res.message);
            } catch (err) {
              const error = /** @type {Error} */ (err);
              testResults.set(p.id, { status: 'error', message: error.message });
            } finally {
              btn.disabled = false;
              btn.textContent = t('ai.test');
              pc.refresh();
            }
          },
        },
        t('ai.test'),
      );

      const editBtn = h(
        'button',
        {
          type: 'button',
          class: 'nx-btn',
          onclick: () => showEditProfileModal(p),
        },
        t('ai.edit'),
      );

      const deleteBtn = h(
        'button',
        {
          type: 'button',
          class: 'nx-btn is-danger',
          onclick: async () => {
            const confirmed = await pc.confirm(t('ai.confirmDelete', { name: p.name }), { danger: true });
            if (confirmed) {
              await aiService.deleteProfile(p.id);
              pc.toast(t('ai.deleted', { name: p.name }));
              pc.refresh();
            }
          },
        },
        t('ai.delete'),
      );

      const statusBadge = diag
        ? h(
            'div',
            {
              style: `margin-top: 6px; padding: 6px 10px; border-radius: 4px; font-size: 12px; font-family: monospace; ${
                diag.status === 'ok'
                  ? 'background: rgba(34, 197, 94, 0.15); color: #4ade80;'
                  : 'background: rgba(239, 68, 68, 0.15); color: #f87171;'
              }`,
            },
            `${diag.status.toUpperCase()}: ${diag.message}${diag.details ? ` (${diag.details})` : ''}`,
          )
        : null;

      profileCards.push(
        h(
          'div',
          { class: 'nx-set-row nx-ai-profile-card' },
          h(
            'div',
            { class: 'nx-set-text' },
            h('span', { class: 'nx-set-label', text: p.name }),
            h(
              'p',
              { class: 'nx-set-desc' },
              `${p.type.toUpperCase()} · ${p.baseUrl} · ${t(p.hasKey ? 'ai.hasKey' : 'ai.noKey')} · ${t(p.enabled ? 'ai.enabled' : 'ai.disabled')}`,
            ),
            statusBadge,
          ),
          h('div', { class: 'nx-set-control' }, testBtn, editBtn, deleteBtn),
        ),
      );
    }

    const addProfileBtn = h(
      'button',
      {
        type: 'button',
        class: 'nx-btn is-primary',
        style: 'margin-top: 8px;',
        dataset: { testid: 'btn-add-profile' },
        onclick: () => showAddProfileModal(),
      },
      icon('plus', { size: 14 }),
      t('ai.add'),
    );

    // ─── 3. Knowledge Base (RAG) ───────────────────────────────────────
    const ragInfo = infoRow(
      t('ai.index'),
      ragStatus
        ? t('ai.indexText', {
            chunks: ragStatus.chunkCount,
            notes: ragStatus.documentCount,
            date: ragStatus.lastIndexedAt ? ctx.i18n.dateTime(ragStatus.lastIndexedAt) : t('ai.never'),
          })
        : t('ai.indexReady'),
      h(
        'button',
        {
          type: 'button',
          class: 'nx-btn',
          dataset: { testid: 'btn-index-notes' },
          onclick: async (e) => {
            const btn = /** @type {HTMLButtonElement} */ (e.target);
            btn.disabled = true;
            btn.textContent = t('ai.indexing');
            try {
              const res = await aiService.rag.indexFolder(pc.ctx.fs, `${pc.ctx.fs.home}/Documents/Notes`);
              pc.toast(t('ai.indexed', { notes: res.indexedDocs, chunks: res.indexedChunks }));
            } catch (err) {
              const error = /** @type {Error} */ (err);
              pc.toast(t('ai.indexFailed', { error: error.message }));
            } finally {
              btn.disabled = false;
              btn.textContent = t('ai.indexNotes');
              pc.refresh();
            }
          },
        },
        t('ai.indexNotes'),
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'nx-btn is-danger',
          onclick: async () => {
            await aiService.rag.clearIndex();
            pc.toast(t('ai.indexCleared'));
            pc.refresh();
          },
        },
        t('ai.clearIndex'),
      ),
    );

    // ─── 4. Privacy & Statistics ───────────────────────────────────────
    const privacyNotice = infoRow(t('ai.privacy'), t('ai.privacyText'));

    const statsInfo = infoRow(
      t('ai.stats'),
      t('ai.statsText', {
        requests: stats.totalRequests,
        in: stats.totalTokensIn,
        out: stats.totalTokensOut,
        latency: stats.averageLatencyMs,
      }),
    );

    // ─── Modals for Add / Edit Profile ─────────────────────────────────
    function showAddProfileModal() {
      showProfileForm(
        {
          id: `profile-${Date.now()}`,
          name: t('ai.newName'),
          type: 'ollama',
          baseUrl: 'http://localhost:11434',
          defaultModel: 'llama3:latest',
          enabled: true,
        },
        t('ai.addTitle'),
      );
    }

    async function showEditProfileModal(profile) {
      const fullProfile = await aiService.getProfile(profile.id);
      showProfileForm(fullProfile || profile, t('ai.editTitle'));
    }

    function showProfileForm(initial, title) {
      const nameInput = h('input', { id: 'ai-profile-name', class: 'nx-input', value: initial.name || '' });
      const typeSelect = h(
        'select',
        { id: 'ai-profile-type', class: 'nx-select' },
        h('option', { value: 'ollama', selected: initial.type === 'ollama' }, 'Ollama (Native API)'),
        h('option', { value: 'openai', selected: initial.type === 'openai' }, 'OpenAI / LM Studio / OpenRouter'),
        h('option', { value: 'lemonade', selected: initial.type === 'lemonade' }, 'Lemonade'),
        h('option', { value: 'anthropic', selected: initial.type === 'anthropic' }, 'Anthropic Claude'),
      );
      const urlInput = h('input', { id: 'ai-profile-endpoint', class: 'nx-input', value: initial.baseUrl || '' });
      const keyInput = h('input', {
        id: 'ai-profile-key',
        class: 'nx-input',
        type: 'password',
        placeholder: initial.apiKey ? '••••••••' : t('ai.keyPlaceholder'),
        value: initial.apiKey || '',
      });
      const modelInput = h('input', { id: 'ai-profile-model', class: 'nx-input', value: initial.defaultModel || '' });
      const enabledCheckbox = h('input', { type: 'checkbox', checked: initial.enabled });

      const testResultEl = h('div', {
        id: 'ai-test-result',
        role: 'status',
        style: 'font-size: 12px; margin-top: 4px;',
      });

      const testBtn = h(
        'button',
        {
          type: 'button',
          class: 'nx-btn',
          onclick: async () => {
            testBtn.disabled = true;
            testBtn.textContent = t('ai.testing');
            try {
              const res = await aiService.testConnection({
                ...initial,
                type: /** @type {any} */ (typeSelect.value),
                baseUrl: urlInput.value.trim(),
                apiKey: keyInput.value.trim(),
                defaultModel: modelInput.value.trim(),
              });
              testResultEl.textContent = `${res.message}${res.details ? ` (${res.details})` : ''}`;
              testResultEl.style.color =
                res.status === 'ok' ? 'var(--color-success, #4ade80)' : 'var(--color-danger, #f87171)';
            } catch (err) {
              const error = /** @type {Error} */ (err);
              testResultEl.textContent = t('ai.error', { error: error.message });
              testResultEl.style.color = 'var(--color-danger, #f87171)';
            } finally {
              testBtn.disabled = false;
              testBtn.textContent = t('ai.testConnection');
            }
          },
        },
        t('ai.testConnection'),
      );

      const field = (/** @type {string} */ label, /** @type {HTMLElement} */ control) =>
        h('label', { class: 'nx-field' }, h('span', { text: label }), control);

      void openModal({
        title,
        body: h(
          'div',
          { style: 'display: grid; gap: 12px;' },
          field(t('ai.name'), nameInput),
          field(t('ai.type'), typeSelect),
          field(t('ai.url'), urlInput),
          field(t('ai.key'), keyInput),
          field(t('ai.model'), modelInput),
          h(
            'label',
            { style: 'font-size: 12px; display: flex; align-items: center; gap: 6px;' },
            enabledCheckbox,
            t('ai.enabled'),
          ),
          h('div', {}, testBtn),
          testResultEl,
        ),
        dismissValue: false,
        actions: [
          { label: t('confirm.cancel'), value: false },
          {
            label: t('ai.save'),
            value: true,
            variant: 'primary',
            accept: async () => {
              const rawKey = keyInput.value.trim();
              await aiService.saveProfile({
                ...initial, // the form does not show the extra headers and the custom models
                name: nameInput.value.trim() || 'AI Provider',
                type: /** @type {any} */ (typeSelect.value),
                baseUrl: urlInput.value.trim(),
                apiKey: rawKey,
                rawApiKey: rawKey === '••••••••' ? undefined : rawKey,
                defaultModel: modelInput.value.trim(),
                enabled: enabledCheckbox.checked,
              });
              return true;
            },
          },
        ],
      }).then((saved) => {
        if (!saved) return;
        pc.toast(t('ai.saved'));
        pc.refresh();
      });
    }

    const profilesGroup = group(t('ai.groupProfiles'), ...profileCards, addProfileBtn);
    profilesGroup.dataset.setting = 'ai-profiles';

    return [
      group(t('ai.groupActive'), activeRow),
      profilesGroup,
      group(t('ai.groupKnowledge'), ragInfo),
      group(t('ai.groupSecurity'), privacyNotice, statsInfo),
    ];
  },
};
