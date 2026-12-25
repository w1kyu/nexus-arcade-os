// @vitest-environment jsdom
// Notes saves by itself. Typed text must end up in its note, and only there.
import { undo } from '@codemirror/commands';
import { EditorView } from '@codemirror/view';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bootAllApps, stubBrowserGaps } from '../helpers/all-apps.js';
import { mount } from '../../src/apps/notes/index.js';
import { parseFrontMatter, serializeFrontMatter } from '../../src/apps/notes/model.js';

let system;
/** @type {any} */
let ctx;
/** @type {HTMLElement} */
let host;
/** @type {any} */
let app;
let path;
/** @type {Promise<string>} the window */
let opened;
beforeEach(async () => {
  stubBrowserGaps();
  const onMount = (m, result, args) => {
    if (m.id === 'nexus.notes') [host, ctx, app] = [args[0], args[1], result];
    return result;
  };
  ({ system } = await bootAllApps({ onMount }));
  path = `${system.vfs.home}/Documents/Notes/Plan.md`;
  await system.vfs.writeFile(path, 'first', { createParents: true });
  opened = system.lifecycle.launch('nexus.notes', { path });
  await opened;
  await vi.waitFor(() => expect(app).toBeTruthy());
});
afterEach(async () => {
  await settle(200); // the app may still be reading the folder
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await system?.stop();
  app = undefined;
  document.body.innerHTML = '';
});

/** @returns {any} the editor lives in a shadow root */
const editor = () => {
  const shadow = /** @type {any} */ ([...host.querySelectorAll('*')].find((el) => el.shadowRoot)?.shadowRoot);
  return EditorView.findFromDOM(shadow.querySelector('.cm-content'));
};
const type = (text) => editor().dispatch({ changes: { from: editor().state.doc.length, insert: text } });
const press = (label) => /** @type {HTMLElement} */ (host.querySelector(`[aria-label="${label}"]`)).click();
const body = async (p = path) => parseFrontMatter(await system.vfs.readText(p)).body;
const stored = async () => JSON.stringify(await ctx.storage.kv.entries());
const settle = (ms = 1100) => new Promise((r) => setTimeout(r, ms)); // longer than the autosave
const notes = async () => (await system.vfs.list(`${system.vfs.home}/Documents/Notes`)).map((n) => n.name).sort();

