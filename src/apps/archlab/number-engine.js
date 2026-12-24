// @ts-check

/**
 * @typedef {'unsigned' | 'sign_magnitude' | 'ones_complement' | 'twos_complement'} IntegerFormat
 */

/**
 * Calculates integer representations across different bit widths.
 * @param {bigint | number} num
 * @param {number} bits - 4, 8, 16, 32, 64
 */
export function formatInteger(num, bits = 8) {
  const n = BigInt(num);
  const maxUnsigned = (1n << BigInt(bits)) - 1n;
  const maxSigned = (1n << BigInt(bits - 1)) - 1n;
  const minSigned = -(1n << BigInt(bits - 1));

  // 1. Two's complement bit pattern
  let twosCompVal = n;
  if (twosCompVal < 0n) {
    twosCompVal = (1n << BigInt(bits)) + twosCompVal;
  }
  twosCompVal = twosCompVal & maxUnsigned;
  const twosCompInRange = n >= minSigned && n <= maxSigned;
  const twosCompBin = twosCompInRange ? twosCompVal.toString(2).padStart(bits, '0') : 'Overflow';

  // 2. Unsigned
  const unsignedVal = n >= 0n && n <= maxUnsigned ? n : null;

  // 3. Sign-Magnitude
  let signMagBin = '';
  const isNegative = n < 0n;
  const absVal = isNegative ? -n : n;
  if (absVal <= maxSigned) {
    const magBits = absVal.toString(2).padStart(bits - 1, '0');
    signMagBin = (isNegative ? '1' : '0') + magBits;
  }

  // 4. One's complement
  let onesCompBin = '';
  if (n >= -maxSigned && n <= maxSigned) {
    if (n >= 0n) {
      onesCompBin = n.toString(2).padStart(bits, '0');
    } else {
      // Invert positive bits
      const posBin = absVal.toString(2).padStart(bits, '0');
      onesCompBin = posBin
        .split('')
        .map((b) => (b === '1' ? '0' : '1'))
        .join('');
    }
  }

  return {
    bits,
    input: n.toString(),
    // The bit pattern of a signed or unsigned value; null when the number does not fit at all.
    hex:
      n >= minSigned && n <= maxUnsigned
        ? '0x' +
          twosCompVal
            .toString(16)
            .toUpperCase()
            .padStart(Math.ceil(bits / 4), '0')
        : null,
    twosComplement: {
      binary: twosCompBin,
      inRange: twosCompInRange,
      min: minSigned.toString(),
      max: maxSigned.toString(),
    },
    unsigned: {
      value: unsignedVal !== null ? unsignedVal.toString() : 'Overflow',
      inRange: unsignedVal !== null,
      max: maxUnsigned.toString(),
    },
    signMagnitude: {
      binary: signMagBin || 'Overflow',
      inRange: absVal <= maxSigned,
    },
    onesComplement: {
      binary: onesCompBin || 'Overflow',
      inRange: n >= -maxSigned && n <= maxSigned,
    },
  };
}

/**
 * Simulates bitwise binary addition with flags (C, V, Z, S) in a register of `bits` width
 * (4 to 32). Operands are taken as two's complement bit patterns of that width, so -1 is all
 * ones. All values stay unsigned 32-bit numbers (`>>> 0`): `1 << 32` is 1 in JS, so a mask
 * built with a shift would be 0 for 32 bits.
 * @param {number} a
 * @param {number} b
 * @param {number} bits
 */
export function simulateIntegerAddition(a, b, bits = 8) {
  const mask = bits >= 32 ? 0xffffffff : 2 ** bits - 1;
  const signBit = 2 ** (bits - 1);
  const ua = (a & mask) >>> 0;
  const ub = (b & mask) >>> 0;

  const full = ua + ub; // exact: at most 2^33 - 2
  const rawSum = (full & mask) >>> 0;
  const carry = full > mask ? 1 : 0;
  const zero = rawSum === 0 ? 1 : 0;
  const hasSign = (/** @type {number} */ x) => (x >= signBit ? 1 : 0);
  const sign = hasSign(rawSum);

  // Overflow occurs in 2's complement when:
  // operands have same sign, but result has different sign
  const aSign = hasSign(ua);
  const overflow = aSign === hasSign(ub) && aSign !== sign ? 1 : 0;

  // Step-by-step bit additions
  const bitSteps = [];
  let c = 0;
  for (let i = 0; i < bits; i++) {
    const bitA = (ua >>> i) & 1;
    const bitB = (ub >>> i) & 1;
    const s = bitA ^ bitB ^ c;
    const nextC = (bitA & bitB) | (bitA & c) | (bitB & c);
    bitSteps.push({ bit: i, bitA, bitB, carryIn: c, sumBit: s, carryOut: nextC });
    c = nextC;
  }

  return {
    a,
    b,
    sum: rawSum,
    flags: { C: carry, V: overflow, Z: zero, S: sign },
    bitSteps,
    binaryA: ua.toString(2).padStart(bits, '0'),
    binaryB: ub.toString(2).padStart(bits, '0'),
    binarySum: rawSum.toString(2).padStart(bits, '0'),
  };
}

/**
 * Step-by-step division method for integer base conversion.
 * @param {number} n
 * @param {number} base
 */
