import { describe, it, expectTypeOf } from 'vitest';
import type { BROData, CPTData, BHRGTData, BHRGData, GMWData, GLDData } from '@/types/index';

/**
 * Type-level gate: each `*Data` carries a top-level `broType` literal, so a
 * `switch (data.broType)` narrows the {@link BROData} union. Runs under
 * `vitest --typecheck`.
 */
describe('BROData discrimination', () => {
  it('narrows the union on the top-level broType', () => {
    const narrow = (data: BROData) => {
      switch (data.broType) {
        case 'CPT':
          expectTypeOf(data).toEqualTypeOf<CPTData>();
          break;
        case 'BHR-GT':
          expectTypeOf(data).toEqualTypeOf<BHRGTData>();
          break;
        case 'BHR-G':
          expectTypeOf(data).toEqualTypeOf<BHRGData>();
          break;
        case 'GMW':
          expectTypeOf(data).toEqualTypeOf<GMWData>();
          break;
        case 'GLD':
          expectTypeOf(data).toEqualTypeOf<GLDData>();
          break;
      }
    };
    void narrow;
  });
});
