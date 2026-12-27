// A style that names a variable nobody defines is dropped without a word: Calculator, Clock and Budget showed dark
// boxes with unreadable text in light themes, because `var(--surface-elevated, #1a1a2e)` always took its fallback.
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';

const src = resolve(import.meta.dirname, '../../src');
// The theme engine builds these names from the role: --accent-soft, --danger-on-soft …
const BUILT = /^--(accent|success|warning|danger|info)-(on-)?soft$|^--chart-\d$/;

it('every style variable that is used is defined', () => {
  const files = readdirSync(src, { recursive: true, encoding: 'utf8' })
    .filter((file) => /\.(css|js)$/.test(file))
    .map((file) => ({ file, text: readFileSync(join(src, file), 'utf8') }));
  // A name in `var(--name, fallback)` is a use, not a definition.
  const defined = new Set(
    files.flatMap(({ text }) =>
      [...text.replace(/var\(\s*--[\w-]+/g, 'var(').matchAll(/(--[\w-]+)['"`]?\s*[:,]/g)].map((m) => m[1]),
    ),
  );
  const unknown = files.flatMap(({ file, text }) =>
    [...text.matchAll(/var\(\s*(--[\w-]+)/g)]
      .filter(([, name]) => !defined.has(name) && !BUILT.test(name))
      .map((m) => `${file}: ${m[1]}`),
  );
  expect(unknown).toEqual([]);
});

// Inline styles in app JS bypass `scripts/check-tokens.js` (CSS only). Hard-coded pale colors
// in JS (e.g. `#4ade80`, `#ff8a3d`, `#f87171`) become unreadable in light themes; use theme tokens.
const INLINE_SWATCH_LINE_ALLOWLIST = [
  // Computed black/white contrast label on arbitrary user swatches in Color Lab.
  { file: 'apps/colorlab/index.js', line: /\.style\.color = .* > 0\.179 \? '#000000' : '#ffffff'/ },
  // Legend swatches matching fixed canvas cell colors in Pathfinding.
  { file: 'apps/pathfinding/index.js', line: /nx-legend-swatch/ },
  // Live theme-preview window dots and draft-accent preview button in Theme Editor.
  {
    file: 'apps/settings/pages/theme-editor.js',
    line: /nx-te-dot', style: \{ background: '#(?:ff5f57|febc2e|28c840)' \}|background: c\.accent, color: draft\.scheme === 'dark' \? '#070910' : '#ffffff'/,
  },
  // Highlighter toolbar icon swatch (#fef08a / #000) in Write.
  { file: 'apps/write/index.js', line: /background: #fef08a; color: #000;/ },
];
const RAW_COLOR = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/;
const INLINE_STYLE_PATTERNS = [
  /style\s*:\s*\{[^{}]*(?:color|background|backgroundColor|borderColor)\s*:[^,}]*(?:#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\()/g,
  /style\s*(?::|=)\s*(?:'[^']*'|"[^"]*"|`[^`]*`)/g,
  /\.style\.(?:color|background|backgroundColor|borderColor)\s*=[^;\n]+/g,
];

it('app JS inline styles use theme tokens instead of hard-coded colors', () => {
  const appJs = readdirSync(join(src, 'apps'), { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.js'))
    .map((file) => ({
      file: `apps/${file.replaceAll('\\', '/')}`,
      text: readFileSync(join(src, 'apps', file), 'utf8'),
    }));

  const violations = [];
  for (const { file, text } of appJs) {
    const lines = text.split('\n');
    for (const [idx, pattern] of INLINE_STYLE_PATTERNS.entries()) {
      for (const m of text.matchAll(pattern)) {
        const snippet = m[0];
        if (
          idx === 1 &&
          !/(?:color|background|background-color|border-color)\s*:[^;'"`]*?(?:#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\()/.test(
            snippet,
          )
        )
          continue;
        if (!RAW_COLOR.test(snippet)) continue;
        const lineNum = text.slice(0, m.index).split('\n').length;
        const lineText = lines[lineNum - 1] ?? '';
        if (INLINE_SWATCH_LINE_ALLOWLIST.some((rule) => rule.file === file && rule.line.test(lineText))) continue;
        violations.push(`${file}:${lineNum}: ${snippet.replace(/\s+/g, ' ').slice(0, 100)}`);
      }
    }
  }
  expect(violations).toEqual([]);
});
