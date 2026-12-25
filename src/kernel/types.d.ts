// Public app API: the manifest every app/game/tool/plugin exports, and the `ctx` it receives.
// Declarations only (no TS compile step). Referenced from JS via JSDoc:
//   /** @type {import('../../kernel/types').AppManifest} */
// Shapes marked "phase N" are filled in by that phase; changing a shape used by more than one
// app needs the owner's OK (NEXUS_BRIEF.md §2.4).

export type Locale = 'en' | 'de';
/** A user-visible string in every supported language. Needed before an app's i18n files load. */
export type L10n = Record<Locale, string>;
export type Unsub = () => void;

export type AppCategory = 'productivity' | 'study' | 'office' | 'dev' | 'cslab' | 'games' | 'media' | 'ai' | 'system';

/** Scoped storage is always granted. Enforced for plugins (phase 13), shown for all apps. */
export type Permission =
  'vfs' | 'notifications' | 'clipboard' | 'network' | 'ai' | 'scheduler' | 'intents' | 'commands' | 'system';

// ─── Manifest ──────────────────────────────────────────────────────────────────────────────
// Data only, plus lazy imports. Manifests are loaded eagerly at boot, so they must stay small
// and must not import app code. Functions other than lazy loaders are not allowed, so manifests
// can also cross postMessage for sandboxed plugins.

export interface AppManifest {
  /** Reverse-DNS style id: /^[a-z0-9]+(\.[a-z0-9-]+)+$/, e.g. 'nexus.notes'. */
  id: string;
  name: L10n;
  description: L10n;
  /** Semver. */
  version: string;
  /** Id in the shared SVG icon set. */
  icon: string;
  category: AppCategory;
  keywords?: string[];
  window?: WindowOptions;
  permissions?: Permission[];
  /** File/data types this app can open or receive (intents). */
  handles?: IntentHandlerDecl[];
  /** Command metadata. Handlers live in `AppModule.commands`, keyed by id. */
  commands?: CommandDecl[];
  settings?: SettingDecl[];
  widgets?: WidgetDecl[];
  achievements?: AchievementDecl[];
  /** Terminal commands this app adds (e.g. `notes new "Title"`). Handlers live in `AppModule.terminal`. */
  terminal?: TerminalCommandDecl[];
  /** Lazy help page (Markdown), shown by the Help app and on F1. */
  help?: () => Promise<{ default: string } | string>;
  /** Lazy version history (Markdown), shown in the App Center. */
  changelog?: () => Promise<{ default: string } | string>;
  /** Lazy list of screenshot image URLs (a module exporting them), shown in the App Center. */
  screenshots?: () => Promise<{ default: string[] }>;
  /** Lazy search provider, loaded when the search service first needs it. */
  search?: () => Promise<{ default: SearchProvider }>;
  /** Stored data: collections (one IndexedDB store each) and the data schema version. */
  storage?: StorageDecl;
  /** Lazy message files (`i18n/en.json`, `i18n/de.json`), loaded together with the app. */
  messages?: Record<Locale, () => Promise<{ default: Record<string, unknown> }>>;
  /** Lazy code chunk. */
  load: () => Promise<AppModule>;
}

export interface WindowOptions {
  width?: number;
  height?: number;
  minWidth?: number;
  minHeight?: number;
  resizable?: boolean;
  /** Re-launching focuses the existing window and passes the intent to `AppInstance.onIntent`. */
  singleInstance?: boolean;
}

export interface IntentHandlerDecl {
  action: 'open' | 'share';
  /** Mime types ('text/markdown', 'image/*') or extensions ('.md'). */
  types: string[];
}

export interface CommandDecl {
  id: string;
  title: L10n;
  icon?: string;
  /** e.g. 'Mod+Alt+N' (Mod = Ctrl on Windows/Linux, Cmd on macOS). */
  shortcut?: string;
  /** Context condition, e.g. 'appFocused'. Grammar defined by the command service (phase 1). */
  when?: string;
  /** Not listed in the palette: for other apps, which run it with arguments. */
  hidden?: boolean;
}

interface SettingBase {
  key: string;
  label: L10n;
  description?: L10n;
}
export type SettingDecl =
  | (SettingBase & { type: 'number'; default: number; min?: number; max?: number; step?: number })
  | (SettingBase & { type: 'string' | 'color' | 'shortcut' | 'path' | 'date' | 'time'; default: string })
  | (SettingBase & { type: 'boolean'; default: boolean })
  | (SettingBase & { type: 'enum'; default: string; options: { value: string; label: L10n }[] });

