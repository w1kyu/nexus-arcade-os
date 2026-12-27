// @ts-check
// Nexus Password Vault: master-password AES-GCM encrypted vault,
// password & passphrase generator, RFC 6238 TOTP authenticator, and local security audit.
import { button, h, icon, released, replace } from '../../ui/dom.js';
import { createAppFrame } from '../../ui/frame/app-frame.js';
import { openModal } from '../../ui/overlay.js';
import { changedFields, updateRecord } from '../../ui/record-form.js';
import { generateTotp, getTotpRemainingSeconds } from './totp.js';
import { estimateEntropy, generatePassphrase, generatePassword, passphraseEntropy } from './generator.js';
import { auditVaultHealth } from './model.js';
import './styles.css';

/** @typedef {import('./model.js').VaultEntry} VaultEntry */

/**
 * Terminal command handler: `vault [status | totp <title> | generate [length]]`.
 * @type {Record<string, (ctx: import('../../kernel/types').HeadlessContext, io: import('../../kernel/types').TerminalIo) => Promise<number>>}
 */
export const terminal = {
  async vault(ctx, io) {
    const credsCol = /** @type {import('../../kernel/types').Collection<VaultEntry>} */ (
      ctx.storage.collection('credentials')
    );
    const configCol = ctx.storage.collection('config');
    const sub = io.args[0] ?? 'status';

    if (sub === 'generate') {
      const len = Number(io.args[1] ?? 16);
      if (!Number.isInteger(len) || len < 4 || len > 256) {
        io.err('Usage: vault generate [length from 4 to 256]\n');
        return 1;
      }
      const pass = generatePassword({ length: len });
      const ent = estimateEntropy(pass);
      io.out(`${ctx.i18n.t('cli.generated', { password: pass, bits: ent })}\n`);
      return 0;
    }

    if (sub === 'status') {
      const sec = await configCol.get('master');
      const all = await credsCol.all();
      io.out(`${ctx.i18n.t('cli.title')}\n`);
      io.out(`${ctx.i18n.t(sec?.passwordHash ? 'cli.masterSet' : 'cli.masterMissing')}\n`);
      io.out(`${ctx.i18n.t('cli.count', { count: all.length })}\n`);
      return 0;
    }

    if (sub === 'totp') {
      const title = io.args.slice(1).join(' ').trim();
      if (!title) {
        io.err('Usage: vault totp <title>\n');
        return 1;
      }
      const all = await credsCol.all();
      const wanted = title.toLowerCase();
      const target =
        all.find((e) => e.title.toLowerCase() === wanted) ?? all.find((e) => e.title.toLowerCase().includes(wanted));
      if (target?.isEncrypted) {
        io.err(`${ctx.i18n.t('cli.encrypted', { title: target.title })}\n`);
        return 1;
      }
      if (!target || !target.totpSecret) {
        io.err(`${ctx.i18n.t('cli.notFound', { title })}\n`);
        return 1;
      }
      const token = await generateTotp(target.totpSecret);
      const rem = getTotpRemainingSeconds();
      io.out(`${ctx.i18n.t('cli.totp', { title: target.title, token, seconds: rem })}\n`);
      return 0;
    }

    io.err(`Unknown subcommand "${sub}". Try: vault [status | totp <title> | generate [length]]\n`);
    return 1;
  },
};

/** @type {import('../../kernel/types').AppModule['commands']} */
export const commands = {
  'vault.generate': (ctx) =>
    ctx.commands.execute('shell.launchApp', { appId: 'nexus.vault', args: { intent: intent('generator') } }),
  'vault.lock': (ctx) =>
    ctx.commands.execute('shell.launchApp', { appId: 'nexus.vault', args: { intent: intent('lock') } }),
};

const intent = (/** @type {string} */ action) => ({
  action: 'open',
  type: 'application/x-nexus-vault',
  data: { action },
});

/**
 * @param {HTMLElement} root
 * @param {import('../../kernel/types').AppContext} ctx
 * @param {import('../../kernel/types').LaunchArgs} [args]
 */
