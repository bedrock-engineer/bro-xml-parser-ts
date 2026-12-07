import { describe, it, expect, beforeEach } from 'vitest';
import { BROParser } from '@/parser';
import { NodeXMLAdapter } from '@/adapters/node-adapter';
import { fixtures } from '@test/helpers/fixture-loader';
import { assertValidBHRG, assertValidLocation } from '@test/helpers/assertions';

describe('BHRG Parsing (Node)', () => {
  let parser: BROParser;

  beforeEach(() => {
    parser = new BROParser(new NodeXMLAdapter());
  });

  it('should parse a BHRG dispatch file (BHR000000398575)', () => {
    const xml = fixtures.bhrG.BHR000000398575();
    const bhrg = parser.parseBHRG(xml);

    assertValidBHRG(bhrg);
    expect(bhrg.broId).toBe('BHR000000398575');
    expect(bhrg.qualityRegime).toBe('IMBRO/A');
  });

  it('should include meta with schema version info', () => {
    const xml = fixtures.bhrG.BHR000000398575();
    const bhrg = parser.parseBHRG(xml);

    expect(bhrg.meta).toBeDefined();
    expect(bhrg.meta.schemaVersion).toBe('3.1');
    expect(bhrg.meta.dataType).toBe('BHR-G');
    expect(bhrg.meta.schemaNamespace).toBe(
      'http://www.broservices.nl/xsd/dsbhrg/3.1'
    );
    expect(bhrg.meta.warnings).toEqual([]);
  });

  it('should parse a bare-major namespace file (dsbhrg/3) with full data and no warnings', () => {
    const xml = fixtures.bhrG.bareMajorNamespace();
    const bhrg = parser.parseBHRG(xml);

    assertValidBHRG(bhrg);
    expect(bhrg.broId).toBe('BHR000000403809');
    // The schema/resolver is optimized for /3.1, but the whole-major namespace
    // resolves cleanly: metadata, location and every layer come through.
    expect(bhrg.meta.schemaVersion).toBe('3');
    expect(bhrg.meta.schemaNamespace).toBe(
      'http://www.broservices.nl/xsd/dsbhrg/3'
    );
    expect(bhrg.meta.warnings).toEqual([]);
    expect(bhrg.deliveredLocation?.location).toMatchObject({
      x: 198115,
      y: 317197,
    });

    const layers =
      bhrg.boreholeSampleDescription?.descriptiveBoreholeLog?.[0]?.layer ?? [];
    expect(layers.length).toBe(10);
    expect(layers[0]?.soil?.soilNameNEN5104?.code).toBe('leemNietGespecificeerd');
  });

  it('should route a bare-major namespace through parse() too', () => {
    const xml = fixtures.bhrG.bareMajorNamespace();
    const bhrg = parser.parse(xml);

    expect(bhrg.meta.dataType).toBe('BHR-G');
    expect(bhrg.broId).toBe('BHR000000403809');
  });

  it('should extract layer data', () => {
    const xml = fixtures.bhrG.BHR000000398575();
    const bhrg = parser.parseBHRG(xml);

    const layers = bhrg.boreholeSampleDescription?.descriptiveBoreholeLog?.[0]?.layer ?? [];
    expect(layers.length).toBe(2);

    const firstLayer = layers[0];
    expect(firstLayer.upperBoundary).toEqual({ value: 0, uom: 'm' });
    expect(firstLayer.lowerBoundary).toEqual({ value: 0.4, uom: 'm' });
    expect(firstLayer.soil?.soilNameNEN5104?.code).toBe('zwakZandigeLeem');
    expect(firstLayer.soil?.colour?.code).toBe('bruin');
  });

  it('should extract optional layer properties', () => {
    const xml = fixtures.bhrG.BHR000000398575();
    const bhrg = parser.parseBHRG(xml);

    const layers = bhrg.boreholeSampleDescription?.descriptiveBoreholeLog?.[0]?.layer ?? [];

    // anthropogenic and rooted are tri-state (ja/nee/onbekend), kept as text
    const firstLayer = layers[0];
    expect(firstLayer.anthropogenic).toBe('onbekend');
    expect(firstLayer.rooted).toBe('onbekend');
    expect(firstLayer.soil?.organicMatterContentClassNEN5104?.code).toBe('zwakHumeus');
    expect(firstLayer.soil?.gravelContentClass?.code).toBe('zwakGrindig');
    expect(firstLayer.soil?.carbonateContentClass?.code).toBe('onbekend');

    const secondLayer = layers[1];
    expect(secondLayer.soil?.soilNameNEN5104?.code).toBe('leemNietGespecificeerd');
  });

  it('should extract BHRG metadata', () => {
    const xml = fixtures.bhrG.BHR000000398575();
    const bhrg = parser.parseBHRG(xml);

    expect(bhrg.boreholeSampleDescription?.descriptionProcedure?.code).toBe('NEN5104plusOnbekend');
    expect(bhrg.boring?.finalDepthBoring).toEqual({ value: 1.5, uom: 'm' });
    expect(bhrg.boring?.finalDepthSampling).toBeNull();
    expect(bhrg.boring?.rockReached).toBe(false);
    expect(bhrg.boring?.boreholeCompleted).toBe('onbekend');
  });

  it('should extract location data', () => {
    const xml = fixtures.bhrG.BHR000000398575();
    const bhrg = parser.parseBHRG(xml);

    assertValidLocation(bhrg.deliveredLocation?.location ?? null);
    expect(bhrg.deliveredLocation?.location?.x).toBe(177740.41);
    expect(bhrg.deliveredLocation?.location?.y).toBe(313688.12);
    expect(bhrg.deliveredLocation?.location?.epsg).toBe('EPSG:28992');

    assertValidLocation(bhrg.standardizedLocation?.location ?? null);
    expect(bhrg.standardizedLocation?.location?.x).toBe(50.812623866);
    expect(bhrg.standardizedLocation?.location?.y).toBe(5.709832454);
    expect(bhrg.standardizedLocation?.location?.epsg).toBe('EPSG:4258');
  });

  it('should extract vertical position data', () => {
    const xml = fixtures.bhrG.BHR000000398575();
    const bhrg = parser.parseBHRG(xml);

    expect(bhrg.deliveredVerticalPosition?.offset).toEqual({ value: 48.72, uom: 'm' });
    expect(bhrg.deliveredVerticalPosition?.verticalDatum?.code).toBe('NAP');
    expect(bhrg.deliveredVerticalPosition?.localVerticalReferencePoint?.code).toBe('maaiveld');
  });

  it('should extract research report date', () => {
    const xml = fixtures.bhrG.BHR000000398575();
    const bhrg = parser.parseBHRG(xml);

    expect(bhrg.researchReportDate).toBe('2012-11-12');
  });

  it('should extract boundary determination methods', () => {
    const xml = fixtures.bhrG.BHR000000398575();
    const bhrg = parser.parseBHRG(xml);

    const layers = bhrg.boreholeSampleDescription?.descriptiveBoreholeLog?.[0]?.layer ?? [];
    expect(layers.length).toBeGreaterThan(0);

    const firstLayer = layers[0];
    // These are coded values from urn:bro:bhrg:BoundaryPositioningMethod
    expect(firstLayer.upperBoundaryDetermination?.code).toBe('waargenomen');
    expect(firstLayer.lowerBoundaryDetermination?.code).toBe('onbekend');

    const secondLayer = layers[1];
    expect(secondLayer.lowerBoundaryDetermination?.code).toBe('voorbepaald');
  });

  // === Interval Arrays Tests ===

  it('should extract bored intervals', () => {
    const xml = fixtures.bhrG.BHR000000398575();
    const bhrg = parser.parseBHRG(xml);

    expect(bhrg.boring?.boredInterval).toBeDefined();
    expect(bhrg.boring!.boredInterval.length).toBeGreaterThan(0);

    const firstInterval = bhrg.boring!.boredInterval[0];
    expect(firstInterval.beginDepth?.value).toBeTypeOf('number');
    expect(firstInterval.endDepth?.value).toBeTypeOf('number');
    expect(firstInterval.boringTechnique).toBeTruthy();
  });

  it('should extract sampled intervals', () => {
    const xml = fixtures.bhrG.BHR000000398575();
    const bhrg = parser.parseBHRG(xml);

    expect(bhrg.boring?.sampledInterval).toBeDefined();
    expect(bhrg.boring!.sampledInterval.length).toBeGreaterThan(0);

    const firstInterval = bhrg.boring!.sampledInterval[0];
    expect(firstInterval.beginDepth?.value).toBeTypeOf('number');
    expect(firstInterval.endDepth?.value).toBeTypeOf('number');
  });

  it('should extract registration history', () => {
    const xml = fixtures.bhrG.BHR000000398575();
    const bhrg = parser.parseBHRG(xml);

    expect(bhrg.registrationHistory).toBeDefined();
    expect(typeof bhrg.registrationHistory!.objectRegistrationTime).toBe('string');
    expect(bhrg.registrationHistory!.registrationStatus).toBeTruthy();
    expect(bhrg.registrationHistory!.corrected).toBeTypeOf('boolean');
  });

  it('should extract report history', () => {
    const xml = fixtures.bhrG.BHR000000398575();
    const bhrg = parser.parseBHRG(xml);

    expect(bhrg.reportHistory).toBeDefined();
    // BHR-G uses event-based structure
    expect(bhrg.reportHistory!.event).toBeDefined();
    expect(bhrg.reportHistory!.event.length).toBeGreaterThan(0);
  });

  it('should extract top-level metadata fields', () => {
    const xml = fixtures.bhrG.BHR000000398575();
    const bhrg = parser.parseBHRG(xml);

    expect(bhrg.deliveryContext).toBeTruthy();
    expect(bhrg.surveyPurpose).toBeTruthy();
    expect(bhrg.discipline).toBeTruthy();
    expect(bhrg.nitgCode).toBeTruthy(); // BHR-G has legacy NITG code
  });
});
