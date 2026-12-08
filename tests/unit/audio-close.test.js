// @vitest-environment jsdom
// Browsers allow only a few live AudioContexts per page. Synth and Screen Recorder must close
// the ones they create, or every open/record cycle leaks one.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bootAllApps, stubBrowserGaps } from '../helpers/all-apps.js';

let system;
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await system?.stop();
  system = undefined;
  document.body.innerHTML = '';
});

/** Accepts any property read or call, like the inert stub in all-apps.js. */
const inert = new Proxy(function () {}, {
  get: (_t, key) => (key === Symbol.toPrimitive ? () => 0 : key === 'then' ? undefined : inert),
  set: () => true,
  apply: () => inert,
  construct: () => inert,
});

/** AudioContext stand-in that records each instance and whether it was closed. */
function stubAudioContext() {
  /** @type {{ closed: boolean }[]} */
  const contexts = [];
  const AudioContextStub = function () {
    const record = { closed: false };
    contexts.push(record);
    return new Proxy(
      {},
      {
        get: (_t, key) => {
          if (key === 'close') return async () => void (record.closed = true);
          if (key === 'state') return record.closed ? 'closed' : 'running';
          if (key === 'then') return undefined;
          return inert;
        },
        set: () => true,
      },
    );
  };
  vi.stubGlobal('AudioContext', AudioContextStub);
  return contexts;
}

function stubScreenCapture() {
  const stream = () => ({ getTracks: () => [], getVideoTracks: () => [{ stop() {} }], getAudioTracks: () => [] });
  vi.stubGlobal('navigator', {
    ...navigator,
    mediaDevices: { getDisplayMedia: async () => stream(), getUserMedia: async () => stream() },
  });
  vi.stubGlobal(
    'MediaStream',
    class {
      constructor() {}
    },
  );
  vi.stubGlobal(
    'MediaRecorder',
    class {
      static isTypeSupported = () => true;
      start() {}
      stop() {}
      pause() {}
      resume() {}
    },
  );
}

describe('AudioContexts are closed', () => {
  it('Synth closes its AudioContext when its window closes', { timeout: 20000 }, async () => {
    stubBrowserGaps();
    const contexts = stubAudioContext();
    ({ system } = await bootAllApps());
    const id = await system.lifecycle.launch('nexus.synth');
    expect(contexts.length).toBeGreaterThan(0);
    await system.lifecycle.close(id, { force: true });
    expect(contexts.every((c) => c.closed)).toBe(true);
  });

  it('Screen Recorder closes the mic mixer when the recording stops', { timeout: 20000 }, async () => {
    stubBrowserGaps();
    const contexts = stubAudioContext();
    stubScreenCapture();
    ({ system } = await bootAllApps());
    const id = await system.lifecycle.launch('nexus.screenrecorder');
    const mic = /** @type {HTMLInputElement} */ (document.querySelector('.nx-screenrecorder-toolbar input'));
    mic.checked = true;
    mic.dispatchEvent(new Event('change'));
    const record = /** @type {HTMLButtonElement} */ (document.querySelector('.nx-screenrecorder-toolbar .is-primary'));
    record.click();
    await vi.waitFor(() => expect(contexts).toHaveLength(1));
    await vi.waitFor(() => expect(record.classList.contains('is-danger')).toBe(true));
    record.click(); // stop
    expect(contexts[0].closed).toBe(true);

    record.click(); // record again, then close the window while recording
    await vi.waitFor(() => expect(contexts).toHaveLength(2));
    await vi.waitFor(() => expect(record.classList.contains('is-danger')).toBe(true));
    await system.lifecycle.close(id, { force: true });
    expect(contexts[1].closed).toBe(true);
  });
});
