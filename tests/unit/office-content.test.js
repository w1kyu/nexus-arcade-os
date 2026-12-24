// @vitest-environment jsdom
// The office apps with a real file: what a person typed or opened must come out of the app again.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bootAllApps, stubBrowserGaps } from '../helpers/all-apps.js';

let system;
/** @type {Map<string, any>} */
let mounted;
/** @type {any} */
let dialog;
let dir;
beforeEach(async () => {
  stubBrowserGaps();
  mounted = new Map();
  const onMount = (m, result, [, ctx]) => ((dialog = ctx.dialog), mounted.set(m.id, result), result);
  ({ system } = await bootAllApps({ onMount }));
  dir = `${system.vfs.home}/Documents`;
});
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await system?.stop();
  document.body.innerHTML = '';
});

/** Opens a file the way Files does and waits until the app has mounted. */
async function openFile(appId, name, data) {
  const path = `${dir}/${name}`;
  await system.vfs.writeFile(path, data);
  await system.lifecycle.launch(appId, { intent: { action: 'open', path } });
  await vi.waitFor(() => expect(mounted.has(appId)).toBe(true));
  return path;
}
/** @returns {any} */
const $ = (selector) => document.querySelector(selector);
const key = (el, name, init = {}) =>
  el.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...init }));
/** Presses at the first point, moves over the others and lets go at the last one. */
function drag(el, points, init = {}) {
  const fire = (type, [clientX, clientY]) =>
    el.dispatchEvent(new MouseEvent(type, { clientX, clientY, bubbles: true, cancelable: true, ...init }));
  fire('pointerdown', points[0]);
  for (const point of points.slice(1)) fire('pointermove', point);
  fire('pointerup', points[points.length - 1]);
}
const board = () => JSON.parse(mounted.get('nexus.whiteboard').saveState().board);
const box = (id, x, y) => ({ id, type: 'rect', x, y, width: 50, height: 50, stroke: '#000000' });

/** Saves with Ctrl+S and gives the text that is then in the file. */
async function saved(el, path) {
  const changed = new Promise((done) => system.vfs.watch(path, done));
  key(el, 's', { ctrlKey: true });
  await changed;
  return system.vfs.readText(path);
}