describe('Notes', () => {
  it('does not write a note that is only looked at', async () => {
    await settle();
    expect(await system.vfs.readText(path)).toBe('first');
    await system.vfs.writeFile(path, 'from\r\nWindows'); // as another app does
    await vi.waitFor(() => expect(editor().state.doc.toString()).toBe('from\nWindows'));
    await settle();
    expect(await system.vfs.readText(path)).toBe('from\r\nWindows');
  });

  it('does not bring a note back that was moved to the trash right after typing', async () => {
    type(' second');
    press('Move to Trash');
    await settle();
    expect(await notes()).not.toContain('Plan.md');
    /** @type {HTMLElement} */ (
      [...host.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Trash'))
    ).click();
    /** @type {HTMLElement} */ (
      [...host.querySelectorAll('button')].find((b) => b.textContent === 'Restore note')
    ).click();
    await vi.waitFor(async () => expect(await body()).toBe('first second'));
  });

  it('drops a note that another window moves to the trash', async () => {
    await system.vfs.trash(path);
    await vi.waitFor(() => expect(app.saveState().activePath).not.toBe(path));
  });

  it('keeps both texts when another window changes the note while it is typed in', async () => {
    await settle(300);
    type(' here');
    await system.vfs.writeFile(path, 'first there');
    await vi.waitFor(async () => expect(await body()).toBe('first here'));
    const other = (await notes()).find((n) => n.startsWith('Plan') && n !== 'Plan.md');
    expect(await body(`${system.vfs.home}/Documents/Notes/${other}`)).toBe('first there');
    expect(editor().state.doc.toString()).toBe('first here');
  });

  it('keeps both texts when another window saves the note right before its own write', async () => {
    await settle(300);
    const { writeFile } = ctx.fs;
    vi.spyOn(ctx.fs, 'writeFile').mockImplementationOnce(async (/** @type {any[]} */ ...args) => {
      await system.vfs.writeFile(path, 'first there');
      return writeFile(...args);
    });
    type(' here');
    await vi.waitFor(async () => expect(await body()).toBe('first here'), 3000);
    const other = (await notes()).find((n) => n.startsWith('Plan') && n !== 'Plan.md');
    expect(await body(`${system.vfs.home}/Documents/Notes/${other}`)).toBe('first there');
  });

  it('saves an encrypted note before it locks', async () => {
    ctx.dialog.prompt = async () => 'secret';
    press('Lock note with password');
    await vi.waitFor(() => expect(host.querySelector('[aria-label="Lock now"]')).toBeTruthy());
    type(' second');
    press('Lock now');
    await vi.waitFor(() => expect(host.querySelector('input[type=password]')).toBeTruthy());
    const { meta } = parseFrontMatter(await system.vfs.readText(path));
    expect(await ctx.crypto.decryptText(meta.encrypted, 'secret')).toBe('first second');
  });

  it('does not lock an encrypted note while a save runs that then fails', async () => {
    ctx.dialog.prompt = async () => 'secret';
    press('Lock note with password');
    await vi.waitFor(() => expect(host.querySelector('[aria-label="Lock now"]')).toBeTruthy());
    let fail = /** @type {(e: Error) => void} */ (() => {});
    const write = vi.spyOn(ctx.fs, 'writeFile').mockRejectedValue(new Error('No space left'));
    write.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
    type(' second');
    await vi.waitFor(() => expect(write).toHaveBeenCalled());
    press('Lock now');
    fail(new Error('No space left'));
    await vi.waitFor(() => expect(write).toHaveBeenCalledTimes(2));
    write.mockRestore();
    expect(await app.canClose()).toBe(true);
    const { meta } = parseFrontMatter(await system.vfs.readText(path));
    expect(await ctx.crypto.decryptText(meta.encrypted, 'secret')).toBe('first second');
  });

  it('says so when a note cannot be saved, and asks before it closes', async () => {
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    const write = vi.spyOn(ctx.fs, 'writeFile').mockRejectedValue(new Error('No space left'));
    type(' second');
    expect(await app.canClose()).toBe(false);
    expect(confirm).toHaveBeenCalled();
    expect(host.querySelector('[data-status=failed]')?.textContent).toBe('Could not be saved');
    write.mockRestore();
    expect(await app.canClose()).toBe(true);
    expect(await body()).toBe('first second');
  });

  it('keeps the text of two notes when the save of the first fails while the second is saved', async () => {
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    const other = path.replace('Plan', 'Other');
    await system.vfs.writeFile(other, 'other');
    await vi.waitFor(() => expect(host.textContent).toContain('Other'));

    let fail = /** @type {(e: Error) => void} */ (() => {});
    const write = vi.spyOn(ctx.fs, 'writeFile').mockRejectedValue(new Error('No space left'));
    write.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
    type(' second');
    const inList = [...host.querySelectorAll('.nx-notes-list-pane *')].filter((el) => el.textContent === 'Other');
    /** @type {HTMLElement} */ (inList.at(-1)).click(); // starts the save of the first note
    expect(app.saveState().activePath).toBe(other);
    await vi.waitFor(() => expect(write).toHaveBeenCalledTimes(1));
    type(' text');
    press('Pin note'); // saves the second note at once
    await vi.waitFor(() => expect(write).toHaveBeenCalledTimes(2));
    fail(new Error('No space left'));
    expect(await app.canClose()).toBe(false);
    expect(confirm).toHaveBeenCalled();
    write.mockRestore();
    expect(await app.canClose()).toBe(true);
    expect(await body()).toBe('first second');
    expect(await body(other)).toBe('other text');
  });

  const openAgain = async () => {
    const again = await mount(document.body.appendChild(document.createElement('div')), ctx, { path });
    again.unmount?.();
  };

  it('saves the text typed right before the browser tab was closed', async () => {
    type(' second');
    await settle(300); // drafts are written after 100 ms
    app.unmount();
    expect(await body()).toBe('first');
    await openAgain();
    expect(await body()).toBe('first second');
    await system.vfs.writeFile(path, 'later');
    await openAgain(); // only once
    expect(await body()).toBe('later');
  });

  it('keeps both texts when the note changed after the browser tab was closed', async () => {
    const draft = { id: 'x', owner: 'gone', path, text: 'first second', at: Date.now() - 1000 };
    await ctx.storage.kv.set('draft:x', draft);
    await system.vfs.writeFile(path, 'later');
    await openAgain();
    expect(await body()).toBe('later');
    const other = (await notes()).find((n) => n.startsWith('Plan') && n !== 'Plan.md');
    expect(await body(`${system.vfs.home}/Documents/Notes/${other}`)).toBe('first second');
  });

  it('leaves the text of a closed browser tab to the tab that was faster', async () => {
    await ctx.storage.kv.set('draft:x', { id: 'x', owner: 'gone', path, text: 'left', at: Date.now() + 9000 });
    /** @type {any} */
    let faster;
    const { kv } = ctx.storage;
    const entries = async () => {
      const list = await kv.entries();
      if (faster) return list;
      faster = await mount(document.body.appendChild(document.createElement('div')), ctx, { path });
      expect(await body()).toBe('left');
      await system.vfs.writeFile(path, 'left and typed on');
      return list; // the text was saved since
    };
    const slower = { ...ctx, storage: { ...ctx.storage, kv: { ...kv, entries } } };
    const app = await mount(document.body.appendChild(document.createElement('div')), slower, { path });
    expect(await body()).toBe('left and typed on');
    for (const window of [faster, app]) window.unmount();
  });

  it('shows a long list in steps, and a click keeps what is shown', async () => {
    const files = Array.from({ length: 250 }, (_, i) => `${system.vfs.home}/Documents/Notes/n${i}.md`);
    await system.lifecycle.close(await opened); // an open window draws its list again for each file
    for (const file of files) await system.vfs.writeFile(file, 'text');
    await system.lifecycle.launch('nexus.notes', { path });
    const cards = () => /** @type {NodeListOf<HTMLElement>} */ (host.querySelectorAll('.nx-notes-card'));
    await vi.waitFor(() => expect(cards()).toHaveLength(200));
    host.querySelector('.nx-notes-list').dispatchEvent(new Event('scroll'));
    expect(cards()).toHaveLength(251);
    cards()[240].click();
    expect(cards()).toHaveLength(251);
    expect(cards()[240].classList.contains('is-active')).toBe(true);
  });

  it('never keeps the text of an encrypted note readable', async () => {
    ctx.dialog.prompt = async () => 'secret';
    press('Lock note with password');
    await vi.waitFor(() => expect(host.querySelector('[aria-label="Lock now"]')).toBeTruthy());
    type(' second');
    await settle(300);
    expect(JSON.stringify(await ctx.storage.kv.entries())).not.toContain('second');
  });

  it('drops the readable draft when the note gets a password, also if the save fails', async () => {
    ctx.dialog.prompt = async () => 'secret';
    type(' second');
    await settle(300);
    expect(JSON.stringify(await ctx.storage.kv.entries())).toContain('second');
    const write = vi.spyOn(ctx.fs, 'writeFile').mockRejectedValue(new Error('No space left'));
    press('Lock note with password');
    // The autosave can come before the password: then the first save that fails is still readable.
    await vi.waitFor(() => expect(write.mock.lastCall?.[1]).toMatch(/^encrypted:/m));
    await vi.waitFor(async () => expect(await stored()).not.toContain('second'));
  });

  it('locks the text that a closed window left behind with the password of its note', async () => {
    ctx.dialog.prompt = async () => 'secret';
    const id = `closed:${path}`;
    const draft = { id, owner: 'a closed window', path, text: 'typed elsewhere', at: Date.now() };
    await ctx.storage.kv.set(`draft:${id}`, draft);
    press('Lock note with password');
    await vi.waitFor(() => expect(host.querySelector('[aria-label="Lock now"]')).toBeTruthy());
    expect(await stored()).not.toContain('typed elsewhere');

    const open = await system.lifecycle.launch('nexus.notes');
    await system.lifecycle.close(open, { force: true });
    await system.lifecycle.launch('nexus.notes'); // the next start brings it back
    await vi.waitFor(async () => expect((await notes()).filter((n) => n.startsWith('Plan'))).toHaveLength(2));
    const copy = (await notes()).find((n) => n.startsWith('Plan') && n !== 'Plan.md');
    const text = await system.vfs.readText(path.replace('Plan.md', copy));
    expect(text).not.toContain('typed elsewhere');
    expect(await ctx.crypto.decryptText(parseFrontMatter(text).meta.encrypted, 'secret')).toBe('typed elsewhere');
  });

  it('does not encrypt the text of a closed window a second time', async () => {
    const meta = { ...parseFrontMatter('').meta, encrypted: await ctx.crypto.encrypt('typed elsewhere', 'old') };
    const text = serializeFrontMatter(meta, '');
    await ctx.storage.kv.set('draft:x', { id: 'x', owner: 'a closed window', path, text, at: Date.now() });
    ctx.dialog.prompt = async () => 'secret';
    press('Lock note with password');
    await vi.waitFor(() => expect(host.querySelector('[aria-label="Lock now"]')).toBeTruthy());
    const draft = parseFrontMatter((await ctx.storage.kv.get('draft:x')).text);
    expect(await ctx.crypto.decryptText(draft.meta.encrypted, 'old')).toBe('typed elsewhere');
  });

  it('hides the text when another window gives the note a password', async () => {
    const meta = { ...parseFrontMatter('').meta, encrypted: await ctx.crypto.encrypt('first', 'secret') };
    await system.vfs.writeFile(path, serializeFrontMatter(meta, ''));
    await vi.waitFor(() => expect(host.querySelector('input[type=password]')).toBeTruthy());
  });

  it('does not bring the text of another note with undo', async () => {
    const other = path.replace('Plan', 'Other');
    await system.vfs.writeFile(other, 'other');
    app.onLaunch({ path: other });
    await vi.waitFor(() => expect(editor().state.doc.toString()).toBe('other'));
    undo(editor());
    expect(editor().state.doc.toString()).toBe('other');
    type(' text');
    undo(editor());
    expect(editor().state.doc.toString()).toBe('other');
  });

  describe('puts a slow result into the note it was made for', () => {
    let other;
    /** @type {(text: string) => void} */
    let answer;
    const openNote = async (p, text) => {
      app.onLaunch({ path: p });
      await vi.waitFor(() => expect(editor().state.doc.toString()).toBe(text));
    };
    const ask = async (label) => {
      press('AI Assistant');
      /** @type {HTMLElement} */ (
        [...document.querySelectorAll('.nx-notes-ai-menu button')].find((b) => b.textContent === label)
      ).click();
      await vi.waitFor(() => expect(ctx.ai.complete).toHaveBeenCalled());
    };
    beforeEach(async () => {
      document.execCommand = () => false; // CodeMirror needs both to put in text, jsdom has none
      Range.prototype.getClientRects ??= () => /** @type {any} */ ([]);
      other = path.replace('Plan', 'Other');
      await system.vfs.writeFile(other, 'other');
      vi.spyOn(ctx.ai, 'isAvailable').mockReturnValue(true);
      vi.spyOn(ctx.ai, 'complete').mockImplementation(() => new Promise((resolve) => (answer = resolve)));
      await openNote(other, 'other');
      await openNote(path, 'first');
    });

    it('an AI answer, also when that note was renamed', async () => {
      await ask('Summarize Note');
      await openNote(other, 'other');
      const renamed = path.replace('Plan', 'Idea');
      await system.vfs.move(path, renamed);
      await vi.waitFor(() => expect(host.textContent).toContain('Idea'));
      answer('short');
      await vi.waitFor(async () => expect(await body(renamed)).toContain('first\n\n## Summary\nshort'), 3000);
      expect(editor().state.doc.toString()).toBe('other');
      expect(await body(other)).toBe('other');
    });

    it('a corrected text, unless the note was changed meanwhile', async () => {
      await ask('Fix Grammar (EN/DE)');
      await openNote(other, 'other');
      answer('First.');
      await vi.waitFor(async () => expect(await body()).toBe('First.'), 3000);
      expect(await body(other)).toBe('other');

      const notify = vi.spyOn(ctx, 'notify');
      ctx.ai.complete.mockClear();
      await ask('Fix Grammar (EN/DE)');
      type(' text');
      answer('Other.');
      await vi.waitFor(() =>
        expect(notify).toHaveBeenCalledWith({ title: expect.stringContaining('“Other” was changed') }),
      );
      expect(editor().state.doc.toString()).toBe('other text');
    });

    it('a pasted image', async () => {
      const write = ctx.fs.writeFile;
      let stored = () => {};
      ctx.fs.writeFile = async (p, ...rest) => {
        if (p.endsWith('.png')) await new Promise((resolve) => (stored = () => resolve(undefined)));
        return write(p, ...rest);
      };
      URL.createObjectURL = () => 'blob:image';
      const files = [new File(['x'], 'a.png', { type: 'image/png' })];
      const paste = Object.assign(new Event('paste', { bubbles: true, cancelable: true }), {
        clipboardData: { files },
      });
      editor().contentDOM.dispatchEvent(paste);
      await openNote(other, 'other');
      await vi.waitFor(async () => {
        stored();
        expect(await body()).toMatch(/!\[image-\d+\.png\]/);
      }, 3000);
      expect(editor().state.doc.toString()).toBe('other');
      ctx.fs.writeFile = write;
    });
  });

  it('goes along when Files renames the open note or its folder', async () => {
    const dir = `${system.vfs.home}/Documents/Notes`;
    type(' second');
    await system.vfs.move(path, `${dir}/Idea.md`);
    await vi.waitFor(() => expect(app.saveState().activePath).toBe(`${dir}/Idea.md`));
    await settle();
    expect(await notes()).toEqual(['Idea.md']);
    expect(await body(`${dir}/Idea.md`)).toBe('first second');

    await system.vfs.mkdir(`${dir}/Uni`);
    await system.vfs.move(`${dir}/Idea.md`, `${dir}/Uni/Idea.md`);
    await vi.waitFor(() => expect(app.saveState().activePath).toBe(`${dir}/Uni/Idea.md`));
    await system.vfs.move(`${dir}/Uni`, `${dir}/School`);
    await vi.waitFor(() => expect(app.saveState().activePath).toBe(`${dir}/School/Idea.md`));
    type(' third');
    await settle();
    expect(await notes()).toEqual(['School']);
    expect(await body(`${dir}/School/Idea.md`)).toBe('first second third');
    expect(host.querySelector('.nx-notes-sidebar')?.textContent).not.toContain('Uni');

    await system.vfs.trash(`${dir}/School`);
    await vi.waitFor(() => expect(app.saveState().activePath).toBeNull());
    await vi.waitFor(() => expect(host.querySelector('.nx-notes-sidebar')?.textContent).not.toContain('School'));
  });

  it('opens the menus for templates, import and export', () => {
    for (const [name, entry] of [
      ['Templates', 'Meeting notes'],
      ['Import', 'Import Markdown folder'],
      ['Export', 'Export note (.md)'],
    ]) {
      const has = (b) => b.textContent === name || b.getAttribute('aria-label') === name;
      /** @type {HTMLElement} */ ([...host.querySelectorAll('button')].find(has)).click();
      expect(document.querySelector('.nx-menu')?.textContent).toContain(entry);
    }
  });

  it('imports a folder with its images, all extensions and old Windows text', async () => {
    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});
    const open = (label) =>
      [...document.querySelectorAll('button, [role=menuitem]')].find((b) => b.textContent === label);
    open('Import').click();
    open('Import Markdown folder').click();
    const input = click.mock.contexts[0];
    const file = (name, data, type = '') =>
      Object.defineProperty(new File([data], name, { type }), 'webkitRelativePath', { value: `Trip/${name}` });
    const files = [
      file('A.markdown', '![](my%20pic.png)'),
      file('B.MD', 'b'),
      file('C.txt', new Uint8Array([0x47, 0x72, 0xfc, 0xdf, 0x65])),
      file('my pic.png', 'png', 'image/png'),
    ];
    Object.defineProperty(input, 'files', { value: files });
    input.dispatchEvent(new Event('change'));
    const dir = `${system.vfs.home}/Documents/Notes/Trip`;
    await vi.waitFor(() => expect(app.saveState().activePath).toBe(`${dir}/C.md`));
    expect((await system.vfs.list(dir)).map((n) => n.name).sort()).toEqual(['A.md', 'B.md', 'C.md', 'my pic.png']);
    expect(await body(`${dir}/C.md`)).toBe('Grüße');
    app.onLaunch({ path: `${dir}/A.md` });
    await vi.waitFor(() => expect(host.querySelector('.nx-markdown')?.innerHTML).toMatch(/blob:/));
  });

  it('says so when a note cannot be renamed, and changes nothing', async () => {
    await system.vfs.writeFile(path, '# Plan\ntext');
    await vi.waitFor(() => expect(editor().state.doc.toString()).toBe('# Plan\ntext'));
    const notify = vi.spyOn(ctx, 'notify');
    vi.spyOn(ctx.fs, 'move').mockRejectedValue(new Error('No space left'));
    const title = /** @type {HTMLInputElement} */ (host.querySelector('[data-testid=note-title]'));
    title.value = 'Other';
    title.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(notify).toHaveBeenCalledWith({ title: 'The note could not be renamed to “Other”.' }));
    expect(title.value).toBe('Plan');
    type('!');
    await settle();
    expect(await body()).toBe('# Plan\ntext!');
  });

  it('the preview finds the same pictures as the export, also outside the folder of the note', async () => {
    const png = () => new Blob(['png'], { type: 'image/png' });
    await system.vfs.writeFile(`${ctx.fs.home}/Documents/outside.png`, png());
    await system.vfs.writeFile(`${ctx.fs.home}/Documents/Notes/pic one.png`, png());
    type('\n\n![A](../outside.png) ![B](./x/../pic%20one.png) ![C](https://example.com/b.png) ![D](Plan.md)');
    const srcs = () => [...host.querySelectorAll('.nx-markdown img')].map((img) => img.getAttribute('src'));
    const blob = expect.stringMatching(/^blob:/);
    await vi.waitFor(() => expect(srcs()).toEqual([blob, blob, null, null]));
  });

  it('the preview shows a picture again after it was edited, inside and outside the folder of the notes', async () => {
    const files = ['Documents/outside.png', 'Documents/Notes/in.png'].map((name) => `${ctx.fs.home}/${name}`);
    const draw = async (/** @type {string} */ text) => {
      for (const file of files) await system.vfs.writeFile(file, new Blob([text], { type: 'image/png' }));
    };
    const sizes = new Map(); // of the pictures behind the addresses
    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
      sizes.set(`blob:${sizes.size}`, /** @type {Blob} */ (blob).size);
      return `blob:${sizes.size - 1}`;
    });
    await draw('1');
    type('\n\n![A](../outside.png) ![B](in.png)');
    const shown = () => [...host.querySelectorAll('.nx-markdown img')].map((img) => sizes.get(img.getAttribute('src')));
    await vi.waitFor(() => expect(shown()).toEqual([1, 1]));
    await draw('22');
    await vi.waitFor(() => expect(shown()).toEqual([2, 2]));
  });

  it('exports a note with its pictures', async () => {
    await system.vfs.writeFile(`${ctx.fs.home}/Documents/Notes/pic one.png`, new Blob(['png'], { type: 'image/png' }));
    type('\n\n![A](./pic%20one.png) ![B](https://example.com/b.png) ![C](Plan.md)');
    const download = vi.spyOn(ctx.fs, 'downloadBlob').mockImplementation(() => {});
    const click = (label) =>
      /** @type {HTMLElement} */ (
        [...document.querySelectorAll('button, [role=menuitem]')].find((b) => b.textContent === label)
      ).click();
    click('Export');
    click('Export note (.html)');
    await vi.waitFor(() => expect(download).toHaveBeenCalled());
    const page = new DOMParser().parseFromString(await download.mock.calls[0][0].text(), 'text/html');
    const srcs = [...page.querySelectorAll('img')].map((img) => img.getAttribute('src'));
    expect(srcs).toEqual([`data:image/png;base64,${btoa('png')}`, null, null]);
  });

  it('prints the note, and not the desktop, also when only the editor shows', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {
      window.dispatchEvent(new Event('beforeprint'));
      paper = document.querySelector('body > .nx-notes-print')?.textContent.trim();
      window.dispatchEvent(new Event('afterprint'));
    });
    let paper;
    const click = (label) =>
      /** @type {HTMLElement} */ (
        [...document.querySelectorAll('button, [role=menuitem]')].find((b) => b.textContent === label)
      ).click();
    click('Edit');
    type(' **second**');
    click('Export');
    click('Print / Save as PDF');
    await vi.waitFor(() => expect(print).toHaveBeenCalled());
    expect(paper).toBe('first second');
    click('Split');
    click('Edit');
    type(' third');
    const key = new KeyboardEvent('keydown', { key: 'p', ctrlKey: true, bubbles: true, cancelable: true });
    host.querySelector('.nx-notes-editor-pane')?.dispatchEvent(key);
    expect(key.defaultPrevented).toBe(true); // or the browser prints the desktop
    await vi.waitFor(() => expect(paper).toBe('first second third'));
    expect(document.querySelector('.nx-notes-print')).toBeNull();
  });
});