export interface TerminalCommandDecl {
  /** What the user types, e.g. 'notes'. */
  name: string;
  description: L10n;
  /** e.g. 'notes new <title>' (shown by `help` and `man`). */
  usage?: string;
}

/** What a terminal command handler gets. Output may contain ANSI colour codes. */
export interface TerminalIo {
  args: string[];
  /** Piped input, or null when there is none. */
  stdin: string | null;
  /** The output goes to the screen, not into a file or a pipe. */
  tty?: boolean;
  cwd: string;
  env: Record<string, string>;
  out(text: string): void;
  err(text: string): void;
  /** Aborted when the user presses Ctrl+C. */
  signal: AbortSignal;
}

export interface WidgetDecl {
  id: string;
  title: L10n;
  /** Default size in grid cells [columns, rows]. */
  size: [number, number];
  /** Smallest size the user can resize to (default [1, 1]). */
  minSize?: [number, number];
  /** Per-widget settings; the shell renders the form and stores values per placed widget. */
  settings?: SettingDecl[];
  icon?: string;
  load: () => Promise<WidgetModule>;
}

export interface AchievementDecl {
  id: string;
  title: L10n;
  description: L10n;
  icon?: string;
  secret?: boolean;
  /** Target for progress achievements (e.g. 100 for "0/100"). */
  goal?: number;
}

export interface StorageDecl {
  /** Data schema version. Bump it together with a new migration (data from phase 2 must load in phase 13). */
  version: number;
  /**
   * Collections this app uses, with their indexes. Declared up front so one IndexedDB upgrade at
   * boot creates every store (stores can only be created during an upgrade).
   * Index value: a key path ('updatedAt', 'meta.due', ['folder', 'title']) or full options.
   */
  collections?: Record<string, { indexes?: Record<string, string | string[] | IndexDecl> }>;
  /** Lazy list of migrations; each runs atomically with its version update. */
  migrations?: () => Promise<{ default: Migration[] }>;
}

export interface IndexDecl {
  keyPath: string | string[];
  unique?: boolean;
  /** Index each element of an array value (e.g. tags). */
  multiEntry?: boolean;
}

export interface Migration {
  /** Schema version this migration produces. Migrations run in ascending order. */
  to: number;
  description?: string;
  /** Use only `tx` inside (no other async work), so the step stays one atomic transaction. */
  run(tx: MigrationContext): Promise<void>;
}

// ─── App code ──────────────────────────────────────────────────────────────────────────────

export interface AppModule {
  /**
   * Called once per window. Must not do work at import time (Lite evaluates every module on load).
   * Returns the instance, or just its cleanup function (runs on close and on crash, like `unmount`).
   */
  mount(
    container: HTMLElement,
    ctx: AppContext,
    args: LaunchArgs,
  ): AppInstance | AppCleanup | void | Promise<AppInstance | AppCleanup | void>;
  /** Handlers for `manifest.commands`, run without a window (e.g. from the command palette). */
  commands?: Record<string, (ctx: HeadlessContext, args?: unknown) => unknown>;
  /** Handlers for `manifest.terminal`, keyed by name; resolve to the exit status (0 = success). */
  terminal?: Record<string, (ctx: HeadlessContext, io: TerminalIo) => number | void | Promise<number | void>>;
}

/** What `mount()` may return instead of an `AppInstance` when the app only needs cleanup. */
export type AppCleanup = () => void | Promise<void>;

/** One running window of an app. */
export interface AppInstance {
  /** Asked before the window closes (not on "End task"); return false to keep it open, e.g. after "Cancel" on unsaved changes. */
  canClose?(): boolean | Promise<boolean>;
  unmount?(): void | Promise<void>;
  onSuspend?(): void;
  onResume?(): void;
  /** A single-instance app received a new file or shared data. */
  onIntent?(intent: Intent): void;
  /** A single-instance app was launched again while its window is open, with arguments other than an intent. */
  onLaunch?(args: LaunchArgs): void;
  /** State to restore after a reload (structured-cloneable); returned as `args.restoredState`. */
  saveState?(): unknown;
}

export interface LaunchArgs {
  intent?: Intent;
  command?: string;
  /**
   * What `saveState()` returned before the page was reloaded, or null when there is nothing (no `saveState()`, the
   * app was still starting, or it restarts after a crash). Undefined for a new launch: only then act on arguments
   * such as "new note".
   */
  restoredState?: unknown;
  [key: string]: unknown;
}

