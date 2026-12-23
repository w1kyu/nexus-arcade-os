// @vitest-environment jsdom
// What the apps say about files must be true: the options of the file dialogs and the types they open.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('file dialogs', () => {
  // The options that src/shell/dialogs/dialogs.js reads. It ignores every other name without a word.
  const options = {
    openFile: ['title', 'accept', 'multiple', 'startIn'],
    saveFile: ['title', 'suggestedName', 'startIn'],
    openFolder: ['title', 'startIn'],
  };
  const files = readdirSync('src/apps', { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.js'));
  const calls = files.flatMap((file) => {
    const source = readFileSync(`src/apps/${file}`, 'utf8');
    return [...source.matchAll(/\b(openFile|saveFile|openFolder)\(\{(.*?)\}\)/gs)].map(([, method, body]) => {
      let own = body.replace(/'[^'\n]*'|`[^`]*`/g, '');
      while (/\([^()]*\)|\[[^[\]]*\]/.test(own)) own = own.replace(/\([^()]*\)|\[[^[\]]*\]/g, '');
      const names = own.split(',').map((part) => part.split(':')[0].trim());
      return { file, method, names: names.filter(Boolean) };
    });
  });

  it('get only options that they know', () => {
    expect(calls.length).toBeGreaterThan(20);
    const unknown = calls.filter((c) => c.names.some((name) => !options[c.method].includes(name)));
    expect(unknown).toEqual([]);
  });
});
