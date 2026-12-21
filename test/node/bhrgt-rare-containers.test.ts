import { describe, it, expect } from 'vitest';
import { parseBHRGT } from '@/xmldom';
import { readDocument } from '@test/helpers/documents';

/**
 * Containers of the BHR-GT analysis that no test document has. They are injected
 * into a real document, built from the dsbhr-gt/2.1 XSD, and parsed from there.
 */
describe('BHR-GT analysis containers that no test document has', () => {
  it('parses madeSpecimenForHorizontalDeformation, investigatedMaterial and analysisOperator', () => {
    const xml = readDocument('bhrgt', 'BHR000000339288')
      .replace(
        '<bhrgtcom:consolidationStageAtHorizontalDeformation>',
        '<bhrgtcom:madeSpecimenForHorizontalDeformation>' +
          '<bhrgtcom:makingMethod codeSpace="urn:bro:bhrgt:MakingMethod">samenstellenStampenVochtig</bhrgtcom:makingMethod>' +
          '<bhrgtcom:waterContent uom="%">24.5</bhrgtcom:waterContent>' +
          '<bhrgtcom:volumetricMassDensity uom="g/cm3">1.85</bhrgtcom:volumetricMassDensity>' +
          '</bhrgtcom:madeSpecimenForHorizontalDeformation>' +
          '<bhrgtcom:consolidationStageAtHorizontalDeformation>',
      )
      .replace(
        '<bhrgtcom:described>nee</bhrgtcom:described>',
        '<bhrgtcom:described>nee</bhrgtcom:described>' +
          '<bhrgtcom:investigatedMaterial>' +
          '<bhrgtcom:geotechnicalSoilName codeSpace="urn:bro:bhrgt:GeotechnicalSoilName">zwakZandigeKlei</bhrgtcom:geotechnicalSoilName>' +
          '<bhrgtcom:colour codeSpace="urn:bro:bhrgt:Colour">bruinGrijs</bhrgtcom:colour>' +
          '</bhrgtcom:investigatedMaterial>',
      )
      .replace(
        '</bhrgtcom:analysisProcedure>',
        '</bhrgtcom:analysisProcedure>' +
          '<bhrgtcom:analysisOperator>' +
          '<brocom:chamberOfCommerceNumber>12345678</brocom:chamberOfCommerceNumber>' +
          '</bhrgtcom:analysisOperator>',
      );

    const bore = parseBHRGT(xml);
    expect(bore.meta.warnings).toEqual([]);
    const analysis = bore.boreholeSampleAnalysis!;
    expect(analysis.analysisOperator?.chamberOfCommerceNumber).toBe('12345678');

    const interval = analysis.investigatedInterval.find((i) => i.investigatedMaterial);
    expect(interval?.investigatedMaterial?.geotechnicalSoilName?.code).toBe('zwakZandigeKlei');
    expect(interval?.investigatedMaterial?.colour?.code).toBe('bruinGrijs');

    const made = analysis.investigatedInterval
      .map((i) => i.shearStressChangeDuringHorizontalDeformationDetermination)
      .find((d) => d?.madeSpecimenForHorizontalDeformation)?.madeSpecimenForHorizontalDeformation;
    expect(made).toEqual({
      makingMethod: { code: 'samenstellenStampenVochtig', codeSpace: 'urn:bro:bhrgt:MakingMethod' },
      waterContent: 24.5,
      volumetricMassDensity: 1.85,
    });
  });
});