export interface Intent {
  action: 'open' | 'share';
  type: string;
  /** VFS path for files, or the shared value. */
  path?: string;
  data?: unknown;
}

export interface WidgetModule {
  /** `unmount` also runs when the workspace changes; `onRemove` only when the person takes the widget away. */
  mount(container: HTMLElement, ctx: WidgetContext): { unmount?(): void; onRemove?(): void } | void;
}

/** ctx for a placed desktop widget: headless ctx plus a lifetime (timers, signal) and its own settings. */
export type WidgetContext = HeadlessContext &
  Pick<AppContext, 'signal' | 'timers' | 'guard'> & {
    widget: {
      /** Unique id of this placed widget. */
      id: string;
      /** Current size in grid cells. */
      size(): [number, number];
      onResize(fn: (size: [number, number]) => void): () => void;
      config: {
        get<T = unknown>(key: string): T;
        set(key: string, value: unknown): void;
        onChange(fn: (key: string) => void): () => void;
      };
    };
  };

export interface SearchResult {
  title: string;
  subtitle?: string;
  icon?: string;
  run(): void | Promise<void>;
}
export type SearchProvider = (query: string, ctx: HeadlessContext) => Promise<SearchResult[]>;

// ─── ctx ───────────────────────────────────────────────────────────────────────────────────

export interface AppContext {
  app: { id: string; version: string; instanceId: string };
  env: { edition: 'web' | 'lite'; dev: boolean; readonly online: boolean };
  storage: AppStorage;
  fs: VFS;
  settings: AppSettings;
  window: WindowHandle;
  dialog: Dialogs;
  notify(notification: NotificationInit): NotificationHandle;
  notifications?: { show(notification: NotificationInit): NotificationHandle };
  commands: {
    register(command: CommandDef): Unsub;
    execute(id: string, args?: unknown): Promise<unknown>;
  };
  shortcuts: {
    register(combo: string, handler: (event: KeyboardEvent) => void, options?: { allowInInputs?: boolean }): Unsub;
  };
  events: EventApi;
  intents: {
    open(target: string | VfsEntry, options?: { with?: string }): Promise<void>;
    share(data: unknown, type: string): Promise<void>;
    /** Ids of the apps that can open this file (for "Open with…" menus). */
    openersFor(path: string): string[];
    /** The app remembered with "Always use this app" for this file type, if any. */
    getDefault(path: string): Promise<string | undefined>;
    setDefault(path: string, appId: string): Promise<void>;
    clearDefault(path: string): Promise<void>;
  };
  clipboard: {
    readText(): Promise<string>;
    writeText(text: string, options?: { sensitive?: boolean }): Promise<void>;
    writeImage?(image: Blob): Promise<void>;
    write?(items: ClipboardItem[]): Promise<void>;
    /** Files copied or cut inside Nexus (shared by Explorer and the desktop). */
    files(): { paths: string[]; cut: boolean };
    setFiles(paths: string[], options?: { cut?: boolean }): void;
    history(): Array<{ id: string; kind: 'text' | 'image'; text?: string; image?: Blob; app: string; at: number }>;
    remove(id: string): Promise<void>;
    clearHistory(): Promise<void>;
    onChange(fn: () => void): () => void;
  };
  sound: { play(name: UiSound): void };
  i18n: I18n;
  theme: { readonly current: string; token(name: string): string; onChange(fn: () => void): Unsub };
  achievements: {
    unlock(id: string): Promise<boolean> | void;
    progress(id: string, value: number): Promise<void> | void;
    /** Adds `delta` (default 1) to a counter. */
    stat(key: string, delta?: number): Promise<number> | void;
    /** Keeps the highest value of a statistic, e.g. a best score. */
    best?(key: string, value: number): Promise<number> | void;
    award?(amount: number): Promise<void> | void;
    list?(app?: string): Promise<
      Array<{
        app: string;
        id: string;
        title: L10n | null;
        description: L10n | null;
        icon?: string;
        secret: boolean;
        goal?: number;
        progress: number;
        unlockedAt: number | null;
      }>
    >;
    listAll?(): Promise<
      Array<{
        app: string;
        id: string;
        title: L10n | null;
        description: L10n | null;
        icon?: string;
        secret: boolean;
        goal?: number;
        progress: number;
        unlockedAt: number | null;
      }>
    >;
    level?(): { level: number; xp: number; current: number; needed: number };
    allStats?(): Record<string, Record<string, number>>;
  };
  scheduler: {
    schedule(job: JobInit): Promise<string>;
    cancel(id: string): Promise<void>;
    list(): Promise<Job[]>;
  };
  /** Password-based AES-GCM-256 / PBKDF2-SHA256 helpers for encrypted notes, journals and vaults. */
  crypto: {
    encrypt: typeof import('../services/crypto.js').encrypt;
    decrypt: typeof import('../services/crypto.js').decrypt;
    decryptText: typeof import('../services/crypto.js').decryptText;
    hashSecret: typeof import('../services/crypto.js').hashSecret;
    verifySecret: typeof import('../services/crypto.js').verifySecret;
    WrongPasswordError: typeof import('../services/crypto.js').WrongPasswordError;
  };
  ai: import('../services/ai/ai.js').AiService;
  /** Privileged OS API; only set for built-in apps that declare the 'system' permission. */
  system?: import('./system-api.js').SystemApi;
  log: Logger;
  /** Aborted on unmount: `el.addEventListener('click', fn, { signal: ctx.signal })`. */
  signal: AbortSignal;
  /** Error-guarded timers: paused while the window is suspended, cleared on unmount. */
  timers: {
    setTimeout(fn: () => void, ms: number): Unsub;
    setInterval(fn: () => void, ms: number): Unsub;
    /** requestAnimationFrame loop; `dt` in ms since the previous frame. */
    loop(fn: (dt: number) => void): Unsub;
  };
  /** Wraps a callback so its errors (sync or async) reach this window's error boundary. */
  guard<F extends (...args: never[]) => unknown>(fn: F): F;
}