describe('office apps', () => {
  it('Write keeps the front matter of a Markdown file', async () => {
    const text = '---\ntitle: My page\ntags: [a, b]\n---\n\n# Head\n\ntext';
    const path = await openFile('nexus.write', 'page.md', text);
    const page = $('.nx-write-page');
    expect(page.textContent).not.toContain('tags');
    expect((await saved(page, path)).trim()).toBe(text);
  });

  it('Write takes back typed text and a ticked box, and brings them again', async () => {
    await openFile('nexus.write', 'a.ndoc', '{"content":"<p>one</p><p><input type=\\"checkbox\\"> task</p>"}');
    const page = $('.nx-write-page');
    const type = (text) => {
      page.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data: text, bubbles: true }));
      page.querySelector('p').append(text);
      page.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: text, bubbles: true }));
    };
    const state = () => `${page.querySelector('p').textContent} ${page.querySelector('input').checked}`;
    type(' t');
    type('wo');
    page.querySelector('input').click();
    type('!');
    const seen = [state()];
    for (const init of [{}, {}, {}, { key: 'Z', shiftKey: true }, { key: 'Z', shiftKey: true }]) {
      key(page, 'z', { ctrlKey: true, ...init });
      seen.push(state());
    }
    expect(seen).toEqual([
      'one two! true',
      'one two true',
      'one two false',
      'one false',
      'one two false',
      'one two true',
    ]);
  });

  it('Write lets you tick the task boxes of a Markdown file', async () => {
    const path = await openFile('nexus.write', 'todo.md', '- [ ] one\n- [x] two');
    const page = $('.nx-write-page');
    for (const box of page.querySelectorAll('input')) box.click();
    expect(await saved(page, path)).toBe('- [x] one\n- [ ] two');
  });

  it('Write replaces exactly the text that was found', async () => {
    await openFile('nexus.write', 'a.ndoc', '{"content":"<p>price cat a cat</p><p>İ cat</p>"}');
    const page = $('.nx-write-page');
    const [find, replace] = document.querySelectorAll('.nx-write-find-field');
    const search = (text, by) => {
      Object.assign(find, { value: text }).dispatchEvent(new Event('input'));
      Object.assign(replace, { value: by });
    };
    search('cat', 'cats');
    $('[title="Replace"]').click();
    $('[title="Replace"]').click(); // the next one, not the first again
    expect(page.textContent).toBe('price cats a catsİ cat');
    search('cat', '$&5');
    page.querySelector('p').firstChild.data = 'new text, cat'; // typed after the search
    $('[title="Replace"]').click();
    expect(page.textContent).toBe('new text, catİ cat');
    $('[title="Replace All"]').click();
    expect(page.textContent).toBe('new text, $&5İ $&5');
    search('t ', 'T');
    $('[title="Replace All"]').click();
    expect(page.textContent).toBe('new text, $&5İ $&5');
  });

  it('Write finds and replaces a text that is partly bold', async () => {
    const content = '<p>one tw<b>o th</b>ree two</p><p>two<br>x</p><ul><li>tw</li><li>o</li></ul>';
    await openFile('nexus.write', 'a.ndoc', JSON.stringify({ content }));
    const [find, replace] = document.querySelectorAll('.nx-write-find-field');
    const search = (text, by) => {
      Object.assign(find, { value: text }).dispatchEvent(new Event('input'));
      Object.assign(replace, { value: by });
    };
    const shown = new Map(); // jsdom has no highlights
    vi.stubGlobal('CSS', { highlights: shown });
    vi.stubGlobal('Highlight', Set); // of the ranges
    search('two three', '2 3');
    expect([...shown.get('nx-write-find')].join()).toBe('two three');
    $('[title="Replace"]').click();
    expect($('.nx-write-page p').innerHTML).toBe('one 2 3 two');
    search('two', '2');
    $('[title="Replace All"]').click();
    expect($('.nx-write-page').textContent).toBe('one 2 3 22xtwo'); // two list items are not one word
    search('2x', '');
    expect(document.body.textContent).toContain('No matches');
  });

  it('Write goes to the heading that was clicked in the table of contents', async () => {
    const old = '<div class="nx-write-toc"><a href="#heading-3" data-target-id="heading-3">C</a></div>';
    const content = `${old}<h1>A</h1><h2 id="heading-1">B</h2><h1>C</h1>`;
    await openFile('nexus.write', 'a.ndoc', JSON.stringify({ content }));
    const page = $('.nx-write-page');
    /** @type {string[]} */
    const seen = [];
    HTMLElement.prototype.scrollIntoView = function () {
      seen.push(this.textContent);
    };
    const click = () => {
      for (const link of page.querySelectorAll('.nx-write-toc a'))
        expect(link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))).toBe(false);
    };
    click();
    expect(seen).toEqual(['C']);
    page.querySelector('.nx-write-toc').remove();
    document.execCommand = (_, __, html) => (page.insertAdjacentHTML('afterbegin', String(html)), true);
    $('[title="Table of Contents"]').click();
    page.querySelector('h1').before(Object.assign(document.createElement('h1'), { textContent: 'New' }));
    seen.length = 0;
    click();
    expect(seen).toEqual(['A', 'B', 'C']);
  });

  it.each([
    ['a color', 'a.ndoc', '{"content":"<p>x <span style=\\"color: red\\">y</span></p>"}', true],
    ['alignment', 'a.ndoc', '{"content":"<p style=\\"text-align: center\\">x</p>"}', true],
    ['a comment', 'a.md', '<!-- todo -->\n\n# x\n', true],
    [
      'nothing special',
      'a.md',
      '---\ntags: a\n---\n\n# x & y\n\n| a |\n| :-: |\n| b |\n\n- [x] <kbd>k</kbd> ![p](p.png)\n',
      false,
    ],
  ])('Write asks before Markdown loses parts: %s', async (_, name, data, asks) => {
    const from = await openFile('nexus.write', name, data);
    const path = `${dir}/b.md`;
    dialog.saveFile = vi.fn(async () => path);
    dialog.confirm = vi.fn(async () => false);
    const saveAs = () => {
      $('.nx-write [title=File]').click();
      [...document.querySelectorAll('[role=menuitem]')].find((el) => el.textContent?.startsWith('Save As')).click();
    };
    saveAs();
    if (asks) {
      await vi.waitFor(() => expect(dialog.confirm).toHaveBeenCalled());
      await new Promise((done) => setTimeout(done, 50));
      expect(await system.vfs.exists(path)).toBe(false);
      expect(await system.vfs.readText(from)).toBe(data);
      dialog.confirm = vi.fn(async () => true);
      saveAs();
    }
    await vi.waitFor(async () => expect(await system.vfs.exists(path)).toBe(true));
    expect(dialog.confirm).toHaveBeenCalledTimes(asks ? 1 : 0);
    await saved($('.nx-write-page'), path);
    expect(dialog.confirm).toHaveBeenCalledTimes(asks ? 1 : 0); // not again for the same document
    if (asks) return;
    $('.nx-write-page h1').style.color = 'red';
    key($('.nx-write-page'), 's', { ctrlKey: true });
    await vi.waitFor(() => expect(dialog.confirm).toHaveBeenCalledTimes(1));
  });

  it('Write saves with Ctrl+S also from its title field', async () => {
    const path = await openFile('nexus.write', 'a.ndoc', '{"title":"Old","content":"<p>x</p>"}');
    const title = $('.nx-write-title-area input');
    Object.assign(title, { value: 'New' }).dispatchEvent(new Event('input'));
    expect(JSON.parse(await saved(title, path)).title).toBe('New');
  });

  it('Write saves a new HTML file with its charset', async () => {
    await openFile('nexus.write', 'a.ndoc', '{"title":"Grüße","content":"<p>Käse</p>"}');
    dialog.saveFile = vi.fn(async () => `${dir}/a.html`);
    $('.nx-write [title=File]').click();
    [...document.querySelectorAll('[role=menuitem]')].find((item) => item.textContent?.startsWith('Save As')).click();
    await vi.waitFor(async () => expect(await system.vfs.exists(`${dir}/a.html`)).toBe(true));
    const text = await system.vfs.readText(`${dir}/a.html`);
    expect(text).toMatch(
      /^<!doctype html>[^]*<meta charset="utf-8">[^]*<title>Grüße<[^]*<body>\s*<p>Käse<\/p>\s*<\/body>/,
    );
  });

  it.each([
    ['nexus.write', 'b.ndoc', '{"title":"B","content":"<p>b</p>"}'],
    ['nexus.whiteboard', 'b.nboard', '{"title":"B","elements":[]}'],
    ['nexus.mindmap', 'b.nmap', '{"title":"B","root":{"id":"root","text":"B"}}'],
  ])('%s opens the file chosen in the file dialog', async (appId, name, data) => {
    await system.vfs.writeFile(`${dir}/${name}`, data);
    await system.lifecycle.launch(appId);
    dialog.openFile = vi.fn(async () => `${dir}/${name}`);
    $('[title=File]').click();
    [...document.querySelectorAll('[role=menuitem]')].find((item) => item.textContent?.startsWith('Open')).click();
    await vi.waitFor(() => expect(mounted.get(appId).saveState().path).toBe(`${dir}/${name}`));
    expect($('input[type=text]').value).toBe('B');
  });

  it.each([
    ['nexus.write', 'a.ndoc', (title) => `{"title":"${title}","content":"<p>x</p>"}`],
    ['nexus.whiteboard', 'a.nboard', (title) => `{"title":"${title}","elements":[]}`],
    ['nexus.mindmap', 'a.nmap', (title) => `{"title":"${title}","root":{"id":"root","text":"${title}"}}`],
    ['nexus.present', 'a.npresent', (title) => `{"title":"${title}","source":"# ${title}"}`],
  ])('%s and its file stay together when the file changes elsewhere', async (appId, name, data) => {
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    await system.vfs.mkdir(`${dir}/sub`);
    let path = await openFile(appId, `sub/${name}`, data('One'));
    const state = () => mounted.get(appId).saveState();
    // Another window saves: a window without changes shows it.
    await system.vfs.writeFile(path, data('Two'));
    await vi.waitFor(() => expect(JSON.stringify(state())).toContain('Two'));
    expect(state().dirty).toBe(false);
    // A rename of the folder: the next save goes to the new place.
    await system.vfs.rename(`${dir}/sub`, 'moved');
    path = `${dir}/moved/${name}`;
    expect(state().path).toBe(path);
    // Both windows have changes: Ctrl+S asks first.
    const field = $('.nx-present textarea') ?? $('input[type=text]');
    Object.assign(field, { value: 'Mine' }).dispatchEvent(new Event('input', { bubbles: true }));
    await system.vfs.writeFile(path, data('Three'));
    const press = () =>
      key($('.nx-write-page, .nx-whiteboard, .nx-mindmap, .nx-present textarea'), 's', { ctrlKey: true });
    press();
    await vi.waitFor(() => expect(confirm).toHaveBeenCalledOnce());
    expect(await system.vfs.readText(path)).toBe(data('Three'));
    expect(state().dirty).toBe(true);
    confirm.mockReturnValue(true);
    press();
    await vi.waitFor(() => expect(state().dirty).toBe(false));
    expect(await system.vfs.readText(path)).toContain('Mine');
    // The file is gone: the window has the only copy.
    await system.vfs.trash(path);
    expect(state().dirty).toBe(true);
  });

  it('Write adds no empty lines to a text file from Windows', async () => {
    const path = await openFile('nexus.write', 'a.txt', 'one\r\ntwo\r\n\r\nthree\r\n');
    expect(await saved($('.nx-write-page'), path)).toBe('one\ntwo\n\nthree\n');
  });

  it('Write shows the page setup of the document that was opened', async () => {
    const settings = { pageSize: 'Letter', orientation: 'landscape', margins: 'wide', fontFamily: 'mono' };
    await openFile('nexus.write', 'a.ndoc', '{"title":"A","content":"<p>a</p>"}');
    await system.vfs.writeFile(`${dir}/b.ndoc`, JSON.stringify({ title: 'B', content: '<p>b</p>', settings }));
    dialog.openFile = vi.fn(async () => `${dir}/b.ndoc`);
    $('[title=File]').click();
    [...document.querySelectorAll('[role=menuitem]')].find((item) => item.textContent?.startsWith('Open')).click();
    await vi.waitFor(() => expect($('.nx-write-page').textContent).toBe('b'));
    const shown = ['Page Size', 'Orientation', 'Margins', 'Font'].map((title) => $(`select[title="${title}"]`).value);
    expect(shown).toEqual(Object.values(settings));
  });

  it('Write goes to the heading that was clicked in the outline', async () => {
    await openFile('nexus.write', 'a.html', '<h1 id="1-intro">Intro</h1><h2>Same</h2><h1>B</h1><h2>Same</h2>');
    /** @type {number[]} */
    const seen = [];
    const headings = [...$('.nx-write-page').children];
    for (const [i, heading] of headings.entries()) heading.scrollIntoView = () => seen.push(i);
    const items = await vi.waitFor(() => {
      const found = [...document.querySelectorAll('.nx-write-outline-item')];
      expect(found).toHaveLength(4);
      return found;
    });
    for (const item of items) /** @type {HTMLElement} */ (item).click();
    expect(seen).toEqual([0, 1, 2, 3]);
  });

  it.each(['nexus.write', 'nexus.whiteboard', 'nexus.mindmap'])(
    '%s suggests a file name in any language',
    async (id) => {
      await system.lifecycle.launch(id);
      dialog.saveFile = vi.fn(async () => null);
      const title = $('input[type=text]');
      Object.assign(title, { value: 'Grüße an 東京' }).dispatchEvent(new Event('input'));
      key($('.nx-write-page, .nx-whiteboard, .nx-mindmap'), 's', { ctrlKey: true });
      await vi.waitFor(() => expect(dialog.saveFile).toHaveBeenCalled());
      expect(dialog.saveFile.mock.calls[0][0].suggestedName).toMatch(/^grüße_an_東京\./);
    },
  );

  it('Write prints the document with its page setup, and not the desktop', async () => {
    const settings = { pageSize: 'Letter', orientation: 'landscape', margins: 'narrow' };
    await openFile('nexus.write', 'a.ndoc', JSON.stringify({ content: '<h1>Head</h1><p>text</p>', settings }));
    const zoom = $('.nx-write-toolbar [title="Zoom"]');
    zoom.value = '1.5';
    zoom.dispatchEvent(new Event('change'));
    window.dispatchEvent(new Event('beforeprint'));
    const paper = $('body > .nx-write-print');
    expect(paper.querySelector('.nx-write-page').hasAttribute('style')).toBe(false); // the zoom of the screen
    expect(paper.querySelector('.nx-write-page').innerHTML).toBe('<h1>Head</h1><p>text</p>');
    expect(paper.querySelector('style').textContent).toMatch(/size: Letter landscape; margin: 12.7mm/);
    window.dispatchEvent(new Event('afterprint'));
    expect($('.nx-write-print')).toBeNull();
  });

  it('Diff tells the umlauts of old Windows texts apart', async () => {
    const [fileA, fileB] = [`${dir}/a.txt`, `${dir}/b.txt`];
    await system.vfs.writeFile(fileA, new Uint8Array([0x4d, 0xe4, 0x72, 0x7a])); // März
    await system.vfs.writeFile(fileB, new Uint8Array([0x4d, 0xf6, 0x72, 0x7a])); // Mörz
    await system.lifecycle.launch('nexus.diff', { fileA, fileB });
    await vi.waitFor(() => expect($('.nx-diff-deleted')?.textContent).toContain('März'));
    await vi.waitFor(() => expect($('.nx-diff-added')?.textContent).toContain('Mörz'));
  });

  it('Mind Map shows the note of the selected topic', async () => {
    await openFile('nexus.mindmap', 'a.md', '# A\n\n> About A\n> and more\n\n- B');
    const note = $('.nx-mindmap-note');
    expect([note.hidden, note.textContent]).toEqual([false, 'About A\nand more']);
    key($('.nx-mindmap'), 'Tab'); // a new topic, which is then selected
    expect(note.hidden).toBe(true);
  });

  it('Mind Map takes back a title, a layout and a new topic, and goes on from there', async () => {
    await openFile('nexus.mindmap', 'a.nmap', '{"title":"A","root":{"id":"root","text":"A"}}');
    const map = $('.nx-mindmap');
    const [title, layout] = [map.querySelector('.nx-mindmap-title-area input'), map.querySelector('select')];
    const state = () => {
      const { root, layout: mode } = JSON.parse(mounted.get('nexus.mindmap').saveState().mapData);
      return [root.text, mode, root.children.length, title.value, layout.value].join(' ');
    };
    title.dispatchEvent(new Event('focus'));
    title.value = 'B';
    title.dispatchEvent(new Event('input'));
    layout.value = 'org';
    layout.dispatchEvent(new Event('change'));
    key(map, 'Tab');
    expect(state()).toBe('B org 1 B org');
    const seen = [];
    for (let i = 0; i < 3; i++) {
      key(map, 'z', { ctrlKey: true });
      seen.push(state());
    }
    expect(seen).toEqual(['B org 0 B org', 'B right 0 B right', 'A right 0 A right']);
    key(map, 'Z', { ctrlKey: true, shiftKey: true });
    expect(state()).toBe('B right 0 B right');
    key(map, 'Tab'); // the topic that was selected is gone, the main topic is selected again
    expect(state()).toBe('B right 1 B right');
  });

  it('Whiteboard keeps a move as a change that Undo takes back, without the title and the view', async () => {
    await openFile('nexus.whiteboard', 'a.nboard', JSON.stringify({ title: 'A', elements: [box('a', 0, 0)] }));
    const view = $('.nx-whiteboard-viewport');
    drag(view, [[10, 10]]); // only a click
    expect(mounted.get('nexus.whiteboard').saveState().dirty).toBe(false);
    drag(view, [
      [10, 10],
      [20, 15],
      [40, 30],
    ]);
    expect(mounted.get('nexus.whiteboard').saveState().dirty).toBe(true);
    expect(board().elements[0]).toMatchObject({ x: 30, y: 20 });
    const title = $('.nx-whiteboard-title-area input');
    title.value = 'B';
    title.dispatchEvent(new Event('input'));
    view.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, cancelable: true }));
    key($('.nx-whiteboard'), 'z', { ctrlKey: true });
    expect(board()).toMatchObject({ title: 'B', viewport: { y: -100 }, elements: [{ x: 0, y: 0 }] });
  });

  it('Whiteboard draws the next stroke in a new color and leaves the others as they are', async () => {
    await openFile('nexus.whiteboard', 'a.nboard', JSON.stringify({ title: 'A', elements: [box('a', 0, 0)] }));
    const [root, view] = [$('.nx-whiteboard'), $('.nx-whiteboard-viewport')];
    const color = (i) => root.querySelectorAll('.nx-whiteboard-color-swatch')[i].click();
    drag(view, [[10, 10]]); // selects the box
    key(root, 'p');
    color(2);
    const line = [
      [100, 100],
      [150, 150],
    ];
    drag(view, line);
    color(3);
    drag(view, line);
    expect(board().elements.map((el) => el.stroke)).toEqual(['#000000', '#16a34a', '#dc2626']);
  });

  it('Whiteboard does not delete a new shape with the next key, and makes a note as high as its text', async () => {
    const text = 'word '.repeat(80);
    const note = { id: 'n', type: 'sticky', x: 0, y: 0, width: 140, height: 140, text };
    await openFile('nexus.whiteboard', 'a.nboard', JSON.stringify({ title: 'A', elements: [note] }));
    const [root, view] = [$('.nx-whiteboard'), $('.nx-whiteboard-viewport')];
    key(root, 'r');
    drag(view, [
      [500, 10],
      [550, 60],
    ]);
    key(root, 'Delete');
    expect(board().elements).toHaveLength(2);
    key(root, 'v');
    drag(view, [[70, 300]]); // the lower part of the text
    key(root, 'Delete');
    expect(board().elements.map((el) => el.type)).toEqual(['rect']);
  });

  it('Whiteboard moves the view with Space, redoes with Ctrl+Shift+Z and leaves Ctrl+A alone', async () => {
    await openFile('nexus.whiteboard', 'a.nboard', JSON.stringify({ title: 'A', elements: [box('a', 0, 0)] }));
    const [root, view] = [$('.nx-whiteboard'), $('.nx-whiteboard-viewport')];
    const way = [
      [10, 10],
      [30, 40],
    ];
    key(root, 'a', { ctrlKey: true });
    key(root, ' ');
    drag(view, way);
    window.dispatchEvent(new KeyboardEvent('keyup', { key: ' ' }));
    expect(board()).toMatchObject({ viewport: { x: 20, y: 30 }, elements: [{ x: 0 }] });
    drag(view, [
      [40, 40],
      [50, 40],
    ]);
    expect(board().elements).toMatchObject([{ id: 'a', x: 10 }]); // the select tool is still active
    key(root, 'z', { ctrlKey: true });
    key(root, 'Z', { ctrlKey: true, shiftKey: true });
    expect(board().elements[0].x).toBe(10);
  });

  it('Whiteboard draws nothing under its zoom buttons and ends a stroke that the system stops', async () => {
    await openFile('nexus.whiteboard', 'a.nboard', JSON.stringify({ title: 'A', elements: [] }));
    const [root, view] = [$('.nx-whiteboard'), $('.nx-whiteboard-viewport')];
    key(root, 'p');
    drag(root.querySelector('.nx-whiteboard-zoom-widget button'), [[10, 10]]);
    expect(board().elements).toEqual([]);
    const fire = (type, clientX) => view.dispatchEvent(new MouseEvent(type, { clientX, clientY: 5, bubbles: true }));
    fire('pointerdown', 5);
    fire('pointermove', 20);
    fire('pointercancel', 20);
    fire('pointermove', 90);
    expect(board().elements.map((el) => el.points.length)).toEqual([2]);
  });

  it('Whiteboard makes a dot with a click of the pen, and the eraser finds it', async () => {
    await openFile('nexus.whiteboard', 'a.nboard', JSON.stringify({ title: 'A', elements: [] }));
    const [root, view] = [$('.nx-whiteboard'), $('.nx-whiteboard-viewport')];
    key(root, 'p');
    drag(view, [[50, 50]]);
    expect(board().elements[0].points).toHaveLength(2);
    key(root, 'e');
    drag(view, [[50, 50]]);
    expect(board().elements).toEqual([]);
  });

  it('Whiteboard shows the zoom that was saved with the board', async () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600);
    await openFile('nexus.whiteboard', 'a.nboard', '{"elements":[],"viewport":{"x":0,"y":0,"zoom":2}}');
    await vi.waitFor(() => expect($('.nx-whiteboard').textContent).toContain('200%'));
  });

  it('Present shows the slides in the presenter view and follows the keys there', async () => {
    await openFile('nexus.present', 'talk.md', '# One\n\nNote: hello\n\n---\n\n# Two\n\n---\n\n# Three');
    [...document.querySelectorAll('.nx-present button')].find((b) => /Presenter/.test(b.textContent)).click();
    const view = () =>
      ['current-preview h1', 'next-preview', 'notes-body'].map((c) => $(`.nx-presenter-${c}`).textContent);
    expect(view()).toEqual(['One', expect.stringContaining('Two'), 'hello']);
    expect(document.activeElement?.textContent).toBe('Next Slide'); // Space must not reset the timer
    for (const name of ['ArrowRight', 'PageDown', 'p', 'f']) key(document.activeElement, name);
    expect(view()).toEqual(['Three', 'End of Presentation', 'No notes for this slide.']);
    expect(document.querySelectorAll('.nx-presenter-modal, .nx-present-fullscreen-overlay')).toHaveLength(1);
  });

  it('Present exports what was typed a moment ago', async () => {
    const path = await openFile('nexus.present', 'talk.md', '# One');
    vi.spyOn(dialog, 'saveFile').mockResolvedValue(`${dir}/talk.html`);
    Object.assign($('.nx-present textarea'), { value: '# One\n\nlast words' }).dispatchEvent(new Event('input'));
    [...document.querySelectorAll('.nx-present button')].find((b) => /Export/.test(b.textContent)).click();
    await vi.waitFor(async () => expect(await system.vfs.exists(`${dir}/talk.html`)).toBe(true));
    expect(await system.vfs.readText(`${dir}/talk.html`)).toContain('last words');
    expect(await system.vfs.readText(path)).toBe('# One');
  });

  it('Present shows the pictures next to its file, and puts them into the export', async () => {
    await system.vfs.writeFile(`${dir}/pic.png`, new Blob(['png'], { type: 'image/png' }));
    await openFile('nexus.present', 'talk.md', '# One\n\n![A](pic.png)');
    const src = `data:image/png;base64,${btoa('png')}`;
    expect($('.nx-present-slide-body img').getAttribute('src')).toBe(src);
    vi.spyOn(dialog, 'saveFile').mockResolvedValue(`${dir}/talk.html`);
    [...document.querySelectorAll('.nx-present button')].find((b) => /Export/.test(b.textContent)).click();
    await vi.waitFor(async () => expect(await system.vfs.exists(`${dir}/talk.html`)).toBe(true));
    expect(await system.vfs.readText(`${dir}/talk.html`)).toContain(src);
  });

  it('Present counts the slides of the opened file, and starts a new one at slide 1', async () => {
    await openFile('nexus.present', 'talk.md', '# One\n\n---\n\n# Two');
    expect($('.nx-present-editor-header').lastChild.textContent).toBe('2 slides');
    const press = (name) =>
      [...document.querySelectorAll('.nx-present button')].find((b) => b.textContent.trim() === name).click();
    press('Next');
    press('New');
    await vi.waitFor(() => expect($('.nx-present-slide-counter').textContent).toBe('Slide 1 of 5'));
    expect($('.nx-present-editor-header').lastChild.textContent).toBe('5 slides');
  });

  it('Present leaves Ctrl+P, Ctrl+F and the keys of its lists and buttons to the browser', async () => {
    await openFile('nexus.present', 'talk.md', '# One\n\n---\n\n# Two');
    const button = $('.nx-present-nav-bar button');
    const free = [
      key(button, 'p', { ctrlKey: true }),
      key(button, 'f', { metaKey: true }),
      key(button, ' '),
      key($('.nx-present select'), 'ArrowDown'),
    ];
    expect(free).toEqual([true, true, true, true]);
    expect($('.nx-presenter-modal, .nx-present-fullscreen-overlay')).toBeNull();
    expect(key(button, 'ArrowRight')).toBe(false);
    expect($('.nx-present-slide-counter').textContent).toBe('Slide 2 of 2');
  });
});
