import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['dist/', 'dev-dist/', 'test-results/', 'playwright-report/'] },
  js.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: 'module',
      // Build-time constants from scripts/vite-shared.js.
      globals: { ...globals.browser, __APP_VERSION__: 'readonly', __BUILD_DATE__: 'readonly', __EDITION__: 'readonly' },
    },
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', ignoreRestSiblings: true }],
      eqeqeq: ['error', 'smart'],
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
    },
  },
  {
    files: ['src/sw.js'],
    languageOptions: { globals: globals.serviceworker },
  },
  {
    files: ['src/workers/**/*.worker.js'],
    languageOptions: { globals: globals.worker },
  },
  {
    files: ['*.config.js', 'scripts/**', 'tests/**'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  // AppContext members that never existed but were written anyway (phase 15). The strict ctx in
  // dev and tests throws on any unknown member; this names the fix before the code runs.
  {
    files: ['src/apps/**/*.js', 'src/games/**/*.js'],
    rules: {
      'no-alert': 'error', // ctx.dialog has alert, confirm and prompt
      'no-restricted-properties': [
        'error',
        { object: 'ctx', property: 'vfs', message: 'Use ctx.fs (paths start at ctx.fs.home).' },
        { object: 'ctx', property: 'params', message: 'Launch args are the third mount() parameter.' },
        { object: 'ctx', property: 'intent', message: 'Use args.intent (third mount() parameter).' },
        { object: 'ctx', property: 'args', message: 'Launch args are the third mount() parameter.' },
      ],
    },
  },
  // Listeners and intervals that outlive their window (phase 15: W2, L9, the Clock stopwatch).
  // A listener on window/document needs an AbortSignal; an interval should come from ctx.timers.
  // Where neither fits, disable the line and say what clears it.
  {
    files: ['src/apps/**/*.js'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector:
            "CallExpression[callee.object.name=/^(window|document)$/][callee.property.name='addEventListener'][arguments.length<3]",
          message:
            'Pass { signal: ctx.signal } so the listener ends with the window (removeEventListener alone misses early closes).',
        },
        {
          selector:
            "CallExpression[callee.name='setInterval'], CallExpression[callee.object.name='window'][callee.property.name='setInterval']",
          message: 'Use ctx.timers.setInterval (it ends with the window), or disable this line and say what clears it.',
        },
      ],
    },
  },
  // App boundary (NEXUS_BRIEF.md §5.3): apps and games talk to the OS only through `ctx`.
  // They may import their own files, shared UI and styles, and (games) the game engine.
  {
    files: ['src/apps/*/*.js'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: String.raw`^\.\./(?!\.\./(ui|styles|games/engine)/)`,
              message: 'Apps use ctx, ui/, styles/ and games/engine/ only.',
            },
          ],
        },
      ],
    },
  },
  // Same boundary one folder deeper (e.g. src/apps/terminal/shell/*.js): "../" stays in the app.
  // Apps keep at most one level of subfolders, so these two blocks cover every app file.
  {
    files: ['src/apps/*/*/*.js'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: String.raw`^(\.\./){2}(?!\.\./(ui|styles|games/engine)/)`,
              message: 'Apps use ctx, ui/, styles/ and games/engine/ only.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/games/*/**/*.js'],
    ignores: ['src/games/engine/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: String.raw`^\.\./(?!engine(/|$)|\.\./(ui|styles)/)`,
              message: 'Games use ctx, the game engine, ui/ and styles/ only.',
            },
          ],
        },
      ],
    },
  },
];