/** ctx for code that runs without a window: command handlers, search providers, widgets. */
export type HeadlessContext = Omit<AppContext, 'window' | 'signal' | 'timers'>;

// Service-side shapes. Placeholders marked here are specified by the phase that builds them.

export interface AppStorage {
  kv: KeyValueStore;
  /** A collection declared in `manifest.storage.collections`. */
  collection<T extends { id: string }>(name: string): Collection<T>;
}
export interface KeyValueStore {
  get<T>(key: string, fallback?: T): Promise<T | undefined>;
  /** `undefined` is rejected; use delete(). */
  set(key: string, value: unknown): Promise<void>;
  /** Replaces a value with `change(value)`; no other tab or window writes in between. Returns the new value. */
  update<T>(key: string, change: (value: any) => T): Promise<T>;
  delete(key: string): Promise<void>;
  keys(): Promise<string[]>;
  entries(): Promise<Record<string, unknown>>;
  clear(): Promise<void>;
}

/** IndexedDB key: number, string, Date, binary, or an array of those. */
export type StorageKey = IDBValidKey;
export interface KeyRange {
  only?: StorageKey;
  lower?: StorageKey;
  upper?: StorageKey;
  lowerOpen?: boolean;
  upperOpen?: boolean;
}
export interface CollectionQuery {
  /** Index declared in the manifest; omitted = by id. */
  index?: string;
  equals?: StorageKey;
  range?: KeyRange;
  direction?: 'next' | 'prev';
  offset?: number;
  limit?: number;
}
export interface Collection<T extends { id: string }> {
  get(id: string): Promise<T | undefined>;
  all(query?: CollectionQuery): Promise<T[]>;
  query(query: CollectionQuery): Promise<T[]>;
  count(query?: CollectionQuery): Promise<number>;
  /** Creates or replaces. Throws ValidationError for invalid items. */
  put(item: T): Promise<T>;
  /** Adds an item, generating an id if it has none. */
  create(data: Omit<T, 'id'> & { id?: string }): Promise<T>;
  /** Merges a patch into an existing item atomically. A function gets the stored item and returns the patch. */
  update(id: string, patch: Partial<T> | ((current: T) => Partial<T>)): Promise<T>;
  delete(id: string): Promise<void>;
  clear(): Promise<void>;
  /** Also fires for changes made in other tabs (`remote: true`). */
  onChange(fn: (change: { type: 'put' | 'delete' | 'clear'; id?: string; remote?: boolean }) => void): Unsub;
}

export interface AppSettings {
  get<T>(key: string): T;
  set(key: string, value: unknown): Promise<void>;
  /** Without a key: reset all of this app's settings. */
  reset(key?: string): Promise<void>;
  onChange(key: string, fn: (value: unknown) => void): Unsub;
  /** Read-only access to system settings (e.g. 'locale', 'reducedMotion'). */
  system<T>(key: string): T;
}

