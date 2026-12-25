// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  parseAudioMetadata,
  parseFromFilename,
  parseLrcLyrics,
  parseVorbisComment,
} from '../../src/apps/music/metadata.js';

describe('Audio Metadata Parser', () => {
  it('parses artist and title from filename fallback', () => {
    expect(parseFromFilename('Daft Punk - One More Time.mp3')).toEqual({
      artist: 'Daft Punk',
      title: 'One More Time',
      album: 'Unknown Album',
    });
    expect(parseFromFilename('/Music/Electronic/Kraftwerk - Das Model.flac')).toEqual({
      artist: 'Kraftwerk',
      title: 'Das Model',
      album: 'Unknown Album',
    });
    expect(parseFromFilename('SingleNameTrack.ogg')).toEqual({
      artist: 'Unknown Artist',
      title: 'SingleNameTrack',
      album: 'Unknown Album',
    });
  });

  it('parses ID3v1 tags from trailing 128 bytes', async () => {
    const buffer = new ArrayBuffer(256);
    const bytes = new Uint8Array(buffer);

    // TAG marker at offset 128
    const offset = 128;
    bytes[offset] = 0x54; // T
    bytes[offset + 1] = 0x41; // A
    bytes[offset + 2] = 0x47; // G

    const writeAscii = (str, start, maxLen) => {
      for (let i = 0; i < Math.min(str.length, maxLen); i++) {
        bytes[start + i] = str.charCodeAt(i);
      }
    };

    writeAscii('Retro Wave Song', offset + 3, 30);
    writeAscii('Synthmaster', offset + 33, 30);
    writeAscii('Neon Dreams', offset + 63, 30);
    writeAscii('1984', offset + 93, 4);
    // Track number byte 126
    bytes[offset + 125] = 0;
    bytes[offset + 126] = 7;

    const meta = await parseAudioMetadata(buffer, 'fallback.mp3');
    expect(meta.title).toBe('Retro Wave Song');
    expect(meta.artist).toBe('Synthmaster');
    expect(meta.album).toBe('Neon Dreams');
    expect(meta.year).toBe('1984');
    expect(meta.track).toBe(7);
  });

  it('parses ID3v2.3 tags with frames', async () => {
    // Construct minimal ID3v2.3 tag
    // Header: 'ID3', v2.3 (3, 0), flags: 0, size (synchsafe)
    const header = [0x49, 0x44, 0x33, 0x03, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00]; // size = 128

    const createTextFrame = (id, text) => {
      const idBytes = [id.charCodeAt(0), id.charCodeAt(1), id.charCodeAt(2), id.charCodeAt(3)];
      const textBytes = Array.from(new TextEncoder().encode(text));
      const content = [0x03, ...textBytes]; // utf-8 encoding byte (3)
      const size = content.length;
      const sizeBytes = [(size >> 24) & 0xff, (size >> 16) & 0xff, (size >> 8) & 0xff, size & 0xff];
      return [...idBytes, ...sizeBytes, 0x00, 0x00, ...content];
    };

    const tit2 = createTextFrame('TIT2', 'Cyber City');
    const tpe1 = createTextFrame('TPE1', 'Nexus Band');
    const talb = createTextFrame('TALB', 'Arcade Nights');
    const tyer = createTextFrame('TYER', '2026');
    const trck = createTextFrame('TRCK', '3/10');

    const totalPayload = [...header, ...tit2, ...tpe1, ...talb, ...tyer, ...trck];
    const u8 = new Uint8Array(totalPayload);

    const meta = await parseAudioMetadata(u8.buffer, 'ignored.mp3');
    expect(meta.title).toBe('Cyber City');
    expect(meta.artist).toBe('Nexus Band');
    expect(meta.album).toBe('Arcade Nights');
    expect(meta.year).toBe('2026');
    expect(meta.track).toBe(3);
    expect(meta.trackTotal).toBe(10);
  });

  it('reads the song artist, not the album artist, and lyrics in UTF-16 and Latin-1', async () => {
    const tag = (/** @type {[string, number[]][]} */ frames) => {
      const data = frames.flatMap(([id, body]) => [
        ...new TextEncoder().encode(id),
        0,
        0,
        0,
        body.length,
        0,
        0,
        ...body,
      ]);
      return new Uint8Array([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, data.length >> 7, data.length & 0x7f, ...data]).buffer;
    };
    const latin = (/** @type {string} */ text) => [...text].map((c) => c.charCodeAt(0));
    const wide = (/** @type {string} */ text) => [0xff, 0xfe, ...latin(text).flatMap((c) => [c, 0])];
    const one = await parseAudioMetadata(
      tag([
        ['TPE2', [0, ...latin('Various')]],
        ['TPE1', [0, ...latin('Jürgen')]],
        ['USLT', [1, ...latin('deu'), ...wide(''), 0, 0, ...wide('Grüße')]],
      ]),
      'x.mp3',
    );
    expect([one.artist, one.lyrics]).toEqual(['Jürgen', 'Grüße']);
    const two = await parseAudioMetadata(
      tag([
        ['TPE2', [0, ...latin('Various')]],
        ['USLT', [0, ...latin('deu'), 0, ...latin('Öl')]],
      ]),
      'x.mp3',
    );
    expect([two.artist, two.lyrics]).toEqual(['Various', 'Öl']);
  });

  describe('older ID3v2 tags', () => {
    const latin = (/** @type {string} */ text) => [...text].map((c) => c.charCodeAt(0));
    const tag = (/** @type {number} */ version, /** @type {number} */ flags, /** @type {number[]} */ data) =>
      new Uint8Array([...latin('ID3'), version, 0, flags, 0, 0, data.length >> 7, data.length & 0x7f, ...data]).buffer;
    const v22 = (/** @type {string} */ id, /** @type {number[]} */ body) => [...latin(id), 0, 0, body.length, ...body];
    const v23 = (/** @type {string} */ id, /** @type {number[]} */ body) =>
      [...latin(id), 0, 0, 0, body.length, 0, 0, ...body]; // prettier-ignore
    const covers = () => {
      /** @type {Blob[]} */
      const blobs = [];
      vi.stubGlobal('URL', { createObjectURL: (/** @type {Blob} */ blob) => `blob:${blobs.push(blob)}` });
      return blobs;
    };
    afterEach(() => vi.unstubAllGlobals());

    it('reads ID3v2.2 with its cover', async () => {
      const [blobs, frames] = [
        covers(),
        [
          ...v22('TT2', [0, ...latin('Blau')]),
          ...v22('TP1', [0, ...latin('Ärzte')]),
          ...v22('TAL', [0, ...latin('Alt')]),
          ...v22('TYE', [0, ...latin('2003')]),
          ...v22('TRK', [0, ...latin('4/12')]),
          ...v22('COM', [0, ...latin('engx'), 0, ...latin('y')]), // unknown here
          ...v22('PIC', [0, ...latin('PNG'), 3, 0, 9, 8, 7]),
        ],
      ];
      const meta = await parseAudioMetadata(tag(2, 0, frames), 'x.mp3');
      expect(meta).toMatchObject({
        title: 'Blau',
        artist: 'Ärzte',
        album: 'Alt',
        year: '2003',
        track: 4,
        trackTotal: 12,
      });
      expect(blobs.map((blob) => [blob.type, blob.size])).toEqual([['image/png', 3]]);
    });

    it('reads the frames after an extended header and after a cover with 0xFF bytes', async () => {
      const blobs = covers();
      const extended = [0, 0, 0, 6, 0, 0, 0, 0, 0, 0];
      expect(await parseAudioMetadata(tag(3, 0x40, [...extended, ...v23('TIT2', [0, 65])]), 'x.mp3')).toMatchObject({
        title: 'A',
      });
      const cover = v23('APIC', [0, ...latin('image/jpeg'), 0, 3, 0, 0xff, 0xd8, 0xff, 0]);
      const stored = [...cover.slice(0, -1), 0, 0, ...v23('TIT2', [0, 66])]; // FF 00 is written as FF 00 00
      expect(await parseAudioMetadata(tag(3, 0x80, stored), 'x.mp3')).toMatchObject({ title: 'B' });
      expect([...new Uint8Array(await blobs[0].arrayBuffer())]).toEqual([0xff, 0xd8, 0xff, 0]);
    });
  });

  it('a hyphen inside a word does not divide the file name', () => {
    expect(parseFromFilename('Hip-Hop.mp3')).toMatchObject({ artist: 'Unknown Artist', title: 'Hip-Hop' });
  });

  it.each(['vorbis', 'opus'])('reads Ogg comments that are longer than one page (%s)', async (codec) => {
    const text = new TextEncoder();
    const u32 = (/** @type {number} */ n) => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, n >> 24];
    const comments = [`COMMENT=${'x'.repeat(70000)}`, 'TITLE=Nach dem Bild', 'ARTIST=Ärzte'].map((c) => text.encode(c));
    const packet = [
      ...(codec === 'opus' ? text.encode('OpusTags') : [3, ...text.encode('vorbis')]),
      ...u32(0),
      ...u32(comments.length),
      ...comments.flatMap((c) => [...u32(c.length), ...c]),
    ];
    const page = (/** @type {number[]} */ data, /** @type {number} */ position) => {
      const segments = Array(Math.floor(data.length / 255)).fill(255);
      if (data.length % 255) segments.push(data.length % 255);
      return [...text.encode('OggS'), 0, 0, ...u32(position), ...u32(position), ...Array(12).fill(0)].concat(
        segments.length,
        segments,
        data,
      );
    };
    const cut = 255 * 255;
    const bytes = [page([1, 2, 3], 0), page(packet.slice(0, cut), -1), page(packet.slice(cut), 0), page([9], 5)].flat();
    const meta = await parseAudioMetadata(new Uint8Array(bytes).buffer, 'x.ogg');
    expect([meta.title, meta.artist]).toEqual(['Nach dem Bild', 'Ärzte']);
  });

  it('parses Vorbis Comments', () => {
    // Vendor length 4, "TEST", user comment count 4
    const encoder = new TextEncoder();
    const vendorBytes = encoder.encode('TEST');
    const comments = ['TITLE=Midnight Drive', 'ARTIST=Kavinsky', 'ALBUM=OutRun', 'TRACKNUMBER=5/12'];

    const chunks = [];
    // Vendor len (little endian 32-bit)
    chunks.push(new Uint8Array([vendorBytes.length, 0, 0, 0]));
    chunks.push(vendorBytes);
    // User comment count (little endian 32-bit)
    chunks.push(new Uint8Array([comments.length, 0, 0, 0]));

    for (const c of comments) {
      const cBytes = encoder.encode(c);
      chunks.push(new Uint8Array([cBytes.length, 0, 0, 0]));
      chunks.push(cBytes);
    }

    const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
    const bytes = new Uint8Array(totalLen);
    let off = 0;
    for (const c of chunks) {
      bytes.set(c, off);
      off += c.length;
    }

    const meta = parseVorbisComment(bytes);
    expect(meta.title).toBe('Midnight Drive');
    expect(meta.artist).toBe('Kavinsky');
    expect(meta.album).toBe('OutRun');
    expect(meta.track).toBe(5);
    expect(meta.trackTotal).toBe(12);
  });

  it('parses synchronized .lrc lyrics', () => {
    const lrc = `
[ti:Midnight Drive]
[ar:Nexus Band]
[00:12.50]First line of the song
[00:18.20]Cruising down the highway
[01:05.80]Lights in the neon rain
[01:05.80][02:10.00]Chorus repeats here
    `;

    const parsed = parseLrcLyrics(lrc);
    expect(parsed.length).toBe(5);
    expect(parsed[0]).toEqual({ time: 12.5, text: 'First line of the song' });
    expect(parsed[1]).toEqual({ time: 18.2, text: 'Cruising down the highway' });
    expect(parsed[2]).toEqual({ time: 65.8, text: 'Lights in the neon rain' });
    expect(parsed[3]).toEqual({ time: 65.8, text: 'Chorus repeats here' });
    expect(parsed[4]).toEqual({ time: 130, text: 'Chorus repeats here' });
  });
});
