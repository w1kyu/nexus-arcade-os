// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { createDiffViewer, createUnifiedPatch, diffArrays, diffLines, diffWords } from '../../src/ui/diff.js';

describe('diff engine', () => {
  it('computes basic array diff', () => {
    const a = ['apple', 'banana', 'cherry'];
    const b = ['apple', 'blueberry', 'cherry'];
    const res = diffArrays(a, b);
    expect(res).toEqual([
      { type: 'equal', aItem: 'apple', bItem: 'apple', aIndex: 0, bIndex: 0 },
      { type: 'delete', aItem: 'banana', aIndex: 1 },
      { type: 'insert', bItem: 'blueberry', bIndex: 1 },
      { type: 'equal', aItem: 'cherry', bItem: 'cherry', aIndex: 2, bIndex: 2 },
    ]);
  });

  it('compares a large file in a short time', () => {
    const lines = Array.from({ length: 12000 }, (_, i) => (i % 5 ? `line ${i}` : '}'));
    const changed = lines.flatMap((line, i) => (i % 3000 === 7 ? [`${line} new`, 'more'] : i === 6001 ? [] : [line]));
    const { diff, added, deleted } = diffLines(lines.join('\n'), changed.join('\n'), { ignoreWhitespace: true });
    expect([added, deleted]).toEqual([8, 5]);
    expect(diff.filter((d) => d.type !== 'insert').map((d) => d.aItem)).toEqual(lines);
    expect(diff.filter((d) => d.type !== 'delete').map((d) => d.bItem)).toEqual(changed);
    expect(diffArrays(Array(2000).fill('a'), Array(2000).fill('b'))).toHaveLength(4000); // nothing in common
  });

  it('computes word diffs correctly', () => {
    const res = diffWords('hello world', 'hello brave world');
    expect(res.some((w) => w.type === 'insert' && w.bItem === 'brave')).toBe(true);
  });

  it('keeps a word with umlauts in one piece', () => {
    expect(diffWords('Größe', 'Grüße')).toEqual([
      { type: 'delete', aItem: 'Größe', aIndex: 0 },
      { type: 'insert', bItem: 'Grüße', bIndex: 0 },
    ]);
  });

  it('computes line diff and change stats', () => {
    const oldText = 'line 1\nline 2\nline 3';
    const newText = 'line 1\nline 2 modified\nline 3\nline 4';
    const { added, deleted } = diffLines(oldText, newText);
    expect(added).toBe(2);
    expect(deleted).toBe(1);
  });

  it('generates unified diff patch', () => {
    const patch = createUnifiedPatch('test.txt', 'one\ntwo', 'one\nthree');
    expect(patch).toContain('--- a/test.txt');
    expect(patch).toContain('+++ b/test.txt');
    expect(patch).toContain('-two');
    expect(patch).toContain('+three');
    // Without the tab, `patch` takes "my" for the name.
    expect(createUnifiedPatch('my notes.txt', 'a', 'b')).toContain('--- a/my notes.txt\t\n+++ b/my notes.txt\t\n');
  });

  it('writes the end of the file into the patch as git does', () => {
    const body = (/** @type {string} */ a, /** @type {string} */ b) =>
      createUnifiedPatch('t', a, b).split('\n').slice(2).join('\n');
    expect(body('a\nb\n', 'a\nc\n')).toBe('@@ -1,2 +1,2 @@\n a\n-b\n+c\n');
    expect(body('a', 'a\n')).toBe('@@ -1,1 +1,1 @@\n-a\n\\ No newline at end of file\n+a\n');
    expect(body('', 'a\n')).toBe('@@ -0,0 +1,1 @@\n+a\n');
  });

  it('does not count another line end as a change of the line, but says so', () => {
    const viewer = createDiffViewer({ oldText: 'a\nb\nc\n', newText: 'a\r\nB\r\nc\r\n' });
    const stats = () => viewer.root.querySelector('.nx-diff-stats')?.textContent;
    expect(stats()).toBe('+1 -1Line ends differ');
    viewer.setValues('a\nb\n', 'a\rb\r'); // old Mac files
    expect(stats()).toBe('+0 -0Line ends differ');
    viewer.setValues('a\nb', 'a\nb\nc');
    expect(stats()).toBe('+1 -0');
    viewer.setValues('a\r\nb', 'a\r\nb\r\n'); // the last line has no end
    expect(stats()).toBe('+1 -0');
  });

  it('renders diff viewer component', () => {
    const viewer = createDiffViewer({ oldText: 'abc\ndef', newText: 'abc\nxyz', mode: 'split' });
    expect(viewer.root).toBeInstanceOf(HTMLElement);
    expect(viewer.root.querySelectorAll('.nx-diff-line').length).toBeGreaterThan(0);
    viewer.setValues('hello', 'world');
    expect(viewer.exportPatch()).toContain('+world');
  });

  it('shows the lines of a changed block side by side', () => {
    const { root } = createDiffViewer({ oldText: 'x\na1\na2\na3\ny', newText: 'x\nb1\nb2\ny', mode: 'split' });
    const [left, right] = [...root.querySelectorAll('.nx-diff-split-side')].map((side) =>
      [...side.querySelectorAll('.nx-diff-line')].map((line) =>
        [...line.children].map((el) => el.textContent?.trim()).join(''),
      ),
    );
    expect(left).toEqual(['1x', '2-a1', '3-a2', '4-a3', '5y']);
    expect(right).toEqual(['1x', '2+b1', '3+b2', '', '4y']);
  });

  it('goes back from the start to the last change', () => {
    HTMLElement.prototype.scrollIntoView ??= () => {};
    const { root } = createDiffViewer({ oldText: 'a\nx\nb\ny\nc\nz', newText: 'A\nx\nB\ny\nC\nz' });
    /** @type {HTMLElement} */ (root.querySelector('[title="Previous change"]')).click();
    expect(root.querySelector('.active-change')?.textContent).toContain('c');
    expect(root.textContent).toContain('3/3');
  });
});