export interface EventApi {
  /** `type` may end in '*' (e.g. 'vfs:*'). Listeners are removed automatically on unmount. */
  on(type: string, fn: (payload: unknown, type: string) => void): Unsub;
  once(type: string, fn: (payload: unknown, type: string) => void): Unsub;
  off(type: string, fn: (payload: unknown, type: string) => void): void;
  emit(type: string, payload?: unknown): void;
}

export interface I18n {
  readonly locale: Locale;
  t(key: string, vars?: Record<string, unknown>): string;
  date(value: Date | number, options?: Intl.DateTimeFormatOptions): string;
  number(value: number, options?: Intl.NumberFormatOptions): string;
  currency(value: number, currency: string): string;
  relative(value: number, unit: Intl.RelativeTimeFormatUnit): string;
  list(items: string[], options?: Intl.ListFormatOptions): string;
  onChange(fn: () => void): Unsub;
}

export interface Logger {
  debug(message: string, data?: unknown): void;
  info(message: string, data?: unknown): void;
  warn(message: string, data?: unknown): void;
  error(message: string, data?: unknown): void;
}

export type UiSound = 'open' | 'close' | 'minimize' | 'notification' | 'error' | 'click' | 'achievement';

export interface CommandDef extends CommandDecl {
  run(args?: unknown): unknown;
}

// Phase 1 (VFS, notifications, scheduler) and phase 2 (window, dialogs) specify these fully.
export interface VFS {
  /** Imports files from the real OS (drop or file picker) into a folder. */
  importFiles(
    source: DataTransfer | FileList | File[],
    dest: string,
    options?: { onProgress?: (done: number, total: number) => void },
  ): Promise<string[]>;
  /** Downloads a file, or a folder as .zip. */
  download(path: string): Promise<void>;
  /** Downloads a Blob as a file to the real OS. */
  downloadBlob(blob: Blob, filename: string): void;
  /** Zips a VFS folder into a Blob. */
  zipFolder(path: string): Promise<Blob>;
  /** Recently opened files that still exist, newest first. */
  recent(): Promise<Array<VfsEntry & { name: string; size: number; modified: number; openedAt: number }>>;
  [operation: string]: unknown;
}
export interface VfsEntry {
  path: string;
  type: 'file' | 'folder';
  mime?: string;
}
export interface AppMenuItem {
  label: string;
  icon?: string;
  /** Shown right-aligned, e.g. 'Mod+S'. Display only: register the key with `ctx.shortcuts`. */
  shortcut?: string;
  disabled?: boolean;
  checked?: boolean;
  danger?: boolean;
  submenu?: AppMenuEntry[];
  run?: () => void;
}
export type AppMenuEntry = AppMenuItem | 'separator';
export interface AppMenu {
  label: string;
  items: AppMenuEntry[] | (() => AppMenuEntry[]);
}
export interface WindowHandle {
  readonly title: string;
  setTitle(title: string): void;
  /** Number shown on the app's dock icon (null hides it). */
  setBadge(count: number | null): void;
  /** Progress bar on the dock icon, 0–1 (null hides it). */
  setProgress(value: number | null): void;
  /**
   * Menus shown next to the app name in the top bar while this window is focused (File, Edit, View …).
   * `items` may be a function: it runs each time the menu opens, so checked/disabled states stay current.
   * `null` removes them. The top bar adds the window commands (new window, minimize, maximize, close) itself.
   */
  setMenu(menus: AppMenu[] | null): void;
  minimize(): void;
  maximize(): void;
  restore(): void;
  close(): Promise<void> | void;
  focus(): void;
  resize(width: number, height: number): void;
  setFullscreen(on: boolean): void;
  readonly isFocused: boolean;
  /** Called when the window's content area changes size. */
  onResize(fn: () => void): Unsub;
  /** Tells the shell that `saveState()` would now return something new (e.g. another folder), so the session is saved soon. */
  stateChanged(): void;
}
export interface Dialogs {
  [operation: string]: unknown;
}
export interface NotificationInit {
  title: string;
  body?: string;
  [option: string]: unknown;
}
export interface NotificationHandle {
  close(): void;
}
export interface JobInit {
  [option: string]: unknown;
}
export interface Job {
  id: string;
  [field: string]: unknown;
}
export interface MigrationContext {
  /** Raw access to one of this app's collections inside the migration transaction. */
  collection(name: string): {
    get(id: string): Promise<any>;
    getAll(): Promise<any[]>;
    put(item: any): Promise<void>;
    delete(id: string): Promise<void>;
    clear(): Promise<void>;
  };
}
