import { describe, it, expect } from 'vitest';
import { parseCPT } from '@/xmldom';
import { BROParseError } from '@/types';

describe('input that is not XML', () => {
  it('is refused when malformed', () => {
    expect(() => parseCPT('<root><unclosed>')).toThrow(BROParseError);
  });

  it('is refused when empty', () => {
    expect(() => parseCPT('')).toThrow(BROParseError);
  });
});
