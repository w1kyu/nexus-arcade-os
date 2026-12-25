// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { midiToFreq, SynthEngine } from '../../src/apps/synth/engine.js';
import { SYNTH_PRESETS } from '../../src/apps/synth/presets.js';
import { Arpeggiator } from '../../src/apps/synth/arpeggiator.js';

describe('Synthesizer Engine, Presets & Arpeggiator', () => {
  it('converts MIDI note numbers to standard tuning frequencies (A4 = 440Hz)', () => {
    expect(midiToFreq(69)).toBeCloseTo(440, 2); // A4
    expect(midiToFreq(60)).toBeCloseTo(261.63, 1); // Middle C (C4)
    expect(midiToFreq(81)).toBeCloseTo(880, 2); // A5
    expect(midiToFreq(57)).toBeCloseTo(220, 2); // A3
  });

  it('validates structure of built-in sound presets', () => {
    const presetKeys = Object.keys(SYNTH_PRESETS);
    expect(presetKeys.length).toBeGreaterThanOrEqual(4);

    for (const key of presetKeys) {
      const p = SYNTH_PRESETS[key];
      expect(p.name).toBeDefined();
      expect(p.osc1).toBeDefined();
      expect(p.osc2).toBeDefined();
      expect(p.filter).toBeDefined();
      expect(p.filter.cutoff).toBeGreaterThan(0);
      expect(p.ampEnv).toBeDefined();
      expect(p.ampEnv.attack).toBeGreaterThan(0);
      expect(p.ampEnv.release).toBeGreaterThan(0);
      expect(p.filterEnv).toBeDefined();
      expect(p.lfo).toBeDefined();
    }
  });

  it('generates correct note pools and cycles notes in Arpeggiator', () => {
    const mockEngine = {
      played: [],
      noteOn(note) {
        this.played.push({ action: 'on', note });
      },
      noteOff(note) {
        this.played.push({ action: 'off', note });
      },
    };

    const arp = new Arpeggiator(/** @type {any} */ (mockEngine));
    arp.octaves = 2;
    arp.mode = 'up';

    // Add C4 (60) and E4 (64)
    arp.addNote(60);
    arp.addNote(64);

    expect(arp.heldNotes).toEqual([60, 64]);

    arp.enabled = true;
    arp.currentIndex = 0;

    // Step 1: should play C4 (60)
    arp._step();
    expect(arp.lastPlayedNote).toBe(60);

    // Step 2: should turn off 60, play E4 (64)
    arp._step();
    expect(arp.lastPlayedNote).toBe(64);

    // Step 3 (octave 2): should play C5 (72)
    arp._step();
    expect(arp.lastPlayedNote).toBe(72);

    // Step 4 (octave 2): should play E5 (76)
    arp._step();
    expect(arp.lastPlayedNote).toBe(76);

    // Step 5: wrap around to C4 (60)
    arp._step();
    expect(arp.lastPlayedNote).toBe(60);

    arp.stop();
  });

  it('sends each oscillator through its gain, and stops the noise source too', () => {
    vi.useFakeTimers();
    const node = (kind) => ({
      kind,
      gain: param(),
      frequency: param(),
      Q: param(),
      detune: param(),
      delayTime: param(),
      out: [],
      connect(to) {
        this.out.push(to);
      },
      start: vi.fn(),
      stop: vi.fn(),
    });
    const param = () => ({
      value: 0,
      setValueAtTime() {},
      linearRampToValueAtTime() {},
      exponentialRampToValueAtTime() {},
      cancelScheduledValues() {},
    });
    const ctx = { sampleRate: 10, currentTime: 0, createBuffer: () => ({ getChannelData: () => [] }) };
    for (const kind of 'Gain BiquadFilter Oscillator BufferSource WaveShaper Delay Convolver Analyser'.split(' ')) {
      ctx[`create${kind}`] = () => node(kind);
    }
    const engine = new SynthEngine(/** @type {any} */ (ctx), /** @type {any} */ (node('out')));
    engine.patch.osc1.gain = 0;
    engine.patch.osc2 = { ...engine.patch.osc2, type: 'noise', gain: 0.3 };
    engine.noteOn(60);
    const { osc1, osc2, filter } = /** @type {any} */ (engine.voices.get(60));
    expect([osc1, osc2].map((osc) => osc.out.map((n) => [n.kind, n.gain.value]))).toEqual([
      [['Gain', 0]],
      [['Gain', 0.3]],
    ]);
    expect(osc1.out[0].out).toEqual([filter]);
    engine.noteOff(60);
    vi.runAllTimers();
    expect(osc1.stop).toHaveBeenCalled();
    expect(osc2.stop).toHaveBeenCalled();
    vi.useRealTimers();
  });
});
