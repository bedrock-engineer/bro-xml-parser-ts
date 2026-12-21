import { describe, it, expectTypeOf } from 'vitest';
import type { BHRGT } from '@/index';
import type { Coded } from '@/object-schema/values';

/**
 * Type-level gate for the layer shape generated from the BHR-GT object schema. A
 * described layer is `{ …shared, soil, rock }`, as in the XSD: a soil layer has a
 * `soil` description, a rock layer a `rock` one, and the fields of each live in
 * it. Runs under `vitest --typecheck`.
 */
describe('BHR-GT layer (soil/rock structural distinction)', () => {
  it('carries soil and rock as distinct sub-descriptions, not a material tag', () => {
    expectTypeOf<BHRGT.Layer>().not.toHaveProperty('material');
    expectTypeOf<BHRGT.Layer['soil']>().toEqualTypeOf<BHRGT.Soil | null>();
    expectTypeOf<BHRGT.Layer['rock']>().toEqualTypeOf<BHRGT.Rock | null>();

    // Soil-specific fields live under `.soil`, rock-specific under `.rock`.
    expectTypeOf<BHRGT.Layer>().not.toHaveProperty('geotechnicalSoilName');
    expectTypeOf<BHRGT.Soil['geotechnicalSoilName']>().toEqualTypeOf<Coded | null>();
    expectTypeOf<BHRGT.Rock>().not.toHaveProperty('geotechnicalSoilName');
    expectTypeOf<BHRGT.Soil>().not.toHaveProperty('rockType');
    // A rock description always names its rock type.
    expectTypeOf<BHRGT.Rock['rockType']>().toEqualTypeOf<Coded>();
  });

  it('keeps shared coded fields on the layer, not under soil/rock', () => {
    expectTypeOf<BHRGT.Layer['bedding']>().toEqualTypeOf<Coded | null>();
    expectTypeOf<BHRGT.Layer['specialMaterial']>().toEqualTypeOf<Coded | null>();
    expectTypeOf<BHRGT.Soil>().not.toHaveProperty('bedding');
    expectTypeOf<BHRGT.Soil>().not.toHaveProperty('specialMaterial');
  });
});