export async function mount(root, ctx, args = {}) {
  const frame = createAppFrame({
    label: ctx.i18n.t('appTitle'),
    locale: () => ctx.i18n.locale,
    sidebar: h('div'),
    content: h('div'),
    bare: true,
  });
  const credsCol = /** @type {import('../../kernel/types').Collection<VaultEntry>} */ (
    ctx.storage.collection('credentials')
  );
  const configCol = ctx.storage.collection('config');

  /** @type {string | null} */
  let activeMasterPassword = null;
  /** @type {string | null} */
  let selectedEntryId = null;
  let isEditing = false;
  let searchQuery = '';
  let renders = 0;
  /** Not only the list: the next render replaces an open editor too. */
  let redrawAll = false;
  let stopTotp = () => {};
  /** Opened entries while the vault is unlocked: every decryption derives a slow key. @type {Map<string, any>} */
  const opened = new Map();

  const container = h('div', { class: 'nx-vault' });
  replace(root, container);

  async function render(all = true) {
    redrawAll ||= all;
    const run = ++renders;
    stopTotp();
    /** @type {{ id: string, passwordHash?: import('../../services/crypto.js').SecretHash } | null} */
    const masterConfig = (await configCol.get('master')) ?? null;
    if (run !== renders) return;

    // If master password not set yet, prompt to create one
    if (!masterConfig?.passwordHash) {
      renderSetupMasterPassword();
      return;
    }

    // If locked, render lock screen
    if (!activeMasterPassword) {
      opened.clear();
      renderLockScreen(masterConfig);
      return;
    }

    const rawCreds = await credsCol.all();
    /** @type {VaultEntry[]} */
    const credentials = [];

    // Decrypt credentials
    for (const raw of rawCreds) {
      if (raw.isEncrypted && raw.encryptedPayload && activeMasterPassword) {
        try {
          const key = raw.encryptedPayload.iv; // new with every save
          const data =
            opened.get(key) ?? JSON.parse(await ctx.crypto.decryptText(raw.encryptedPayload, activeMasterPassword));
          if (run !== renders) return; // locked in the meantime
          opened.set(key, data);
          credentials.push({
            ...raw,
            username: data.username ?? raw.username,
            password: data.password ?? '',
            url: data.url ?? raw.url,
            notes: data.notes ?? raw.notes,
            totpSecret: data.totpSecret ?? raw.totpSecret,
          });
        } catch {
          credentials.push(raw);
        }
      } else {
        credentials.push(raw);
      }
    }

    // A newer render, such as the lock screen, must not be covered by this one.
    if (run !== renders) return;

    credentials.sort((a, b) => a.title.localeCompare(b.title));

    let selectedEntry = credentials.find((e) => e.id === selectedEntryId) ?? null;
    // While a new entry is written, no entry is selected: Save would overwrite it.
    if (!isEditing && !selectedEntry) {
      selectedEntry = credentials[0] ?? null;
      selectedEntryId = selectedEntry?.id ?? null; // the old one can be deleted in another window
    }

    // Toolbar
    const toolbar = h(
      'header',
      { class: 'nx-vault-toolbar' },
      h(
        'div',
        { class: 'nx-vault-toolbar-title' },
        icon('shield', { size: 18 }),
        h('span', { text: ctx.i18n.t('appTitle') }),
      ),
      h(
        'div',
        { class: 'nx-vault-toolbar-actions' },
        button({
          label: ctx.i18n.t('newEntry'),
          icon: 'plus',
          variant: 'primary',
          onClick: () => {
            selectedEntryId = null;
            isEditing = true;
            render();
          },
        }),
        button({
          label: ctx.i18n.t('generator'),
          icon: 'key',
          onClick: () => showGeneratorModal(),
        }),
        button({
          label: ctx.i18n.t('healthCheck'),
          icon: 'activity',
          onClick: () => showHealthAuditModal(credentials),
        }),
        button({
          label: ctx.i18n.t('lockNow'),
          icon: 'lock',
          onClick: () => {
            activeMasterPassword = null;
            render();
          },
        }),
      ),
    );

    const banner = h(
      'div',
      { class: 'nx-vault-banner' },
      icon('alert-circle', { size: 14 }),
      h('span', { text: ctx.i18n.t('vaultNotice') }),
    );

    // Sidebar
    const entriesList = h('div', { class: 'nx-vault-entries-list' });
    function renderEntries() {
      const filteredCreds = searchQuery
        ? credentials.filter(
            (c) =>
              c.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
              c.username?.toLowerCase().includes(searchQuery.toLowerCase()),
          )
        : credentials;

      const listItems = filteredCreds.map((c) => {
        const isSelected = selectedEntry?.id === c.id && !isEditing;
        return h(
          'div',
          {
            class: `nx-vault-item${isSelected ? ' is-selected' : ''}`,
            onClick: () => {
              selectedEntryId = c.id;
              isEditing = false;
              render();
            },
          },
          h('strong', { style: { fontSize: '13px' }, text: c.title }),
          h('span', {
            style: { fontSize: '11px', color: 'var(--text-3)' },
            text: c.username || ctx.i18n.t('noUsername'),
          }),
        );
      });
      replace(entriesList, ...listItems);
    }
    renderEntries();

    const searchIn = h('input', {
      type: 'text',
      class: 'nx-input',
      value: searchQuery,
      placeholder: ctx.i18n.t('search'),
      style: { width: '100%' },
    });
    searchIn.addEventListener('input', (e) => {
      searchQuery = /** @type {HTMLInputElement} */ (e.target).value;
      renderEntries();
    });

    const sidebar = h(
      'aside',
      { class: 'nx-vault-sidebar' },
      h('div', { class: 'nx-vault-sidebar-search' }, searchIn),
      entriesList,
    );

    if (!redrawAll && isEditing) return frame.setSidebar(sidebar); // the typed text stays
    redrawAll = false;

    // Main area
    const mainPane = h('main', { class: 'nx-vault-main' });

    isEditing ||= !selectedEntry;
    if (isEditing) {
      renderEditor(mainPane, selectedEntry);
    } else {
      renderViewer(mainPane, selectedEntry);
    }

    // App frame (phase 14.5): the sidebar becomes a sheet in narrow windows and on phones.
    frame.setSidebar(sidebar);
    frame.setContent(mainPane);
    const body = h('div', { class: 'nx-vault-body' }, frame.root);
    replace(container, toolbar, banner, body);
  }

  function renderSetupMasterPassword() {
    let p1 = '',
      p2 = '';
    const errEl = h('div', { style: { color: 'var(--danger)', fontSize: '13px', display: 'none' } });

    const i1 = h('input', {
      type: 'password',
      class: 'nx-input',
      placeholder: ctx.i18n.t('masterPassword'),
      style: { width: '280px' },
    });
    i1.addEventListener('input', (e) => {
      p1 = /** @type {HTMLInputElement} */ (e.target).value;
    });

    const i2 = h('input', {
      type: 'password',
      class: 'nx-input',
      placeholder: ctx.i18n.t('confirmMasterPassword'),
      style: { width: '280px' },
    });
    i2.addEventListener('input', (e) => {
      p2 = /** @type {HTMLInputElement} */ (e.target).value;
    });

    const screen = h(
      'div',
      { class: 'nx-vault-lock-screen' },
      icon('shield', { size: 48 }),
      h('h2', { text: ctx.i18n.t('setMasterPassword') }),
      h('p', {
        style: { maxWidth: '440px', color: 'var(--warning)', fontSize: '13px' },
        text: ctx.i18n.t('warningLoss'),
      }),
      i1,
      i2,
      errEl,
      button({
        label: ctx.i18n.t('save'),
        variant: 'primary',
        onClick: async () => {
          if (!p1 || p1 !== p2) {
            errEl.textContent = ctx.i18n.t('passwordsDoNotMatch');
            errEl.style.display = 'block';
            return;
          }
          const hash = await ctx.crypto.hashSecret(p1);
          // Another window can be faster: its password counts, for entries may be stored with it already.
          await navigator.locks.request('nexus.vault-master', async () => {
            if ((await configCol.get('master'))?.passwordHash) return;
            activeMasterPassword = p1; // before the put, whose change event renders
            await configCol.put({ id: 'master', passwordHash: hash });
          });
          render();
        },
      }),
    );

    replace(container, screen);
  }

  function renderLockScreen(masterConfig) {
    let entered = '';
    const passInput = h('input', {
      type: 'password',
      class: 'nx-input',
      placeholder: ctx.i18n.t('masterPassword'),
      style: { width: '260px' },
    });
    passInput.addEventListener('input', (e) => {
      entered = /** @type {HTMLInputElement} */ (e.target).value;
    });

    const errEl = h('div', { style: { color: 'var(--danger)', fontSize: '13px', display: 'none' } });

    async function unlock() {
      if (!entered) return;
      const ok = await ctx.crypto.verifySecret(entered, masterConfig.passwordHash);
      if (ok) {
        activeMasterPassword = entered;
        render();
      } else {
        errEl.textContent = ctx.i18n.t('wrongPassword');
        errEl.style.display = 'block';
      }
    }

    passInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') void unlock();
    });

    const screen = h(
      'div',
      { class: 'nx-vault-lock-screen' },
      icon('lock', { size: 48 }),
      h('h2', { text: ctx.i18n.t('lockedTitle') }),
      h('p', { style: { color: 'var(--text-3)', maxWidth: '400px' }, text: ctx.i18n.t('lockedDesc') }),
      h(
        'div',
        { style: { display: 'flex', gap: '8px' } },
        passInput,
        button({ label: ctx.i18n.t('unlock'), variant: 'primary', onClick: () => void unlock() }),
      ),
      errEl,
    );

    replace(container, screen);
  }

  /**
   * Helper to copy sensitive password and auto-clear clipboard after 30 seconds.
   * @param {string} text
   */
  async function copySensitive(text) {
    try {
      await ctx.clipboard.writeText(text, { sensitive: true });
    } catch {
      return void ctx.dialog.alert(ctx.i18n.t('copyFailed'));
    }
    void ctx.dialog.alert(ctx.i18n.t('copied'));
    setTimeout(async () => {
      try {
        await navigator.clipboard.writeText('');
      } catch {
        // Firefox and Safari refuse to write without a click.
        ctx.notify({ title: ctx.i18n.t('notCleared'), body: ctx.i18n.t('notClearedHint'), level: 'warning' });
      }
    }, 30000);
  }

  /**
   * Credential Viewer
   * @param {HTMLElement} host
   * @param {VaultEntry} entry
   */
  function renderViewer(host, entry) {
    let showPass = false;

    const header = h(
      'div',
      { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' } },
      h('h2', { style: { margin: '0', fontSize: '20px' }, text: entry.title }),
      h(
        'div',
        { style: { display: 'flex', gap: '8px' } },
        button({
          label: ctx.i18n.t('editEntry'),
          icon: 'edit',
          onClick: () => {
            isEditing = true;
            render();
          },
        }),
        button({
          icon: 'trash',
          title: ctx.i18n.t('deleteEntry'),
          onClick: async () => {
            if (await ctx.dialog.confirm(ctx.i18n.t('confirmDelete'))) {
              await credsCol.delete(entry.id);
              selectedEntryId = null;
              render();
            }
          },
        }),
      ),
    );

    const card = h('div', { class: 'nx-vault-detail-card' });

    // Username
    if (entry.username) {
      card.appendChild(
        h(
          'div',
          { class: 'nx-vault-field' },
          h('span', { class: 'nx-vault-field-label', text: ctx.i18n.t('username') }),
          h(
            'div',
            { class: 'nx-vault-field-val-row' },
            h('span', { text: entry.username }),
            button({ label: ctx.i18n.t('copy'), size: 'small', onClick: () => copySensitive(entry.username || '') }),
          ),
        ),
      );
    }

    // Password
    const passSpan = h('span', { text: '••••••••••••' });
    const eyeBtn = button({
      icon: 'eye',
      title: ctx.i18n.t('showPassword'),
      size: 'small',
      onClick: () => {
        showPass = !showPass;
        passSpan.textContent = showPass ? entry.password : '••••••••••••';
      },
    });

    card.appendChild(
      h(
        'div',
        { class: 'nx-vault-field' },
        h('span', { class: 'nx-vault-field-label', text: ctx.i18n.t('password') }),
        h(
          'div',
          { class: 'nx-vault-field-val-row' },
          passSpan,
          h(
            'div',
            { style: { display: 'flex', gap: '6px' } },
            eyeBtn,
            button({ label: ctx.i18n.t('copy'), size: 'small', onClick: () => copySensitive(entry.password) }),
          ),
        ),
      ),
    );

    // URL
    if (entry.url) {
      card.appendChild(
        h(
          'div',
          { class: 'nx-vault-field' },
          h('span', { class: 'nx-vault-field-label', text: ctx.i18n.t('url') }),
          h('a', {
            href: /^https?:/i.test(entry.url) ? entry.url : `https://${entry.url}`,
            target: '_blank',
            rel: 'noopener',
            style: { color: 'var(--accent)' },
            text: entry.url,
          }),
        ),
      );
    }

    // Notes
    if (entry.notes) {
      card.appendChild(
        h(
          'div',
          { class: 'nx-vault-field' },
          h('span', { class: 'nx-vault-field-label', text: ctx.i18n.t('notes') }),
          h('p', { style: { whiteSpace: 'pre-wrap', margin: '0', fontSize: '13px' }, text: entry.notes }),
        ),
      );
    }

    // TOTP Section
    const totpWrap = h('div');
    if (entry.totpSecret) {
      const { totpSecret } = entry;
      let code = '';
      const token = h('span', { class: 'nx-vault-totp-token' });
      const remaining = h('span', { style: { fontSize: '11px', color: 'var(--warning)' } });
      const refresh = async () => {
        code = await generateTotp(totpSecret);
        token.textContent = code;
        remaining.textContent = ctx.i18n.t('totpRemaining', { sec: getTotpRemainingSeconds() });
      };
      void refresh();
      stopTotp = ctx.timers.setInterval(refresh, 1000);

      totpWrap.appendChild(
        h(
          'div',
          { class: 'nx-vault-totp-card' },
          h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: '4px' } },
            h('span', {
              style: { fontSize: '11px', fontWeight: '600', color: 'var(--text-3)' },
              text: ctx.i18n.t('totp'),
            }),
            token,
            remaining,
          ),
          button({
            label: ctx.i18n.t('copy'),
            onClick: () => copySensitive(code),
          }),
        ),
      );
    }

    replace(host, header, card, totpWrap);
  }

  /**
   * Credential Editor
   * @param {HTMLElement} host
   * @param {VaultEntry | null} entry
   */
  function renderEditor(host, entry) {
    let titleVal = entry?.title ?? '';
    let userVal = entry?.username ?? '';
    let passVal = entry?.password ?? generatePassword({ length: 16 });
    let urlVal = entry?.url ?? '';
    let notesVal = entry?.notes ?? '';
    let totpVal = entry?.totpSecret ?? '';

    const tIn = h('input', {
      type: 'text',
      class: 'nx-input',
      value: titleVal,
      placeholder: ctx.i18n.t('titleExample'),
    });
    tIn.addEventListener('input', (e) => {
      titleVal = /** @type {HTMLInputElement} */ (e.target).value;
    });

    const uIn = h('input', { type: 'text', class: 'nx-input', value: userVal, placeholder: ctx.i18n.t('userExample') });
    uIn.addEventListener('input', (e) => {
      userVal = /** @type {HTMLInputElement} */ (e.target).value;
    });

    const pIn = h('input', {
      type: 'text',
      class: 'nx-input',
      value: passVal,
      style: { flex: '1', fontFamily: 'monospace' },
    });
    pIn.addEventListener('input', (e) => {
      passVal = /** @type {HTMLInputElement} */ (e.target).value;
    });

    const genBtn = button({
      label: ctx.i18n.t('generatePassword'),
      icon: 'refresh-cw',
      size: 'small',
      onClick: () => {
        passVal = generatePassword({ length: 18 });
        pIn.value = passVal;
      },
    });

    const urlIn = h('input', { type: 'url', class: 'nx-input', value: urlVal, placeholder: 'https://...' });
    urlIn.addEventListener('input', (e) => {
      urlVal = /** @type {HTMLInputElement} */ (e.target).value;
    });

    const totpIn = h('input', {
      type: 'text',
      class: 'nx-input',
      value: totpVal,
      placeholder: ctx.i18n.t('totpExample'),
    });
    totpIn.addEventListener('input', (e) => {
      totpVal = /** @type {HTMLInputElement} */ (e.target).value;
    });

    const notesIn = h('textarea', { class: 'nx-textarea', value: notesVal, style: { height: '80px' } });
    notesIn.addEventListener('input', (e) => {
      notesVal = /** @type {HTMLTextAreaElement} */ (e.target).value;
    });

    const read = () => ({
      title: titleVal.trim(),
      username: userVal.trim(),
      password: passVal,
      url: urlVal.trim(),
      notes: notesVal.trim(),
      totpSecret: totpVal.trim(),
    });
    const before = read();

    const saveBtn = button({
      label: ctx.i18n.t('save'),
      variant: 'primary',
      icon: 'check',
      onClick: async () => {
        const masterPassword = activeMasterPassword;
        if (!titleVal.trim() || !masterPassword) return;
        saveBtn.disabled = true; // a double click must not save twice
        try {
          const id = entry?.id ?? crypto.randomUUID();
          const fields = read();
          for (;;) {
            // The entry as it is now: another window can have changed it.
            const raw = entry && (await credsCol.get(id));
            const secrets =
              raw?.encryptedPayload && JSON.parse(await ctx.crypto.decryptText(raw.encryptedPayload, masterPassword));
            const { title, username, password, url, notes, totpSecret } = entry
              ? { ...entry, ...raw, ...secrets, ...changedFields(before, fields) }
              : fields;

            // Encrypt credentials JSON
            const payloadData = JSON.stringify({ username, password, url, notes, totpSecret });
            const encrypted = await ctx.crypto.encrypt(payloadData, masterPassword);

            const stored = {
              title,
              username: username || undefined,
              password: '', // Never store plaintext password on disk
              url: url || undefined,
              notes: '',
              totpSecret: '',
              isEncrypted: true,
              encryptedPayload: encrypted,
              updatedAt: Date.now(),
            };
            if (!entry) {
              await credsCol.put({ id, createdAt: Date.now(), ...stored });
              break;
            }
            const isSame = (/** @type {any} */ now) => now.encryptedPayload?.iv === raw?.encryptedPayload?.iv;
            const saved = await updateRecord(ctx, credsCol, id, (now) => (isSame(now) ? stored : {}));
            if (!saved) return;
            if (saved.encryptedPayload?.iv === encrypted.iv) break;
            // Another window saved during the encryption: once more with its fields.
          }

          selectedEntryId = id;
          isEditing = false;
          await render(); // until then the editor is still on screen
        } finally {
          saveBtn.disabled = false;
        }
      },
    });

    const cancelBtn = button({
      label: ctx.i18n.t('cancel'),
      variant: 'secondary',
      onClick: () => {
        isEditing = false;
        render();
      },
    });

    const form = h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
      h(
        'div',
        { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' } },
        h('h3', { text: entry ? ctx.i18n.t('editEntry') : ctx.i18n.t('newEntry') }),
        h('div', { style: { display: 'flex', gap: '8px' } }, saveBtn, cancelBtn),
      ),
      h('label', { style: { fontSize: '12px' } }, ctx.i18n.t('title'), tIn),
      h('label', { style: { fontSize: '12px' } }, ctx.i18n.t('username'), uIn),
      h(
        'label',
        { style: { fontSize: '12px' } },
        ctx.i18n.t('password'),
        h('div', { style: { display: 'flex', gap: '8px' } }, pIn, genBtn),
      ),
      h('label', { style: { fontSize: '12px' } }, ctx.i18n.t('url'), urlIn),
      h('label', { style: { fontSize: '12px' } }, ctx.i18n.t('totpSecret'), totpIn),
      h('label', { style: { fontSize: '12px' } }, ctx.i18n.t('notes'), notesIn),
    );

    replace(host, form);
  }

  function showGeneratorModal() {
    let len = 18;
    let pass = generatePassword({ length: len });
    let isPassphrase = false;

    const outIn = h('input', {
      type: 'text',
      class: 'nx-input',
      value: pass,
      style: { width: '100%', fontFamily: 'monospace', fontSize: '14px' },
    });
    const entSpan = h('span', {
      style: { fontSize: '12px', color: 'var(--success)' },
      text: ctx.i18n.t('entropy', { bits: estimateEntropy(pass) }),
    });

    function refresh() {
      let bits;
      if (isPassphrase) {
        const lang = ctx.i18n.locale === 'de' ? 'de' : 'en';
        pass = generatePassphrase(4, lang);
        bits = passphraseEntropy(4, lang);
      } else {
        pass = generatePassword({ length: len });
        bits = estimateEntropy(pass);
      }
      outIn.value = pass;
      entSpan.textContent = ctx.i18n.t('entropy', { bits });
    }

    void openModal({
      title: ctx.i18n.t('generator'),
      body: h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: '14px' } },
        outIn,
        entSpan,
        h(
          'div',
          { style: { display: 'flex', flexWrap: 'wrap', gap: '8px' } },
          button({
            label: ctx.i18n.t('generatePassword'),
            onClick: () => {
              isPassphrase = false;
              refresh();
            },
          }),
          button({
            label: ctx.i18n.t('generatePassphrase'),
            onClick: () => {
              isPassphrase = true;
              refresh();
            },
          }),
        ),
      ),
      actions: [
        {
          label: ctx.i18n.t('copy'),
          value: true,
          variant: 'primary',
          accept: () => {
            copySensitive(outIn.value);
            return true;
          },
        },
      ],
    });
  }

  function showHealthAuditModal(credentials) {
    const audit = auditVaultHealth(credentials);
    void openModal({
      title: ctx.i18n.t('healthCheck'),
      body: h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: '14px' } },
        h(
          'div',
          {
            style: {
              padding: '16px',
              background: 'var(--surface-1)',
              borderRadius: '8px',
              textAlign: 'center',
            },
          },
          h('div', {
            style: {
              fontSize: '32px',
              fontWeight: '700',
              color: audit.score > 70 ? 'var(--success)' : 'var(--warning)',
            },
            text: `${audit.score} / 100`,
          }),
          h('div', {
            style: { fontSize: '12px', color: 'var(--text-3)' },
            text: ctx.i18n.t('healthScore', { score: audit.score }),
          }),
        ),
        h('div', { text: `• ${ctx.i18n.t('weakPasswords', { count: audit.weakCount })}` }),
        h('div', { text: `• ${ctx.i18n.t('reusedPasswords', { count: audit.reusedCount })}` }),
        h('div', { text: `• ${ctx.i18n.t('oldPasswords', { count: audit.oldCount })}` }),
      ),
      actions: [{ label: ctx.i18n.t('close'), value: undefined }],
    });
  }

  /** @param {import('../../kernel/types').Intent} request */
  function onIntent({ data }) {
    const { action } = /** @type {{ action?: string }} */ (data ?? {});
    if (action === 'generator') showGeneratorModal();
    if (action === 'lock') {
      activeMasterPassword = null;
      void render();
    }
  }

  credsCol.onChange(async () => {
    await released(container);
    if (activeMasterPassword) void render(false);
  });
  // Another window has set the first password.
  configCol.onChange(() => void (activeMasterPassword || render()));

  await render();
  if (args.intent && args.restoredState === undefined) onIntent(args.intent); // not again after a reload
  return { onIntent, saveState: () => ({}) };
}
