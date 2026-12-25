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
