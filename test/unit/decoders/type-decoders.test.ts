import { describe, it, expect } from 'vitest';
import { toFloat, toInt, parseBoolean, parseDate } from '@/decoders/type-decoders';

describe('toFloat', () => {
  it('reads the lexical form of xs:decimal and xs:double', () => {
    expect(toFloat('123.45')).toBe(123.45);
    expect(toFloat('-50.5')).toBe(-50.5);
    expect(toFloat('+.5')).toBe(0.5);
    expect(toFloat('1.')).toBe(1);
    expect(toFloat('1e-3')).toBe(0.001);
    expect(toFloat(' 7.4 ')).toBe(7.4);
  });

  it('is null for text that is not wholly a number', () => {
    expect(toFloat('12abc')).toBeNull();
    expect(toFloat('')).toBeNull();
    expect(toFloat('not a number')).toBeNull();
    // xs:double allows them, but BRO does not say what they mean outside a CSV block.
    expect(toFloat('NaN')).toBeNull();
    expect(toFloat('INF')).toBeNull();
  });

  it('reads the -999999 sentinel as the number it is: only CSV columns name nil values', () => {
    expect(toFloat('-999999')).toBe(-999999);
  });
});

describe('toInt', () => {
  it('reads integers only', () => {
    expect(toInt('42')).toBe(42);
    expect(toInt('-7')).toBe(-7);
    expect(toInt('4.0')).toBeNull();
    expect(toInt('4x')).toBeNull();
  });
});

describe('parseBoolean', () => {
  it('should parse Dutch "ja/nee" values', () => {
    expect(parseBoolean('ja')).toBe(true);
    expect(parseBoolean('nee')).toBe(false);
    expect(parseBoolean('JA')).toBe(true);
    expect(parseBoolean('NEE')).toBe(false);
  });

  it('should parse English "true/false" values', () => {
    expect(parseBoolean('true')).toBe(true);
    expect(parseBoolean('false')).toBe(false);
    expect(parseBoolean('TRUE')).toBe(true);
  });

  it('should parse numeric boolean values', () => {
    expect(parseBoolean('1')).toBe(true);
    expect(parseBoolean('0')).toBe(false);
  });

  it('should return null for invalid values', () => {
    expect(parseBoolean(null)).toBeNull();
    expect(parseBoolean('')).toBeNull();
    expect(parseBoolean('maybe')).toBeNull();
  });
});

describe('parseDate', () => {
  it('should return full dates unchanged', () => {
    expect(parseDate('2023-05-15')).toBe('2023-05-15');
  });

  it('should preserve partial-date precision', () => {
    expect(parseDate('2023-05')).toBe('2023-05'); // yearMonth
    expect(parseDate('2023')).toBe('2023'); // year
  });

  it('should return dateTime strings unchanged', () => {
    expect(parseDate('2023-05-15T14:30:00Z')).toBe('2023-05-15T14:30:00Z');
    expect(parseDate('2019-04-17T13:25:00+02:00')).toBe('2019-04-17T13:25:00+02:00');
  });

  it('should trim surrounding whitespace', () => {
    expect(parseDate('  2023-05-15  ')).toBe('2023-05-15');
  });

  it('should return null for voidReason codes and invalid input', () => {
    expect(parseDate('onbekend')).toBeNull();
    expect(parseDate('not a date')).toBeNull();
    expect(parseDate(null)).toBeNull();
    expect(parseDate('')).toBeNull();
  });
});
