// @ts-check
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { collectErrors, pressMod, startNexus, waitForStored } from '../helpers/nexus.js';

/** @typedef {import('@playwright/test').Page} Page */

async function openAppFromPalette(/** @type {Page} */ page, name, appId) {
  await pressMod(page, 'k');
  await expect(page.locator('.nx-palette-input')).toBeFocused();
  await page.keyboard.type(name);
  const opt = page.getByRole('option', { name: new RegExp(`^${name}`) }).first();
  await expect(opt).toBeVisible();
  await page.keyboard.press('Enter');
  const win = page.locator(`.nx-windows .nx-window[data-app="${appId}"]`);
  await expect(win).toBeVisible();
  return win;
}

test.describe('Phase 6 — Office & Creative Apps', () => {
  test.skip(({ isMobile }) => isMobile, 'keyboard and window flows');

  test('launches Sheets, Write, Whiteboard and Mind Map', async ({ page }) => {
    test.setTimeout(60_000);
    const errors = collectErrors(page);
    await startNexus(page);
    await page.keyboard.press('Escape');

    // 1. Nexus Sheets
    const sheetsWin = await openAppFromPalette(page, 'Nexus Sheets', 'nexus.sheets');
    await expect(sheetsWin.locator('.nx-sheets')).toBeVisible();
    await expect(sheetsWin.locator('.nx-sheets-formula')).toBeVisible();

    // 2. Nexus Write
    const writeWin = await openAppFromPalette(page, 'Nexus Write', 'nexus.write');
    await expect(writeWin.locator('.nx-write')).toBeVisible();
    await expect(writeWin.locator('.nx-write-page')).toBeVisible();

    // 3. Nexus Whiteboard
    const wbWin = await openAppFromPalette(page, 'Nexus Whiteboard', 'nexus.whiteboard');
    await expect(wbWin.locator('.nx-whiteboard')).toBeVisible();
    await expect(wbWin.locator('.nx-whiteboard-canvas')).toBeVisible();

    // 4. Nexus Mind Map
    const mmWin = await openAppFromPalette(page, 'Nexus Mind Map', 'nexus.mindmap');
    await expect(mmWin.locator('.nx-mindmap')).toBeVisible();
    await expect(mmWin.locator('.nx-mindmap-canvas')).toBeVisible();

    expect(errors).toEqual([]);
  });

  test('Sheets: type, move, fill, undo and scroll as in every spreadsheet', async ({ page }) => {
    test.setTimeout(60_000);
    const errors = collectErrors(page);
    await startNexus(page);
    await page.keyboard.press('Escape');
    const win = await openAppFromPalette(page, 'Nexus Sheets', 'nexus.sheets');
    await win.locator('.nx-sheets-formula').click(); // waits until the window stands still
    const grid = await win.locator('.nx-sheets-viewport').boundingBox();
    const at = (col, row) => /** @type {[number, number]} */ ([grid.x + 74 + 80 * col, grid.y + 36 + 24 * row]);
    const bar = win.locator('.nx-sheets-formula');
    const expectCell = async (col, row, raw) => {
      await page.mouse.click(...at(col, row));
      await expect(bar).toHaveValue(raw);
    };

    // Typing starts the edit; Enter and Tab go on to the next cell.
    await page.mouse.click(...at(0, 0));
    await page.keyboard.type('10\n20\n');
    await page.mouse.click(...at(1, 0));
    await page.keyboard.type('=A1*2');
    await page.keyboard.press('Tab');
    await page.keyboard.type('end\n');
    await expectCell(0, 1, '20');
    await expectCell(2, 0, 'end');

    // The formula bar keeps its text when another cell is clicked; Escape drops an edit.
    await bar.fill('changed');
    await expectCell(0, 1, '20');
    await expectCell(2, 0, 'changed');
    await page.mouse.dblclick(...at(2, 0));
    await page.keyboard.type('no');
    await page.keyboard.press('Escape');
    await expectCell(2, 0, 'changed');

    // Fill down, undo and redo in one step.
    await page.mouse.click(...at(1, 0));
    const handle = await win.locator('.nx-sheets-fill-handle').boundingBox();
    await page.mouse.move(handle.x + 3, handle.y + 3);
    await page.mouse.down();
    await page.mouse.move(...at(1, 2), { steps: 3 });
    await page.mouse.up();
    await expectCell(1, 2, '=A3*2');
    await pressMod(page, 'z');
    await expectCell(1, 1, '');
    await pressMod(page, 'Shift+z');
    await expectCell(1, 1, '=A2*2');

    // Copy and paste.
    await page.mouse.click(...at(0, 1));
    await pressMod(page, 'c');
    // Again until the browser has the copied text: nobody else pastes 20 ms after the copy.
    await expect(async () => {
      await page.mouse.click(...at(3, 3));
      await page.keyboard.press('ControlOrMeta+v'); // the paste comes from the system, not from the app's shortcut
      await expect(bar).toHaveValue('20', { timeout: 500 });
    }).toPass();
    await page.mouse.click(...at(1, 1));

    // The arrow keys keep the active cell and the column names in view.
    for (let i = 0; i < 40; i++) await page.keyboard.press('ArrowDown');
    await expect(win.locator('.nx-sheets-cell-addr')).toHaveText('B42');
    await expect(win.locator('.nx-sheets-cell.is-active')).toBeInViewport({ ratio: 1 });
    await expect(win.locator('.nx-sheets-col-header', { hasText: 'B' })).toBeInViewport({ ratio: 1 });
    expect(errors).toEqual([]);
  });

  test('Sheets: opening draws the grid once', async ({ page }) => {
    await startNexus(page);
    await page.keyboard.press('Escape');
    await page.evaluate(() => {
      const drawn = /** @type {any} */ (window.drawn = []);
      new MutationObserver((changes) => {
        // Every drawing of the grid makes a new corner.
        for (const { addedNodes } of changes)
          for (const node of addedNodes)
            if (/** @type {Element} */ (node).className === 'nx-sheets-corner') drawn.push(node);
      }).observe(document.body, { childList: true, subtree: true });
    });
    const win = await openAppFromPalette(page, 'Nexus Sheets', 'nexus.sheets');
    await win.locator('.nx-sheets-formula').click(); // waits until the window stands still
    expect(await page.evaluate(() => /** @type {any} */ (window).drawn.length)).toBe(1);
  });

  for (const [name, app] of [
    ['Nexus Whiteboard', 'whiteboard'],
    ['Nexus Mind Map', 'mindmap'],
  ]) {
    test(`${name}: opening draws the canvas once`, async ({ page }) => {
      await startNexus(page);
      await page.keyboard.press('Escape');
      await page.evaluate(() => {
        /** @type {any} */ (window).drawn = 0;
        // Every drawing after a change of the size sets the width of the canvas.
        new MutationObserver((changes) => {
          for (const { target } of changes) if (target.nodeName === 'CANVAS') /** @type {any} */ (window).drawn++;
        }).observe(document.body, { attributes: true, attributeFilter: ['width'], subtree: true });
      });
      const win = await openAppFromPalette(page, name, `nexus.${app}`);
      await win.locator('canvas').first().hover(); // waits until the window stands still
      expect(await page.evaluate(() => /** @type {any} */ (window).drawn)).toBe(1);
    });
  }

  test('Sheets: the open editor keeps every letter while the grid scrolls and changes its size', async ({ page }) => {
    const errors = collectErrors(page);
    await startNexus(page);
    await page.keyboard.press('Escape');
    const win = await openAppFromPalette(page, 'Nexus Sheets', 'nexus.sheets');
    const viewport = win.locator('.nx-sheets-viewport');
    const editor = win.locator('.nx-sheets-cell-editor');
    const bar = win.locator('.nx-sheets-formula');
    await bar.click(); // waits until the window stands still
    const grid = await viewport.boundingBox();
    await page.mouse.click(grid.x + 74, grid.y + 36);

    // The active cell is scrolled away: the first letter brings it back, the others follow.
    await viewport.evaluate((el) => el.scrollTo(300, 400));
    await expect(win.locator('.nx-sheets-cell-addr')).toHaveText('A1');
    await expect(win.locator('.nx-sheets-cell.is-active')).toHaveCount(0);
    await page.keyboard.type('hello', { delay: 40 });
    await expect(editor).toHaveValue('hello');
    await expect(editor).toBeInViewport({ ratio: 1 });

    await viewport.evaluate((el) => el.scrollTo(0, 30));
    await expect
      .poll(() =>
        win
          .locator('.nx-sheets-col-header')
          .first()
          .evaluate((el) => el.offsetTop),
      )
      .toBe(30);
    await page.keyboard.type(' you');
    await win.getByRole('button', { name: 'Maximize' }).evaluate((el) => el.click()); // leaves the focus alone
    await expect.poll(async () => (await viewport.boundingBox())?.width).toBeGreaterThan(grid.width);
    await page.keyboard.type(' all', { delay: 40 });
    await expect(editor).toHaveValue('hello you all');
    await page.keyboard.press('Enter');
    await page.keyboard.press('ArrowUp');
    await expect(bar).toHaveValue('hello you all');
    expect(errors).toEqual([]);
  });

  test('Write: the find field and the dialogs leave the text alone', async ({ page }) => {
    const errors = collectErrors(page);
    await startNexus(page);
    await page.keyboard.press('Escape');
    const win = await openAppFromPalette(page, 'Nexus Write', 'nexus.write');
    const text = win.locator('.nx-write-page');
    await text.click();
    await pressMod(page, 'a');
    await page.keyboard.type('one two one here');

    await win.getByTitle('Find & Replace').click();
    await page.keyboard.type('one');
    await expect(win.getByPlaceholder('Find', { exact: true })).toHaveValue('one');
    await expect(win.locator('.nx-write-find-bar')).toContainText('1 of 2');
    await page.keyboard.press('Enter');
    await expect(win.locator('.nx-write-find-bar')).toContainText('2 of 2');
    await expect(text).toHaveText('one two one here');

    const dialog = page.locator('.nx-modal');
    await text.click();
    await pressMod(page, 'End');
    for (let i = 0; i < 4; i++) await page.keyboard.press('Shift+ArrowLeft');
    await win.getByTitle('Link', { exact: true }).click();
    await page.keyboard.type('https://example.com/');
    await dialog.getByRole('button', { name: 'Insert', exact: true }).click();
    await expect(text.locator('a')).toHaveText('here');
    await page.keyboard.press('ArrowRight'); // the link is still selected: a table would replace it
    await win.getByTitle('Insert Table').click();
    await dialog.getByRole('button', { name: 'Insert', exact: true }).click();
    await expect(text.locator('table')).toBeVisible();
    // Undo brings the caret back to its place, although the dialog had the focus.
    await pressMod(page, 'z');
    await expect(text.locator('table')).toHaveCount(0);
    await page.keyboard.type('!');
    await expect(text).toHaveText('one two one here!');
    await win.getByTitle('Insert Table').click();
    await dialog.getByRole('button', { name: 'Insert', exact: true }).click();
    // Also text that is directly in the page gets the color of a match.
    const highlight = (/** @type {HTMLElement} */ el) => getComputedStyle(el, '::highlight(nx-write-find)').color;
    expect(await text.evaluate(highlight)).toBe(await text.locator('p').first().evaluate(highlight));
    await expect(text).toContainText('one two one here');
    expect(errors).toEqual([]);
  });

  test.describe('Write', () => {
    /** Opens Write with this page and the caret behind the first text of `at`. */
    async function openWrite(/** @type {Page} */ page, html = '<p><br></p>', at = 'p') {
      await startNexus(page);
      await page.keyboard.press('Escape');
      const win = await openAppFromPalette(page, 'Nexus Write', 'nexus.write');
      const text = win.locator('.nx-write-page');
      await text.click();
      const put = (/** @type {string} */ html, at = 'p') =>
        text.evaluate(
          (el, [html, at]) => {
            el.innerHTML = html;
            const place = /** @type {Element} */ (el.querySelector(at) ?? el);
            const node = document.createTreeWalker(place, NodeFilter.SHOW_TEXT).nextNode() ?? place;
            getSelection()?.collapse(node, node.textContent?.length);
          },
          [html, at],
        );
      await put(html, at);
      /** Selects from the first text of `from` to the end of the last text (or line break) of `to`. */
      const select = (/** @type {string} */ from, /** @type {string} */ to) =>
        text.evaluate(
          (el, places) => {
            const [start, end] = places.map((at) => /** @type {Node} */ (el.querySelector(at)));
            const first = /** @type {Node} */ (document.createTreeWalker(start, NodeFilter.SHOW_TEXT).nextNode());
            let last = end;
            while (last.lastChild) last = last.lastChild;
            if (last instanceof Text) getSelection()?.setBaseAndExtent(first, 0, last, last.length);
            else getSelection()?.setBaseAndExtent(first, 0, end, end.childNodes.length);
          },
          [from, to],
        );
      const getHtml = () => text.evaluate((el) => el.innerHTML.replace(/\n/g, ''));
      const button = (/** @type {string} */ name) => win.locator('.nx-write-toolbar').getByTitle(name, { exact: true });
      const blocks = () => text.evaluate((el) => [...el.children].map((child) => child.localName).join(' '));
      return {
        win,
        text,
        put,
        select,
        getHtml,
        button,
        blocks,
        type: (/** @type {string} */ s) => page.keyboard.type(s),
      };
    }

    test('a code block is a block, and the typed text goes into it', async ({ page }) => {
      const { text, put, button, blocks, type } = await openWrite(page);
      await type('abc');
      await button('Code Block').click();
      await type('let a;');
      await page.keyboard.press('Enter');
      await type('a = 1;');
      expect(await blocks()).toBe('p pre p');
      expect((await text.locator('pre').textContent())?.trim()).toBe('let a;\na = 1;');
      for (let i = 0; i < 4; i++) await button('Undo').click(); // text, Enter, text, block
      await expect(text).toHaveText('abc');

      await put('<p>one</p><p>two</p>');
      await page.keyboard.press('ControlOrMeta+a');
      await button('Code Block').click();
      expect((await text.locator('pre').textContent())?.trim()).toBe('one\ntwo');
    });

    test('blocks go between the two halves of a paragraph or a list', async ({ page }) => {
      const { text, put, button, blocks, type } = await openWrite(page, '<p>one</p><p>two</p>');
      await button('Horizontal Rule').click();
      await type('X');
      await page.keyboard.press('Enter');
      await type('Y');
      expect(await blocks()).toBe('p hr p p');
      await expect(text.locator('p')).toHaveText(['one', 'X', 'Ytwo']);
      await put('<ol><li>one</li><li>two</li></ol>', 'li');
      await button('Horizontal Rule').click();
      expect(await blocks()).toBe('ol hr p ol');
      await expect(text.locator('ol').last()).toHaveAttribute('start', '2');
    });

    test('a list keeps the caret and leaves no broken paragraphs', async ({ page }) => {
      const { text, put, button, type } = await openWrite(page);
      const html = () => text.evaluate((el) => el.innerHTML.replace(/<br>/g, ''));
      await type('abc');
      await button('Bullet List').click();
      await type('X');
      await page.keyboard.press('Enter');
      await type('two');
      expect(await html()).toBe('<ul><li>abcX</li><li>two</li></ul>');
      await put('<p>abc</p>');
      await page.keyboard.press('Enter');
      await button('Bullet List').click();
      await type('one');
      expect(await html()).toBe('<p>abc</p><ul><li>one</li></ul>');
      await put('<ul><li>one</li><li>two</li></ul>', 'li');
      await page.keyboard.press('ControlOrMeta+a');
      await button('Bullet List').click();
      expect(await html()).toBe('<p>one</p><p>two</p>');
      await put('<ul><li>one</li></ul>', 'li');
      await button('Bullet List').click();
      await button('Heading').selectOption('h1');
      await expect(text.locator('h1')).toHaveText('one');
      expect(await text.locator('h1 *').count()).toBe(0); // Safari: a <span> with the size of normal text
    });

    test('a list button works before the first click into the page', async ({ page }) => {
      await startNexus(page);
      await page.keyboard.press('Escape');
      const win = await openAppFromPalette(page, 'Nexus Write', 'nexus.write');
      await win.getByTitle('Bullet List', { exact: true }).click();
      await expect(win.locator('.nx-write-page ul')).toHaveCount(1);
    });

    test('a link without selected text shows its address', async ({ page }) => {
      const { text, put, button, type } = await openWrite(page, '<p>see </p>');
      const link = async (/** @type {string} */ address) => {
        await button('Link').click();
        const dialog = page.locator('.nx-modal');
        await dialog.locator('input').fill(address);
        await dialog.getByRole('button', { name: 'Insert', exact: true }).click();
        await expect(dialog).toHaveCount(0);
      };
      await link('example.com');
      await type('Z');
      await expect(text.locator('a')).toHaveText('example.com');
      await expect(text.locator('a')).toHaveAttribute('href', 'https://example.com');
      await expect(text).toHaveText(/example\.comZ$/);
      await put('<p>see </p>');
      await link('localhost:3000');
      await expect(text.locator('a')).toHaveAttribute('href', 'https://localhost:3000');
      for (const address of ['mailto:4711@example.com', 'geo:50.1,8.2', 'tel:110']) {
        await put('<p>see </p>');
        await link(address);
        await expect(text.locator('a')).toHaveAttribute('href', address);
      }
      await put('<p>see <a href="https://a.example/">here</a></p>', 'a');
      await link('me@example.com');
      await expect(text.locator('a')).toHaveText('here');
      await expect(text.locator('a')).toHaveAttribute('href', 'mailto:me@example.com');
    });

    test('the text stands out from the page', async ({ page }) => {
      const { text } = await openWrite(page);
      const difference = await text.evaluate((el) => {
        const { color, backgroundColor } = getComputedStyle(el);
        const [front, back] = [color, backgroundColor].map((c) => Number(c.match(/\d+/)?.[0])); // red of the grays
        return Math.abs(front - back);
      });
      expect(difference).toBeGreaterThan(120);
    });

    test('a wide or enlarged page can be scrolled to its left edge', async ({ page }) => {
      const { win, text, button } = await openWrite(page);
      const hidden = () =>
        win.locator('.nx-write-viewport').evaluate((el) => {
          el.scrollLeft = -10_000;
          const sheet = /** @type {Element} */ (el.querySelector('.nx-write-page'));
          return Math.max(0, el.getBoundingClientRect().left - sheet.getBoundingClientRect().left);
        });
      await button('Orientation').selectOption('landscape');
      expect(await hidden()).toBe(0);
      await button('Orientation').selectOption('portrait');
      const width = (await text.boundingBox())?.width ?? 0;
      await button('Zoom').selectOption('1.5');
      await expect.poll(async () => (await text.boundingBox())?.width).toBeGreaterThan(width * 1.4);
      expect(await hidden()).toBe(0);
    });

    test('the toolbar shows the format at the caret', async ({ page }) => {
      const { text, put, button } = await openWrite(page, '<h2>Head</h2><p>a <b>bold</b></p>', 'h2');
      await expect(button('Heading')).toHaveValue('h2');
      await button('Heading').selectOption('p');
      await expect(text.locator('h2')).toHaveCount(0);
      await expect(button('Bold')).toHaveAttribute('aria-pressed', 'false');
      await put('<p>a <b>bold</b></p>', 'b');
      await expect(button('Bold')).toHaveAttribute('aria-pressed', 'true');
      await put('<blockquote>abc</blockquote>', 'blockquote');
      await expect(button('Heading')).toHaveValue('');
      await button('Heading').selectOption('p');
      await expect(text.locator('blockquote')).toHaveCount(0);
    });

    test('Enter after a heading and after a list starts a paragraph', async ({ page }) => {
      const { put, blocks, type } = await openWrite(page, '<h1>Head</h1>', 'h1');
      await page.keyboard.press('Enter');
      await type('text');
      expect(await blocks()).toBe('h1 p');
      await put('<ul><li>one</li></ul>', 'li');
      await page.keyboard.press('Enter');
      await page.keyboard.press('Enter');
      await type('text');
      expect(await blocks()).toBe('ul p');
    });

    test('a checklist: Enter adds a box, an empty item ends the list', async ({ page }) => {
      const { text, put, button, blocks, type } = await openWrite(page);
      await button('Checklist').click();
      await type('milk');
      await page.keyboard.press('Enter');
      await type('bread');
      await page.keyboard.press('Enter');
      await page.keyboard.press('Enter');
      await type('end');
      await expect(text.locator('li:has(> input[type=checkbox])')).toHaveText(['milk', 'bread']);
      expect(await blocks()).toBe('ul p p');
      await expect(text.locator('p').first()).toHaveText('end');

      await put('<ul class="checklist"><li><input type="checkbox"> Buy <b>two</b> milk</li></ul>', 'b');
      const gap = await text.locator('b').evaluate((el) => {
        const range = document.createRange();
        range.selectNode(/** @type {Node} */ (el.nextSibling));
        return range.getBoundingClientRect().left - el.getBoundingClientRect().right;
      });
      expect(gap).toBeLessThan(1); // the words of an item are one line, not columns

      const picture = '<img alt="" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">';
      await put(`<ul class="checklist"><li><input type="checkbox">${picture}</li></ul>`, 'li');
      await page.keyboard.press('Enter');
      await expect(text.locator('img')).toHaveCount(1); // an item with a picture is not empty
    });

    test('a block made from several cells goes below the table', async ({ page }) => {
      const { text, blocks, button } = await openWrite(
        page,
        '<table><tbody><tr><td>a</td><td>b</td></tr></tbody></table>',
        'td',
      );
      await text.evaluate((el) => {
        const [first, second] = el.querySelectorAll('td');
        getSelection()?.setBaseAndExtent(
          /** @type {Node} */ (first.firstChild),
          0,
          /** @type {Node} */ (second.firstChild),
          1,
        );
      });
      await button('Code Block').click();
      expect(await blocks()).toBe('table pre p');
    });

    test('one Undo takes the first table of contents back', async ({ page }) => {
      const { text, put, button } = await openWrite(page);
      await put('<h1>One</h1><p>abc</p>', 'p');
      await button('Table of Contents').click();
      await expect(text.locator('.nx-write-toc')).toHaveCount(1);
      await pressMod(page, 'z');
      await expect(text.locator('.nx-write-toc')).toHaveCount(0);
      await expect(text.locator('h1[id]')).toHaveCount(0);
    });

    test('a table of contents on a very large page can be undone', async ({ page }) => {
      const { text, button } = await openWrite(page);
      await text.evaluate((el) => {
        el.innerHTML = '<h1>Head</h1><p><img></p>';
        // Two states are more than the history holds.
        el.querySelector('img')?.setAttribute('data-picture', 'x'.repeat(26e6));
        getSelection()?.collapse(el.querySelector('h1')?.firstChild ?? el, 4);
      });
      await button('Table of Contents').click();
      await expect(text.locator('.nx-write-toc')).toHaveCount(1);
      await button('Undo').click();
      await expect(text.locator('.nx-write-toc')).toHaveCount(0);
    });

    test('Tab goes through the cells of a table', async ({ page }) => {
      const { text, type } = await openWrite(page, '<table><tbody><tr><td>a</td><td>b</td></tr></tbody></table>', 'td');
      await page.keyboard.press('Tab');
      await type('X');
      await page.keyboard.press('Shift+Tab');
      await type('Y');
      await expect(text.locator('td')).toHaveText(['Y', 'X']);
    });

    test('a rule in a nested list leaves no item without text', async ({ page }) => {
      const nested = '<ul><li>one<ul><li>a</li><li>b</li></ul></li><li>two</li></ul>';
      const { put, getHtml, button } = await openWrite(page, nested, 'ul ul li');
      await button('Horizontal Rule').click();
      const first = '<ul><li>one<ul><li>a</li></ul></li></ul><hr><p><br></p>';
      expect(await getHtml()).toBe(`${first}<ul><li>b</li></ul><ul><li>two</li></ul>`);
      await put('<ol><li>one<ul><li><p>in</p><ul><li>a</li><li>b</li></ul></li></ul></li></ol>', 'ul ul li');
      await button('Horizontal Rule').click();
      expect(await getHtml()).toMatch(/<hr><p><br><\/p><ul><li>b<\/li><\/ul>$/);
    });

    test('a quote keeps its paragraphs and can be ended', async ({ page }) => {
      const three = '<p>one</p><p>two</p><p>three</p>';
      const { text, put, select, getHtml, button, type } = await openWrite(page, three);
      await select('p', 'p:nth-child(2)');
      await button('Quote').click();
      expect(await getHtml()).toBe('<blockquote><p>one</p><p>two</p></blockquote><p>three</p>');
      expect(await page.evaluate(() => getSelection()?.toString().replace(/\n+/g, ' '))).toBe('one two');
      await button('Undo').click();
      expect(await getHtml()).toBe(three);
      await text.locator('p').first().click({ clickCount: 3 });
      await button('Quote').click();
      expect(await getHtml()).toBe('<blockquote><p>one</p></blockquote><p>two</p><p>three</p>');
      await page.keyboard.press('ControlOrMeta+a');
      await button('Quote').click();
      expect(await getHtml()).toBe(`<blockquote>${three}</blockquote>`);
      await button('Quote').click();
      expect(await getHtml()).toBe(three);

      // As a Markdown file gives it.
      const quote = '<blockquote>\n<p>one</p>\n<p>two</p>\n<p>three</p>\n</blockquote>';
      await put(quote, 'p:nth-child(2)');
      await button('Quote').click();
      expect(await getHtml()).toBe(
        '<blockquote><p>one</p></blockquote><p>two</p><blockquote><p>three</p></blockquote>',
      );
      await type('X');
      await expect(text.locator('p').nth(1)).toHaveText('twoX');
      await put(quote, 'p:nth-child(3)');
      await button('Heading').selectOption('p');
      expect(await getHtml()).toBe('<blockquote><p>one</p><p>two</p></blockquote><p>three</p>');
      await put(quote, 'p:nth-child(3)');
      await page.keyboard.press('Enter');
      await page.keyboard.press('Enter');
      await type('end');
      expect(await getHtml()).toBe(`<blockquote>${three}</blockquote><p>end</p>`);

      await put('');
      await button('Quote').click();
      await type('new');
      expect(await getHtml()).toBe('<blockquote><p>new</p></blockquote>');
      await put('<table><tbody><tr><td>a</td><td>b</td></tr></tbody></table>', 'td');
      await button('Quote').click();
      expect(await getHtml()).toContain('<td><blockquote><p>a</p></blockquote></td><td>b</td>');
    });

    test('a heading on several paragraphs makes one of each', async ({ page }) => {
      const rest = '<p>three</p>';
      const { text, put, select, getHtml, button } = await openWrite(page);
      const selected = () => page.evaluate(() => getSelection()?.toString().replace(/\n+/g, ' '));
      await put(`<p>one</p><p>two <b>b</b></p>${rest}`);
      await select('p', 'p:nth-child(2)');
      await button('Heading').selectOption('h1');
      expect(await getHtml()).toBe(`<h1>one</h1><h1>two <b>b</b></h1>${rest}`);
      expect(await selected()).toBe('one two b');
      await button('Heading').selectOption('h2');
      expect(await getHtml()).toBe(`<h2>one</h2><h2>two <b>b</b></h2>${rest}`);
      await button('Undo').click();
      await button('Undo').click();
      expect(await getHtml()).toBe(`<p>one</p><p>two <b>b</b></p>${rest}`);
      await text.press('ControlOrMeta+y');
      expect(await getHtml()).toBe(`<h1>one</h1><h1>two <b>b</b></h1>${rest}`);

      await put('<h1>one</h1><p><br></p><ul><li>a</li></ul><h2>two</h2>');
      await text.press('ControlOrMeta+a');
      await button('Heading').selectOption('p');
      expect(await getHtml()).toBe('<p>one</p><p><br></p><ul><li>a</li></ul><p>two</p>');

      // A code block becomes several pieces of text.
      await put('<pre><code>a\nb\n</code></pre><p>two</p>', 'p');
      await select('pre', 'p');
      await button('Heading').selectOption('h1');
      await button('Heading').selectOption('h2');
      expect(await getHtml()).toMatch(/^<h2>.*<\/h2><h2>two<\/h2>$/);
    });

    test('Clear Formatting also ends headings, lists and the colors of a paragraph', async ({ page }) => {
      const { text, put, select, getHtml, button, type } = await openWrite(page);
      const clear = () => button('Clear Formatting').click();
      const before = '<h1>one</h1><h2 style="color: red">two <b>b</b></h2><p style="color: red">three</p><h3>four</h3>';
      await put(before, 'h1');
      await select('h1', 'p');
      await clear();
      expect(await getHtml()).toBe('<p>one</p><p>two b</p><p>three</p><h3>four</h3>');
      await button('Undo').click();
      expect(await getHtml()).toBe(before);

      const list = '<ol><li>one</li><li>two<ul><li>in</li><li>last</li></ul></li><li>three</li></ol>';
      await put(list, 'li:nth-child(2)');
      await clear();
      await type('X');
      const rest = '<ul><li>in</li><li>last</li></ul><ol start="2"><li>three</li></ol>';
      expect(await getHtml()).toBe(`<ol><li>one</li></ol><p>twoX</p>${rest}`);
      await put(list, 'ul li');
      await clear();
      const end = '<p>in</p><ul><li>last</li></ul><ol start="3"><li>three</li></ol>';
      expect(await getHtml()).toBe(`<ol><li>one</li><li>two</li></ol>${end}`);
      await put(list, 'li');
      await select('li', 'ol > li:last-child');
      await clear();
      expect(await getHtml()).toBe('<p>one</p><p>two</p><p>in</p><p>last</p><p>three</p>');

      const box = '<input type="checkbox">';
      await put(`<ul class="checklist"><li>${box}milk</li><li>${box}<br></li></ul>`, 'li');
      await select('li', 'li:last-child');
      await clear();
      expect(await getHtml()).toBe('<p>milk</p><p><br></p>');
      await put(`<ul class="checklist"><li>${box}</li></ul>`, 'li');
      await clear();
      expect(await getHtml()).toBe('<p><br></p>');
      // An item without a list, from a file: nothing may leave the page.
      await put('<p>a</p><li>one</li><p>keep me</p>', 'li');
      await clear();
      expect(await getHtml()).toBe('<p>a</p><li>one</li><p>keep me</p>');
      // Select all can start before the checkbox.
      await put(`<ul class="checklist"><li>${box}milk</li><li>${box}tea</li></ul>`, 'li');
      await text.evaluate((el) => getSelection()?.setBaseAndExtent(el, 0, el, 1));
      await clear();
      expect(await getHtml()).toBe('<p>milk</p><p>tea</p>');
      expect(await page.evaluate(() => getSelection()?.toString().replace(/\n+/g, ' '))).toBe('milk tea');
      await put('<ul><li>one<ul><li>in</li></ul>tail</li></ul>', 'li');
      await clear();
      expect(await getHtml()).toBe('<p>one</p><ul><li>in</li></ul><p>tail</p>');
      const cell = '<table><tbody><tr><td>a</td><td><ul><li>b</li></ul></td></tr></tbody></table>';
      await put(`<ul><li>one${cell}</li></ul>`, 'td li');
      await clear();
      expect(await getHtml()).toBe(`<ul><li>one${cell.replace('<ul><li>b</li></ul>', '<p>b</p>')}</li></ul>`);
    });

    test('Enter in the fields of a dialog inserts the link, the image and the table', async ({ page }) => {
      const { text, button, type } = await openWrite(page, '<p>see </p>');
      const dialog = page.locator('.nx-modal');
      await button('Link').click();
      await type('example.com');
      await page.keyboard.press('Enter');
      await expect(dialog).toHaveCount(0);
      await expect(text.locator('a')).toHaveAttribute('href', 'https://example.com');
      await button('Insert Image').click();
      await type('data:image/gif;base64,R0lGODlhAQABAAAAACw=');
      await page.keyboard.press('Enter');
      await expect(text.locator('img')).toHaveCount(1);
      await button('Insert Table').click();
      await dialog.locator('input').last().fill('2');
      await page.keyboard.press('Enter');
      await expect(text.locator('th')).toHaveCount(2);
      await button('Insert Table').click();
      await dialog.getByRole('button', { name: 'Cancel' }).press('Enter');
      await expect(dialog).toHaveCount(0);
      await expect(text.locator('table')).toHaveCount(1);
    });

    test('a new document has the caret in the page', async ({ page }) => {
      const { win, text, type } = await openWrite(page);
      await win.getByRole('button', { name: 'File' }).click();
      await page.getByRole('menuitem', { name: 'New Document' }).click();
      await expect(text).toBeFocused();
      await type('abc');
      await expect(text.locator('p')).toHaveText('abc');
      await win.getByRole('button', { name: 'Templates' }).click();
      await page.locator('.nx-modal input').nth(1).check();
      await page.getByRole('button', { name: 'Use Template' }).click();
      await page.getByRole('button', { name: 'OK', exact: true }).click(); // the unsaved text
      await expect(text).toBeFocused();
      await type('X');
      await expect(text).toHaveText(/^X/);
    });

    test('an exported HTML page has the borders of a table and the page setup', async ({ page }) => {
      const table = '<table><tbody><tr><td>a</td></tr></tbody></table>';
      const { win, button } = await openWrite(page, table, 'td');
      await button('Orientation').selectOption('landscape');
      await button('Margins').selectOption('narrow');
      await win.getByRole('button', { name: 'File' }).click();
      await page.getByRole('menuitem', { name: 'Export', exact: true }).click();
      const download = page.waitForEvent('download');
      await page.getByRole('menuitem', { name: 'Export as HTML' }).click();
      const file = readFileSync(await (await download).path(), 'utf8');
      expect(file).toContain('size: A4 landscape; margin: 12.7mm');
      const sheet = await page.context().newPage();
      await sheet.setContent(file);
      await expect(sheet.locator('td')).toHaveCSS('border-top-width', '1px');
      await expect(sheet.locator('table')).toHaveCSS('border-collapse', 'collapse');
    });

    test('a new table keeps to its limits', async ({ page }) => {
      const { text, button } = await openWrite(page);
      await button('Insert Table').click();
      const dialog = page.locator('.nx-modal');
      await dialog.locator('input').first().fill('-2');
      await dialog.locator('input').last().fill('60');
      await dialog.getByRole('button', { name: 'Insert', exact: true }).click();
      await expect(text.locator('th')).toHaveCount(10);
      await expect(text.locator('tr')).toHaveCount(1);
    });

    test('the find button removes the marks and gives the caret back', async ({ page }) => {
      const { text, button, type } = await openWrite(page, '<p>one</p>');
      const marks = () => page.evaluate(() => /** @type {any} */ (CSS).highlights.get('nx-write-find')?.size ?? 0);
      await button('Find & Replace').click();
      await type('one');
      await expect.poll(marks).toBe(1);
      await button('Find & Replace').click();
      expect(await marks()).toBe(0);
      await expect(text).toBeFocused();
    });

    test('text from a white web page stays readable', async ({ page }) => {
      const { text } = await openWrite(page, '<p>abc</p>');
      await page.evaluate(() => {
        const site = document.createElement('div');
        site.style.cssText =
          'position:fixed;inset:0;z-index:99999;background:#fff;color:#111;user-select:text;-webkit-user-select:text';
        site.innerHTML = '<p>Some <b>bold</b> <span style="color:red">red</span> text</p><p>more</p>';
        document.body.append(site);
        getSelection()?.selectAllChildren(site);
      });
      await page.keyboard.press('ControlOrMeta+c');
      await text.evaluate((el) => {
        document.body.lastElementChild?.remove();
        /** @type {HTMLElement} */ (el).focus();
        getSelection()?.selectAllChildren(el);
      });
      await page.keyboard.press('ControlOrMeta+v');
      await expect(text).toContainText('more');
      const colors = await text.evaluate((el) =>
        ['b', 'span[style*=red]'].map((s) => getComputedStyle(el.querySelector(s) ?? document.body).color),
      );
      expect(colors).toEqual([await text.evaluate((el) => getComputedStyle(el).color), 'rgb(255, 0, 0)']);
    });
  });

  for (const [name, id] of [
    ['Nexus Whiteboard', 'whiteboard'],
    ['Nexus Mind Map', 'mindmap'],
  ])
    test(`${name}: the canvas fills the window after it gets larger`, async ({ page }) => {
      await startNexus(page);
      await page.keyboard.press('Escape');
      const win = await openAppFromPalette(page, name, `nexus.${id}`);
      const missing = () =>
        win.locator(`.nx-${id}-canvas`).evaluate((el) => {
          const area = /** @type {HTMLElement} */ (el.parentElement);
          return [area.clientWidth - el.clientWidth, area.clientHeight - el.clientHeight];
        });
      const before = (await win.boundingBox())?.width ?? 0;
      await expect.poll(missing).toEqual([0, 0]);
      await win.getByRole('button', { name: 'Maximize' }).click();
      await expect.poll(async () => (await win.boundingBox())?.width).toBeGreaterThan(before);
      await expect.poll(missing).toEqual([0, 0]);
    });

  test('Paint: undo, redo and unsaved work after a reload', async ({ page }) => {
    test.setTimeout(60_000);
    await startNexus(page);
    await page.keyboard.press('Escape');
    const win = await openAppFromPalette(page, 'Nexus Paint', 'nexus.paint');
    const canvas = win.locator('.nx-paint-layer-canvas');
    // The colour in the middle of the painting: white, or the blue of the brush.
    const middle = () =>
      canvas.evaluate((/** @type {HTMLCanvasElement} */ el) => [
        ...el.getContext('2d').getImageData(el.width / 2, el.height / 2, 1, 1).data,
      ]);
    // Each channel to within a few steps: where two parts of a stroke meet, the browser may round it down by 1.
    const blue = [37, 99, 235, 255].map((v) => expect.closeTo(v, -1));
    await expect.poll(middle).toEqual([255, 255, 255, 255]);
    // The window grows while it opens; a position from that moment is a few pixels off.
    await win.evaluate((el) => Promise.allSettled(el.getAnimations().map((a) => a.finished)));
    const box = await canvas.boundingBox();
    await page.mouse.move(box.x + box.width / 2 - 40, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2, { steps: 8 });
    await page.mouse.up();
    await expect.poll(middle).toEqual(blue);
    await win.getByTitle(/^Undo/).click();
    await expect.poll(middle).toEqual([255, 255, 255, 255]);
    await win.getByTitle(/^Redo/).click();
    await expect.poll(middle).toEqual(blue);
    // Encoded, then saved with the session: the painting as it is now, not the one before Undo or Redo.
    const png = await canvas.evaluate((/** @type {HTMLCanvasElement} */ el) => el.toDataURL('image/png'));
    await waitForStored(page, 'kv', png);
    await page.reload();
    await expect(canvas).toBeVisible();
    await expect.poll(middle).toEqual(blue);
  });

  test('launches Paint, Pixel Art Studio, Present, and PDF Tools', async ({ page }) => {
    test.setTimeout(60_000);
    const errors = collectErrors(page);
    await startNexus(page);
    await page.keyboard.press('Escape');

    // 5. Nexus Paint
    const paintWin = await openAppFromPalette(page, 'Nexus Paint', 'nexus.paint');
    await expect(paintWin.locator('.nx-paint')).toBeVisible();
    await expect(paintWin.locator('.nx-paint-layer-canvas')).toBeVisible();

    // 6. Pixel Art Studio
    const pixelWin = await openAppFromPalette(page, 'Pixel Art Studio', 'nexus.pixelart');
    await expect(pixelWin.locator('.nx-pixelart')).toBeVisible();
    await expect(pixelWin.locator('.nx-pixelart-canvas')).toBeVisible();
    await expect(pixelWin.locator('.nx-pixelart-frames-tray')).toBeVisible();
    await pixelWin.getByRole('button', { name: 'Export', exact: true }).click();
    const exportDialog = page.getByRole('dialog').filter({ hasText: 'Export Sprite' });
    await exportDialog.getByRole('button', { name: 'PNG (Scaled)' }).click();
    await expect(exportDialog).toHaveCount(0);
    await page.keyboard.press('Escape'); // the Save dialog

    // 7. Nexus Present
    const presentWin = await openAppFromPalette(page, 'Nexus Present', 'nexus.present');
    await expect(presentWin.locator('.nx-present')).toBeVisible();
    const slide = presentWin.locator('.nx-present-slide-frame');
    await expect(slide).toBeVisible();
    // The whole slide in the shape of the slide show, also when there is less room than it needs.
    await expect
      .poll(() =>
        slide.evaluate((el) => [
          el.offsetWidth / el.offsetHeight,
          el.parentElement.scrollWidth - el.parentElement.clientWidth,
        ]),
      )
      .toEqual([expect.closeTo(16 / 9, 1), 0]);

    // 8. PDF Tools
    const pdfWin = await openAppFromPalette(page, 'PDF Tools', 'nexus.pdf');
    await expect(pdfWin.locator('.nx-pdf')).toBeVisible();
    await expect(pdfWin.locator('.nx-pdf-combiner-view')).toBeVisible();

    expect(errors).toEqual([]);
  });
});
