// @ts-check
// Bookmarks model: letter-avatar fallback, reading list state, and Netscape HTML import/export.

/**
 * @typedef {object} BookmarkItem
 * @property {string} id
 * @property {string} title
 * @property {string} url
 * @property {string} [collection]
 * @property {string[]} [tags]
 * @property {string} [notes]
 * @property {boolean} [isReadingList]
 * @property {boolean} [isRead]
 * @property {number} createdAt
 * @property {number} updatedAt
 */

/**
 * Derives a letter avatar and consistent color for a URL/title without network fetch.
 * @param {string} url
 * @param {string} [title]
 * @returns {{ char: string, color: string }}
 */
export function getLetterAvatar(url, title = '') {
  let domain;
  try {
    domain = new URL(url).hostname.replace(/^www\./, '');
  } catch {
    domain = url.replace(/^(?:https?:\/\/)?(?:www\.)?/, '').split('/')[0] || title;
  }

  const char = (domain[0] || title[0] || 'B').toUpperCase();

  // Consistent hue from domain string
  let hash = 0;
  for (let i = 0; i < domain.length; i++) {
    hash = domain.charCodeAt(i) + ((hash << 5) - hash);
  }
  const hue = Math.abs(hash % 360);
  const color = `hsl(${hue}, 65%, 45%)`;

  return { char, color };
}

/**
 * The address to open: without a scheme a link would stay inside Nexus, and "javascript:" must not run.
 * @param {string} url
 */
export function linkFor(url) {
  return /^(https?|ftp|file|mailto):/i.test(url) ? url : `https://${url}`;
}

/** @param {string} s */
const escapeHtml = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * Exports bookmarks as standard Netscape Bookmark HTML, with one folder per collection.
 * @param {BookmarkItem[]} bookmarks
 * @returns {string}
 */
export function exportNetscapeBookmarksHtml(bookmarks) {
  const header = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>Bookmarks</TITLE>
<H1>Bookmarks</H1>
<DL><p>
`;
  /** @type {Map<string, string[]>} */
  const folders = new Map();
  for (const b of bookmarks) {
    const name = b.collection || 'Default';
    if (!folders.has(name)) folders.set(name, []);
    folders
      .get(name)
      ?.push(
        `        <DT><A HREF="${escapeHtml(b.url)}" ADD_DATE="${Math.floor(b.createdAt / 1000)}" TAGS="${escapeHtml((b.tags || []).join(','))}">${escapeHtml(b.title || b.url)}</A>\n`,
      );
  }
  const body = [...folders].map(
    ([name, items]) => `    <DT><H3>${escapeHtml(name)}</H3>\n    <DL><p>\n${items.join('')}    </DL><p>\n`,
  );

  return header + body.join('') + '</DL><p>\n';
}

/**
 * Parses standard Netscape Bookmark HTML. The folder of a link becomes its collection.
 * @param {string} html
 * @returns {BookmarkItem[]}
 */
export function parseNetscapeBookmarksHtml(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return [...doc.querySelectorAll('a[href]')].map((a) => {
    const url = a.getAttribute('href')?.trim() ?? '';
    const folder = a.closest('dl')?.previousElementSibling;
    return {
      id: crypto.randomUUID(),
      title: a.textContent?.trim() || url,
      url,
      collection: (folder?.matches('h3') && folder.textContent?.trim()) || 'Imported',
      tags: (a.getAttribute('tags') ?? '')
        .split(',')
        .map((tag) => tag.trim())
        .filter(Boolean),
      isReadingList: false,
      isRead: false,
      createdAt: Number(a.getAttribute('add_date')) * 1000 || Date.now(),
      updatedAt: Date.now(),
    };
  });
}