export function getStepByStepDivision(n, base) {
  const steps = [];
  let current = Math.abs(Math.floor(n));
  if (current === 0) {
    return [{ quotient: 0, remainder: 0, division: `0 ÷ ${base} = 0, R 0` }];
  }

  while (current > 0) {
    const q = Math.floor(current / base);
    const r = current % base;
    steps.push({
      input: current,
      quotient: q,
      remainder: r,
      division: `${current} ÷ ${base} = ${q}, remainder ${r.toString(base).toUpperCase()}`,
    });
    current = q;
  }

  return steps;
}

/**
 * Step-by-step multiplication method for fractional base conversion.
 * @param {number} frac - 0 < frac < 1
 * @param {number} base
 * @param {number} maxSteps
 */
export function getStepByStepMultiplication(frac, base, maxSteps = 8) {
  const steps = [];
  let current = frac - Math.floor(frac);
  let count = 0;

  while (current > 0 && count < maxSteps) {
    const prod = current * base;
    const intPart = Math.floor(prod);
    const nextFrac = prod - intPart;
    steps.push({
      input: current,
      product: prod,
      digit: intPart.toString(base).toUpperCase(),
      next: nextFrac,
      formula: `${current.toFixed(4)} × ${base} = ${prod.toFixed(4)} -> digit ${intPart}`,
    });
    current = nextFrac;
    count++;
  }

  return steps;
}

/**
 * IEEE 754 Floating-Point Inspector
 * Supports: 'half' (16-bit), 'single' (32-bit), 'double' (64-bit)
 */
export const IEEE_SPECS = {
  half: { totalBits: 16, expBits: 5, mantissaBits: 10, bias: 15 },
  single: { totalBits: 32, expBits: 8, mantissaBits: 23, bias: 127 },
  double: { totalBits: 64, expBits: 11, mantissaBits: 52, bias: 1023 },
};

/**
 * Decomposes a standard JS number (IEEE-754 double/single/half) into its binary components.
 * @param {number} val
 * @param {'half' | 'single' | 'double'} precision
 */
export function encodeIEEE754(val, precision = 'single') {
  const spec = IEEE_SPECS[precision] || IEEE_SPECS.single;
  const bits = floatBits(val, precision);
  const signBit = bits[0];
  const expBits = bits.slice(1, 1 + spec.expBits);
  const mantissaBits = bits.slice(1 + spec.expBits);
  const eNum = parseInt(expBits, 2);
  const sign = signBit === '1' ? '-' : '+';

  // The type belongs to the stored bits: 1e40 is Infinity in single precision, and 1e-50 is 0.
  let type = 'Normal';
  /** @type {number | undefined} */
  let expVal = eNum - spec.bias;
  let formula = `(-1)^${signBit} × 2^(${eNum} - ${spec.bias}) × (1 + fraction)`;
  if (!expBits.includes('0')) {
    type = mantissaBits.includes('1') ? 'NaN' : `${sign}Infinity`;
    formula = type;
    expVal = undefined;
  } else if (eNum === 0 && !mantissaBits.includes('1')) {
    type = `${sign}0`;
    formula = '(-1)^s × 0 = 0';
    expVal = undefined;
  } else if (eNum === 0) {
    type = 'Subnormal';
    expVal = 1 - spec.bias;
    formula = `(-1)^${signBit} × 2^(1 - ${spec.bias}) × (0 + fraction)`;
  }
  return { precision, value: val, signBit, expBits, mantissaBits, type, expVal, formula };
}

/**
 * The stored bits of a number: sign, exponent, mantissa.
 * @param {number} val
 * @param {'half' | 'single' | 'double'} precision
 */
function floatBits(val, precision) {
  const view = new DataView(new ArrayBuffer(8));
  if (precision === 'single') {
    view.setFloat32(0, val);
    return view.getUint32(0).toString(2).padStart(32, '0');
  }
  view.setFloat64(0, val);
  const double = view.getBigUint64(0).toString(2).padStart(64, '0');
  if (precision === 'double') return double;
  if (Number.isNaN(val)) return '0111111000000000';

  // Half precision: count in steps of the last mantissa bit; a tie goes to the even neighbor.
  const exp = Math.max(parseInt(double.slice(1, 12), 2) - 1023, -14);
  const scaled = Math.abs(val) / 2 ** (exp - 10);
  const floor = Math.floor(scaled);
  const roundUp = scaled - floor > 0.5 || (scaled - floor === 0.5 && floor % 2 === 1);
  const code = Math.min((exp + 14) * 1024 + floor + (roundUp ? 1 : 0), 31 * 1024); // the highest is Infinity
  return double[0] + code.toString(2).padStart(15, '0');
}

/**
 * Explains why 0.1 + 0.2 !== 0.3 in IEEE-754.
 */
export function explainFloatProblem() {
  const a = 0.1;
  const b = 0.2;
  const sum = a + b;
  const expected = 0.3;
  const diff = Math.abs(sum - expected);

  return {
    a: { val: a, exact: a.toPrecision(20) },
    b: { val: b, exact: b.toPrecision(20) },
    sum: { val: sum, exact: sum.toPrecision(20) },
    expected: { val: expected, exact: expected.toPrecision(20) },
    diff: diff.toExponential(10),
    equal: sum === expected,
  };
}
