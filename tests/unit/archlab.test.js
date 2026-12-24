// @ts-check
import { describe, expect, it } from 'vitest';
import {
  encodeIEEE754,
  explainFloatProblem,
  formatInteger,
  getStepByStepDivision,
  getStepByStepMultiplication,
  simulateIntegerAddition,
} from '../../src/apps/archlab/number-engine.js';
import { CPU_PRESETS, Nexus8Cpu, assembleNexus8, runCpu } from '../../src/apps/archlab/cpu-engine.js';

describe('Number Representation Engine', () => {
  it('formats positive and negative integers in 8-bit and 4-bit', () => {
    // 42 in 8-bit: 00101010, hex 0x2A
    const rep42 = formatInteger(42, 8);
    expect(rep42.twosComplement.binary).toBe('00101010');
    expect(rep42.hex).toBe('0x2A');
    expect(rep42.signMagnitude.binary).toBe('00101010');
    expect(rep42.onesComplement.binary).toBe('00101010');

    // -42 in 8-bit: 2's complement is 256 - 42 = 214 = 11010110
    const repNeg42 = formatInteger(-42, 8);
    expect(repNeg42.twosComplement.binary).toBe('11010110');
    // Sign-magnitude has 1 at MSB followed by 42: 10101010
    expect(repNeg42.signMagnitude.binary).toBe('10101010');
    // One's complement is inversion of 00101010: 11010101
    expect(repNeg42.onesComplement.binary).toBe('11010101');

    // 4-bit max signed is 7
    const rep7 = formatInteger(7, 4);
    expect(rep7.twosComplement.binary).toBe('0111');
    expect(rep7.twosComplement.inRange).toBe(true);

    const rep8 = formatInteger(8, 4);
    expect(rep8.twosComplement.inRange).toBe(false); // 8 exceeds signed 4-bit range [-8, 7]
  });

  it('simulates binary addition with carry, overflow, zero, and sign flags', () => {
    // Normal addition: 10 + 20 = 30
    const res1 = simulateIntegerAddition(10, 20, 8);
    expect(res1.sum).toBe(30);
    expect(res1.flags).toEqual({ C: 0, V: 0, Z: 0, S: 0 });

    // Zero flag: 0 + 0 = 0
    const resZero = simulateIntegerAddition(0, 0, 8);
    expect(resZero.flags.Z).toBe(1);

    // Carry flag: 200 + 100 = 300 (> 255)
    const resCarry = simulateIntegerAddition(200, 100, 8);
    expect(resCarry.flags.C).toBe(1);

    // Signed overflow: 100 + 50 = 150 (> 127, bit 7 set -> negative in 2s comp)
    const resOver = simulateIntegerAddition(100, 50, 8);
    expect(resOver.flags.V).toBe(1);
    expect(resOver.flags.S).toBe(1);
  });

  // Regression: the mask was (1 << bits) - 1, which is 0 for 32 bits (JS shifts count mod 32),
  // so every 32-bit sum was 0. Operands are two's complement bit patterns of the chosen width.
  it('adds 32-bit integers with wrap-around, carry and overflow', () => {
    const res = simulateIntegerAddition(1000, 2345, 32);
    expect(res.sum).toBe(3345);
    expect(res.flags).toEqual({ C: 0, V: 0, Z: 0, S: 0 });

    const intMax = simulateIntegerAddition(0x7fffffff, 1, 32);
    expect(intMax.sum).toBe(0x80000000);
    expect(intMax.flags).toEqual({ C: 0, V: 1, Z: 0, S: 1 });
    expect(intMax.binarySum).toBe('1'.padEnd(32, '0'));

    const wrap = simulateIntegerAddition(0xffffffff, 1, 32);
    expect(wrap.sum).toBe(0);
    expect(wrap.flags).toEqual({ C: 1, V: 0, Z: 1, S: 0 });

    // -1 + -1 = -2: carry out, no signed overflow.
    const negatives = simulateIntegerAddition(-1, -1, 32);
    expect(negatives.sum).toBe(0xfffffffe);
    expect(negatives.binaryA).toBe('1'.repeat(32));
    expect(negatives.flags).toEqual({ C: 1, V: 0, Z: 0, S: 1 });
    expect(negatives.bitSteps).toHaveLength(32);
    expect(negatives.bitSteps[31]).toMatchObject({ bitA: 1, bitB: 1, carryOut: 1 });
  });

  it("shows a negative operand as its two's complement bit pattern", () => {
    const res = simulateIntegerAddition(-5, 3, 8);
    expect(res.binaryA).toBe('11111011');
    expect(res.sum).toBe(0xfe);
    expect(res.flags).toEqual({ C: 0, V: 0, Z: 0, S: 1 });
  });

  it('performs step-by-step division and multiplication base conversion', () => {
    // 13 in binary: 13 / 2 = 6 r 1, 6 / 2 = 3 r 0, 3 / 2 = 1 r 1, 1 / 2 = 0 r 1
    const steps = getStepByStepDivision(13, 2);
    expect(steps.length).toBe(4);
    expect(steps[0].remainder).toBe(1);
    expect(steps[1].remainder).toBe(0);
    expect(steps[2].remainder).toBe(1);
    expect(steps[3].remainder).toBe(1);

    // 0.625 in binary: 0.625 * 2 = 1.25 (1), 0.25 * 2 = 0.5 (0), 0.5 * 2 = 1.0 (1)
    const fracSteps = getStepByStepMultiplication(0.625, 2);
    expect(fracSteps.length).toBe(3);
    expect(fracSteps.map((s) => s.digit)).toEqual(['1', '0', '1']);
  });

  it('encodes numbers in IEEE 754 precision formats', () => {
    // 0.15625 = 5/32 = 0.00101_2 = 1.01 * 2^-3
    const ieee = encodeIEEE754(0.15625, 'single');
    expect(ieee.signBit).toBe('0');
    expect(ieee.expVal).toBe(-3);
    expect(ieee.type).toBe('Normal');

    // Special values
    expect(encodeIEEE754(Infinity, 'single').type).toBe('+Infinity');
    expect(encodeIEEE754(-Infinity, 'single').type).toBe('-Infinity');
    expect(encodeIEEE754(NaN, 'single').type).toBe('NaN');
    expect(encodeIEEE754(0, 'single').type).toBe('+0');
  });

  it('shows the bits, the type and the exponent that each precision really stores', () => {
    const stored = (/** @type {number} */ val, /** @type {'half' | 'single' | 'double'} */ precision) => {
      const r = encodeIEEE754(val, precision);
      return [`${r.signBit} ${r.expBits} ${r.mantissaBits}`, r.type, r.expVal];
    };
    expect(stored(-1.5, 'half')).toEqual(['1 01111 1000000000', 'Normal', 0]);
    expect(stored(2049, 'half')).toEqual(['0 11010 0000000000', 'Normal', 11]); // a tie goes to the even 2048
    expect(stored(2051, 'half')).toEqual(['0 11010 0000000010', 'Normal', 11]);
    expect(stored(65504, 'half')).toEqual(['0 11110 1111111111', 'Normal', 15]);
    expect(stored(65520, 'half')).toEqual(['0 11111 0000000000', '+Infinity', undefined]);
    expect(stored(2 ** -24, 'half')).toEqual(['0 00000 0000000001', 'Subnormal', -14]);
    expect(stored(-1e40, 'single')).toEqual([`1 ${'1'.repeat(8)} ${'0'.repeat(23)}`, '-Infinity', undefined]);
    expect(stored(1e-50, 'single')).toEqual([`0 ${'0'.repeat(8)} ${'0'.repeat(23)}`, '+0', undefined]);
    expect(stored(5e-324, 'double')).toEqual([`0 ${'0'.repeat(11)} ${'1'.padStart(52, '0')}`, 'Subnormal', -1022]);
  });

  it('does not cut a number that does not fit', () => {
    const rep = formatInteger(200, 8); // fits as unsigned only
    expect([rep.twosComplement.binary, rep.hex, rep.unsigned.value]).toEqual(['Overflow', '0xC8', '200']);
    expect(formatInteger(300, 8).hex).toBeNull();
  });

  it('explains why 0.1 + 0.2 !== 0.3', () => {
    const prob = explainFloatProblem();
    expect(prob.equal).toBe(false);
    expect(prob.sum.exact).toContain('0.30000000000000004');
  });
});

