// Offline use and updates of the website: its own server serves `dist`, then a second version of it,
// or a broken one. Version 2 has another index.html revision, and one file less.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { pressMod, waitForDesktop } from '../helpers/nexus.js';

/** @typedef {import('@playwright/test').Page} Page */
/** @typedef {{ status?: number, body?: string | Buffer }} Reply */

const dist = resolve(import.meta.dirname, '../../dist');
const read = (/** @type {string} */ path) => readFileSync(resolve(dist, path));
const TYPES = {
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.html': 'text/html',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
};
const HTML = { body: '<!doctype html><title>An error page with status 200</title>' };

/** @type {import('node:http').Server} */
let server;
let url = '';
/** What the server says instead of the file. @type {Record<string, Reply>} */
let replies = {};
/** A file of version 1 that version 2 does not have. */
let oldFile = '';
let sw2 = '';

/** @param {Record<string, Reply>} [more] */
const release = (more = {}) => (replies = { '/sw.js': { body: sw2 }, [oldFile]: { status: 404 }, ...more });

test.skip(({ browserName, isMobile }) => browserName !== 'chromium' || isMobile, 'one browser is enough');
test.skip(!!process.env.NEXUS_BASE_URL?.startsWith('https:'), 'tests the local build');

test.beforeEach(async () => {
  test.setTimeout(120_000);
  replies = {};
  oldFile = `/assets/${readdirSync(`${dist}/assets`).find((name) => name.endsWith('.jpg'))}`;
  const sw1 = read('sw.js').toString();
  sw2 = sw1
    .replace(new RegExp(`\\{[^{}]*"${oldFile.slice(1)}"[^{}]*\\},?`), '')
    .replace(/("revision":")[^"]*("[^{}]*"index\.html")/, '$1version2$2');
  expect(sw2).not.toContain(oldFile);
  expect(sw2).toContain('version2');
  server = createServer((request, response) => {
    const path = new URL(request.url ?? '/', 'http://localhost').pathname.replace(/\/$/, '/index.html');
    const reply = { ...replies[path] };
    try {
      reply.body ??= read(path.slice(1));
    } catch {
      reply.status = 404;
    }
    const type = TYPES[/** @type {keyof TYPES} */ (extname(path))] ?? 'application/octet-stream';
    // No HTTP cache: only the Service Worker can hide that a file is gone.
    response.writeHead(reply.status ?? 200, { 'content-type': type, 'cache-control': 'no-store' });
    response.end(reply.body);
  });
  const port = 4679 - test.info().parallelIndex;
  await new Promise((done, fail) => server.once('error', fail).listen(port, 'localhost', () => done(undefined)));
  url = `http://localhost:${port}/`;
});

test.afterEach(async () => {
  if (!server) return; // a skipped test: beforeEach did not run
  server.closeAllConnections();
  await new Promise((done) => server.close(done));
});

/** The first visit, until everything is stored for offline use. @param {Page} page */
async function visit(page) {
  await page.goto(url);
  await waitForDesktop(page);
  await page.evaluate(async () => {
    const { active } = await navigator.serviceWorker.ready;
    while (active?.state !== 'activated') await new Promise((done) => setTimeout(done, 50));
  });
}

const checkNow = (/** @type {Page} */ page) =>
  page.evaluate(async () => void (await (await navigator.serviceWorker.ready).update()));
const status = (/** @type {Page} */ page, /** @type {string} */ path) =>
  page.evaluate(
    (file) =>
      fetch(file).then(
        (response) => response.status,
        () => 0,
      ),
    path,
  );
const offer = (/** @type {Page} */ page) => page.locator('.nx-toast', { hasText: 'Update available' });
const mark = (/** @type {Page} */ page) => page.evaluate(() => void Object.assign(window, { marked: true }));
const isMarked = (/** @type {Page} */ page) => page.evaluate(() => 'marked' in window);

/** @param {Page} page @param {string} name @param {string} id */
async function openApp(page, name, id) {
  await page.keyboard.press('Escape');
  await pressMod(page, 'k');
  await page.locator('.nx-palette-input').fill(name);
  await page
    .locator('.nx-palette-list')
    .getByRole('option', { name: new RegExp(`^${name}`) })
    .first()
    .click();
  return page.locator(`.nx-windows .nx-window[data-app="${id}"]`);
}

/** Settings → Updates → Check for updates. @param {Page} page */
async function checkInSettings(page) {
  const settings = await openApp(page, 'Settings', 'nexus.settings');
  await settings.locator('[data-testid="settings-nav"][data-page="updates"]').click();
  await settings.getByRole('button', { name: 'Check for updates' }).click();
  return settings.getByTestId('update-status');
}

test('every file of the build is stored for offline use, with its hash except for pictures', () => {
  const sw = read('sw.js').toString();
  const missing = readdirSync(`${dist}/assets`).filter((name) => {
    const hash = createHash('sha256')
      .update(read(`assets/${name}`))
      .digest('base64');
    // A CDN may compress pictures again: a hash there would refuse every update.
    return !sw.includes(`"assets/${name}"`) || sw.includes(`sha256-${hash}`) === /\.(png|jpg)$/.test(name);
  });
  // The Lite build leaves its workers there; Lite itself has them inside its file.
  expect(missing.filter((name) => !/worker/.test(name))).toEqual([]);
});

test('files that were never loaded work offline in the first visit and after a hard reload', async ({ page }) => {
  await visit(page);
  server.closeAllConnections();
  server.close();
  await expect.poll(() => status(page, oldFile)).toBe(200);

  await new Promise((done) => server.listen(Number(new URL(url).port), 'localhost', () => done(undefined)));
  const devtools = await page.context().newCDPSession(page);
  await Promise.all([page.waitForEvent('load'), devtools.send('Page.reload', { ignoreCache: true })]);
  await waitForDesktop(page);
  server.closeAllConnections();
  server.close();
  await expect.poll(() => status(page, oldFile)).toBe(200);
});

test('a hard reload while an update waits: files of the new version work offline', async ({ page, context }) => {
  replies = { '/sw.js': { body: sw2 } }; // here the version before has one file less
  await visit(page);
  await visit(await context.newPage()); // keeps the version before running
  replies = {};
  await checkNow(page);
  await expect(offer(page)).toBeVisible();
  const devtools = await page.context().newCDPSession(page);
  await Promise.all([page.waitForEvent('load'), devtools.send('Page.reload', { ignoreCache: true })]);
  await waitForDesktop(page);
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  server.closeAllConnections();
  server.close();
  expect(await status(page, oldFile)).toBe(200);
});

test('Reload starts the new version in this tab only; the other tab keeps its files', async ({ page, context }) => {
  await visit(page); // not reloaded: the first visit must be able to update, too
  const other = await context.newPage();
  await visit(other);
  await Promise.all([mark(page), mark(other)]);

  release();
  await checkNow(page);
  await expect(offer(other)).toBeVisible();
  await offer(page).getByRole('button', { name: 'Reload' }).click();
  await expect.poll(() => isMarked(page).catch(() => true)).toBe(false);
  await waitForDesktop(page);

  expect(await isMarked(other)).toBe(true);
  expect(await status(other, oldFile)).toBe(200);
  await offer(other).getByRole('button', { name: 'Reload' }).click();
  await expect.poll(() => isMarked(other).catch(() => true)).toBe(false);
});

test('an update with wrong content is not installed, and Settings says so', async ({ page }) => {
  await visit(page);
  release({ '/index.html': HTML });
  const text = await checkInSettings(page);
  await expect(text).toHaveText(/could not be loaded/);
  await page.reload();
  await waitForDesktop(page);

  replies = { '/sw.js': { status: 503 } };
  await expect(await checkInSettings(page)).toHaveText(/could not be loaded/);
  release();
  await expect(await checkInSettings(page)).toHaveText('A new version is ready.');
});

test('a release that could not be installed does not hide the next one', async ({ page }) => {
  await visit(page);
  release({ '/index.html': HTML });
  await checkNow(page);
  await expect
    .poll(() => page.evaluate(async () => !(await navigator.serviceWorker.getRegistration())?.installing))
    .toBe(true);
  await expect(offer(page)).toHaveCount(0);
  release();
  await checkNow(page);
  await expect(offer(page)).toHaveCount(1);
});

test('the browser asks before an update ends a recording', async ({ page }) => {
  await page.addInitScript(() => {
    const stream = async () => {
      const canvas = document.createElement('canvas');
      canvas.getContext('2d')?.fillRect(0, 0, 9, 9);
      return canvas.captureStream(5);
    };
    Object.assign(MediaDevices.prototype, { getDisplayMedia: stream, getUserMedia: stream });
  });
  await visit(page);
  /** @type {string[]} */
  const dialogs = [];
  page.on('dialog', (dialog) => {
    dialogs.push(dialog.type());
    void dialog.dismiss();
  });
  const recorder = await openApp(page, 'Screen Recorder', 'nexus.screenrecorder');
  await recorder.getByRole('button', { name: /Start/ }).click();
  await expect(recorder.locator('.nx-screenrecorder-badge')).toBeVisible();
  release();
  await checkNow(page);
  await offer(page).getByRole('button', { name: 'Reload' }).click();
  await expect.poll(() => dialogs).toEqual(['beforeunload']);
  // Cancelled: the recording runs, this version still has its files, and the offer is there again.
  await expect(recorder.locator('.nx-screenrecorder-badge')).toBeVisible();
  expect(await status(page, oldFile)).toBe(200);
  await expect(offer(page)).toBeVisible();

  await recorder.getByRole('button', { name: /Stop/ }).click();
  const camera = await openApp(page, 'Camera', 'nexus.camera');
  await camera.getByRole('button', { name: /Video/ }).first().click();
  await camera.locator('.nx-camera-shutter').click();
  await expect(camera.locator('.is-recording')).toBeVisible();
  await page.evaluate(() => void setTimeout(() => location.reload()));
  await expect.poll(() => dialogs).toEqual(['beforeunload', 'beforeunload']);
});

test.describe('without a Service Worker', () => {
  test.use({ serviceWorkers: 'block' });

  test('an app whose files are gone after a release offers a reload', async ({ page }) => {
    await page.goto(url);
    await waitForDesktop(page);
    await mark(page);
    for (const name of readdirSync(`${dist}/assets`)) replies[`/assets/${name}`] = { status: 404 };
    await openApp(page, 'Sudoku', 'nexus.sudoku');
    const message = page.locator('.nx-toast', { hasText: 'could not be loaded' });
    await expect(message).toHaveCount(1);
    replies = {};
    await message.getByRole('button', { name: 'Reload' }).click();
    await expect.poll(() => isMarked(page).catch(() => true)).toBe(false);
    await waitForDesktop(page);
  });
});
