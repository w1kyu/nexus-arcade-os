// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  exportNetscapeBookmarksHtml,
  getLetterAvatar,
  linkFor,
  parseNetscapeBookmarksHtml,
} from '../../src/apps/bookmarks/model.js';

describe('Bookmarks Model', () => {
  it('generates consistent letter avatar and hue from URL domain', () => {
    const av1 = getLetterAvatar('https://github.com/torvalds');
    expect(av1.char).toBe('G');
    expect(av1.color).toContain('hsl(');

    const av2 = getLetterAvatar('https://github.com/different');
    // Same domain should produce same hue
    expect(av2.color).toBe(av1.color);

    const avFallback = getLetterAvatar('', 'My Notes');
    expect(avFallback.char).toBe('M');
  });

  it('exports and parses Netscape Bookmarks HTML format', () => {
    /** @type {import('../../src/apps/bookmarks/model.js').BookmarkItem[]} */
    const bookmarks = [
      {
        id: '1',
        title: 'Nexus OS',
        url: 'https://nexus.local',
        collection: 'Dev',
        tags: ['os', 'web'],
        createdAt: 1700000000000,
        updatedAt: 1700000000000,
      },
    ];

    const html = exportNetscapeBookmarksHtml(bookmarks);
    expect(html).toContain('<!DOCTYPE NETSCAPE-Bookmark-file-1>');
    expect(html).toContain('<A HREF="https://nexus.local"');
    expect(html).toContain('Nexus OS</A>');

    const parsed = parseNetscapeBookmarksHtml(html);
    expect(parsed.length).toBe(1);
    expect(parsed[0].url).toBe('https://nexus.local');
    expect(parsed[0].title).toBe('Nexus OS');
  });

  it('gives back addresses with "&", quotes, tags, dates and folders', () => {
    const items = [
      { title: 'Tom & "Jerry" <3', url: 'https://x.org/?a=1&b="2"', collection: 'A & B', tags: ['os', 'web'] },
      { title: 'Two', url: 'https://two.org/', collection: 'Dev', tags: [] },
    ].map((b) => ({ ...b, createdAt: 1700000000000 }));
    const parsed = parseNetscapeBookmarksHtml(exportNetscapeBookmarksHtml(/** @type {any} */ (items)));
    expect(parsed).toMatchObject(items);
  });

  it('reads the export of a browser', () => {
    const html = `<!DOCTYPE NETSCAPE-Bookmark-file-1><H1>Bookmarks</H1>
<DL><p>
    <DT><H3 ADD_DATE="1" PERSONAL_TOOLBAR_FOLDER="true">Bar</H3>
    <DL><p>
        <DT><A ADD_DATE="1700000000" HREF="https://a.org/?x=1&amp;y=2" ICON="data:,"><b>A</b> &amp; Co</A>
        <DT><H3>Inner</H3>
        <DL><p>
            <DT><A HREF="https://b.org/">B</A>
        </DL><p>
    </DL><p>
    <DT><A HREF="https://c.org/">C</A>
</DL><p>`;
    expect(parseNetscapeBookmarksHtml(html).map((b) => [b.title, b.url, b.collection])).toEqual([
      ['A & Co', 'https://a.org/?x=1&y=2', 'Bar'],
      ['B', 'https://b.org/', 'Inner'],
      ['C', 'https://c.org/', 'Imported'],
    ]);
  });

  it('opens an address without a scheme on the web', () => {
    expect(['example.org', 'localhost:3000', 'http://a.org', 'javascript:alert(1)'].map(linkFor)).toEqual([
      'https://example.org',
      'https://localhost:3000',
      'http://a.org',
      'https://javascript:alert(1)',
    ]);
  });
});