describe('Nexus-8 CPU Engine & Mini-Assembler', () => {
  it('assembles and executes a counter loop program', () => {
    const code = `
      MOV A, 0
      loop:
        OUT A
        ADD A, 1
        CMP A, 4
        JNZ loop
      HLT
    `;
    const bin = assembleNexus8(code);
    expect(bin.binary.length).toBe(256);

    const cpu = new Nexus8Cpu();
    cpu.memory.set(bin.binary);

    const runner = runCpu(cpu, 200);
    let step = runner.next();
    while (!step.done) {
      step = runner.next();
    }

    expect(cpu.halted).toBe(true);
    // Program outputs 0, 1, 2, 3
    expect(cpu.output).toEqual([0, 1, 2, 3]);
  });

  it('stores to memory and loads from memory correctly', () => {
    const code = `
      MOV A, 77
      STR A, [0x50]
      MOV A, 0
      LDR A, [0x50]
      OUT A
      HLT
    `;
    const bin = assembleNexus8(code);
    const cpu = new Nexus8Cpu();
    cpu.memory.set(bin.binary);

    const runner = runCpu(cpu, 100);
    let step = runner.next();
    while (!step.done) {
      step = runner.next();
    }

    expect(cpu.output).toEqual([77]);
    expect(cpu.memory[0x50]).toBe(77);
  });

  /** @param {string} code */
  function run(code) {
    const cpu = new Nexus8Cpu();
    cpu.memory.set(assembleNexus8(code).binary);
    const steps = runCpu(cpu);
    while (!steps.next().done);
    return cpu;
  }

  it('sets the overflow flag for signed results that do not fit', () => {
    const signed = (/** @type {number} */ x) => (x << 24) >> 24;
    for (const a of [0, 1, 100, 127, 128, 200, 255]) {
      for (const b of [0, 1, 100, 127, 128, 200, 255]) {
        for (const [op, exact] of /** @type {const} */ ([
          ['ADD', signed(a) + signed(b)],
          ['SUB', signed(a) - signed(b)],
          ['CMP', signed(a) - signed(b)],
        ])) {
          const v = exact < -128 || exact > 127 ? 1 : 0;
          expect([op, a, b, run(`MOV A, ${a}\n${op} A, ${b}`).flags.V]).toEqual([op, a, b, v]);
          expect([op, a, b, run(`MOV A, ${a}\nMOV B, ${b}\n${op} A, B`).flags.V]).toEqual([op, a, b, v]);
        }
      }
    }
  });

  it('runs the examples as their names say', () => {
    expect(run(CPU_PRESETS.counter.code).output).toEqual([0, 1, 2, 3, 4, 5]);
    expect(run(CPU_PRESETS.fibonacci.code).output).toEqual([0, 1, 1, 2, 3, 5, 8, 13, 21, 34, 55]);
    expect(run(CPU_PRESETS.memoryStore.code).output).toEqual([42]);
  });

  it('names the first line it cannot assemble, instead of running something else', () => {
    for (const line of ['MOV D, 5', 'FOO', 'ADD A', 'MOV A, 300', 'JMP nowhere', 'MOV A, [0x80]', ',']) {
      expect(assembleNexus8(`; test\n${line}\nHLT`).error).toEqual({ line: 2, text: line });
    }
    expect(assembleNexus8('HLT\n'.repeat(257)).error?.line).toBe(257);
    expect(assembleNexus8('start: MOV A, -1\nLDR B, [0x80]\nJMP start').error).toBeNull();
  });
});
