import { describe, expect, it } from 'vitest';
import {
  arabicToRoman,
  CATEGORIES,
  convertBase,
  convertUnit,
  findUnit,
  romanToArabic,
} from '../../src/apps/converter/model.js';

describe('Unit Converter Model', () => {
  it('converts lengths accurately', () => {
    expect(convertUnit(1000, 'm', 'km', 'length')).toBe(1);
    expect(convertUnit(1, 'in', 'cm', 'length')).toBeCloseTo(2.54, 4);
    expect(convertUnit(1, 'mi', 'km', 'length')).toBeCloseTo(1.609344, 4);
  });

  it('correctly distinguishes SI and IEC data sizes', () => {
    // SI: 1 kB = 1000 B
    expect(convertUnit(1, 'kB', 'B', 'datasize')).toBe(1000);
    // IEC: 1 KiB = 1024 B
    expect(convertUnit(1, 'KiB', 'B', 'datasize')).toBe(1024);

    // 1 MiB (1,048,576 B) converted to kB (1000 B) = 1048.576 kB
    expect(convertUnit(1, 'MiB', 'kB', 'datasize')).toBeCloseTo(1048.576, 2);

    // 1 GiB = 1024 MiB
    expect(convertUnit(1, 'GiB', 'MiB', 'datasize')).toBe(1024);
  });

  it('converts temperatures (Celsius, Fahrenheit, Kelvin)', () => {
    expect(convertUnit(0, 'C', 'F', 'temperature')).toBe(32);
    expect(convertUnit(100, 'C', 'F', 'temperature')).toBe(212);
    expect(convertUnit(32, 'F', 'C', 'temperature')).toBe(0);
    expect(convertUnit(0, 'C', 'K', 'temperature')).toBe(273.15);
    expect(convertUnit(273, 'K', 'C', 'temperature')).toBe(-0.15);
    expect(convertUnit(273.16, 'K', 'C', 'temperature')).toBe(0.01);
  });

  it('converts cooking units', () => {
    expect(convertUnit(1, 'tbsp', 'ml', 'cooking')).toBe(15);
    expect(convertUnit(1, 'tsp', 'ml', 'cooking')).toBe(5);
    expect(convertUnit(1, 'cup', 'ml', 'cooking')).toBe(240);
  });

  it('converts Arabic and Roman numerals both ways', () => {
    expect(arabicToRoman(2026)).toBe('MMXXVI');
    expect(romanToArabic('MMXXVI')).toBe(2026);

    expect(arabicToRoman(1999)).toBe('MCMXCIX');
    expect(romanToArabic('MCMXCIX')).toBe(1999);

    expect(arabicToRoman(4)).toBe('IV');
    expect(romanToArabic('IV')).toBe(4);

    expect(arabicToRoman(9)).toBe('IX');
    expect(romanToArabic('IX')).toBe(9);
  });

  it('converts across number bases (2, 8, 10, 16)', () => {
    expect(convertBase('42', 10, 2)).toBe('101010');
    expect(convertBase('42', 10, 16)).toBe('2A');
    expect(convertBase('42', 10, 8)).toBe('52');
    expect(convertBase('2A', 16, 10)).toBe('42');
    expect(convertBase('-0x2a', 16, 10)).toBe('-42');
    expect(convertBase('12', 2, 10)).toBe(''); // 2 is no binary digit
    expect(convertBase('FFFFFFFFFFFFFFFF', 16, 10)).toBe('18446744073709551615');
  });

  it('keeps small results and finds the unit a person types', () => {
    expect(convertUnit(1, 'mm', 'nmi', 'length')).toBeCloseTo(5.39957e-7, 11);
    const find = (/** @type {string} */ cat, /** @type {string} */ text) =>
      findUnit(/** @type {any} */ (CATEGORIES.find((c) => c.id === cat)), text)?.id;
    expect(find('length', 'm')).toBe('m');
    expect(find('length', 'meter')).toBe('m');
    expect(find('mass', 'g')).toBe('g');
    expect(find('datasize', 'MB')).toBe('MB');
    expect(find('volume', 'gallon')).toBe('gal_us');
    expect(find('length', 'x')).toBeUndefined();
  });

  it('uses the exact factors, and shows whole numbers in full', () => {
    expect(convertUnit(16, 'oz', 'lb', 'mass')).toBe(1);
    expect(convertUnit(1, 'st', 'lb', 'mass')).toBe(14);
    expect(convertUnit(1, 'knot', 'km/h', 'speed')).toBe(1.852);
    expect(convertUnit(1, 'gal_us', 'floz_us', 'volume')).toBe(128);
    expect(convertUnit(1, 'psi', 'pa', 'pressure')).toBe(6894.757293168);
    expect(convertUnit(5, 'l100km', 'mpg_us', 'fueleconomy')).toBeCloseTo(47.0429166667, 9);
    expect(convertUnit(1, 'TiB', 'B', 'datasize')).toBe(1099511627776);
    expect(convertUnit(1, 'PiB', 'B', 'datasize')).toBe(1125899906842624);
  });

  it('has no finite consumption for 0 km per liter', () => {
    expect(convertUnit(0, 'kml', 'l100km', 'fueleconomy')).toBe(Infinity);
    expect(convertUnit(0, 'kml', 'mpg_us', 'fueleconomy')).toBe(0);
  });

  it('refuses what is not a Roman or a decimal number', () => {
    for (const text of ['IIII', 'IC', 'VX', 'IIX', 'MMMM']) expect(romanToArabic(text)).toBeNull();
    for (const text of ['0x10', '--5']) expect(convertBase(text, 10, 16)).toBe('');
  });
});
