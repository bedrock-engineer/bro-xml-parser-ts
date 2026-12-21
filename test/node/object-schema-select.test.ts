import { describe, it, expect, expectTypeOf } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { parseCPT, parseGMW } from "@/xmldom";
import type { GMWObject } from "@/object-schema/generated/gmw";
import type { Coded, Location } from "@/object-schema/values";

const document = (type: string, name: string) =>
  readFileSync(join(__dirname, "../conformance", type, `${name}.xml`), "utf-8");

describe("select: reading only the fields a mask selects", () => {
  it("reads the selected fields, typed and valued as in the whole entry", () => {
    const xml = document("cpt", "CPT000000099543");
    const {
      broType: _broType,
      meta,
      ...object
    } = parseCPT(xml, {
      select: {
        broId: true,
        deliveredLocation: { location: true },
        additionalInvestigation: { groundwaterLevel: true },
        conePenetrometerSurvey: { qualityClass: true, trajectory: { finalDepth: true } },
      },
    });

    expectTypeOf(object).toEqualTypeOf<{
      broId: string;
      deliveredLocation: { location: Location };
      additionalInvestigation: { groundwaterLevel: number | null } | null;
      conePenetrometerSurvey: { qualityClass: Coded; trajectory: { finalDepth: number } };
    }>();

    const whole = parseCPT(xml);
    expect(object).toEqual({
      broId: whole.broId,
      deliveredLocation: { location: whole.deliveredLocation.location },
      additionalInvestigation: whole.additionalInvestigation && {
        groundwaterLevel: whole.additionalInvestigation.groundwaterLevel,
      },
      conePenetrometerSurvey: {
        qualityClass: whole.conePenetrometerSurvey.qualityClass,
        trajectory: { finalDepth: whole.conePenetrometerSurvey.trajectory.finalDepth },
      },
    });
    expect(meta.warnings).toEqual([]);
  });

  it("selects fields of every item of an array, and columns of CSV rows", () => {
    const xml = document("gmw", "GMW-synthetic-geoohm");
    const object = parseGMW(xml, {
      select: {
        monitoringTube: { tubeNumber: true, screen: { screenLength: true }, geoOhmCable: true },
      },
    });
    expectTypeOf(object.monitoringTube).toEqualTypeOf<
      Array<{
        tubeNumber: number;
        screen: { screenLength: number | null };
        geoOhmCable: GMWObject["monitoringTube"][number]["geoOhmCable"];
      }>
    >();
    const whole = parseGMW(xml);
    expect(object.monitoringTube).toEqual(
      whole.monitoringTube.map((t) => ({
        tubeNumber: t.tubeNumber,
        screen: { screenLength: t.screen.screenLength },
        geoOhmCable: t.geoOhmCable,
      })),
    );

    const rows = parseCPT(document("cpt", "CPT000000179849"), {
      select: {
        conePenetrometerSurvey: {
          conePenetrationTest: { cptResult: { depth: true, coneResistance: true } },
        },
      },
    }).conePenetrometerSurvey.conePenetrationTest.cptResult;
    expectTypeOf(rows).toEqualTypeOf<
      Array<{ depth: number | null; coneResistance: number | null }>
    >();
    expect(Object.keys(rows[0] ?? {})).toEqual(["depth", "coneResistance"]);
  });

  it("refuses a file without a selected required value, and says what it could not read", () => {
    const xml = document("cpt", "CPT000000099543");
    const broken = xml.replace(/(<(\w+):finalDepth uom=")m(")/, "$1cm$3");
    expect(() =>
      parseCPT(broken, {
        select: { conePenetrometerSurvey: { trajectory: { finalDepth: true } } },
      }),
    ).toThrow("Required value missing: conePenetrometerSurvey/trajectory/finalDepth");
    // What is not selected is not read, so it is no reason to refuse the file.
    expect(parseCPT(broken, { select: { broId: true } })).toMatchObject({
      broId: "CPT000000099543",
    });
  });

  it("checks the mask against the type", () => {
    const xml = document("cpt", "CPT000000099543");
    // @ts-expect-error -- a field the entry does not have
    expect(() => parseCPT(xml, { select: { broID: true } })).toThrow(
      "select: broID is not a field",
    );
    expect(() =>
      // @ts-expect-error -- a code is read whole
      parseCPT(xml, { select: { cptStandard: { code: true } } }),
    ).toThrow("select: cptStandard is read whole");
    expect(() =>
      parseCPT(xml, {
        // @ts-expect-error -- a misspelled field deeper down
        select: { conePenetrometerSurvey: { trajectory: { finalDept: true } } },
      }),
    ).toThrow("select: conePenetrometerSurvey.trajectory.finalDept is not a field");
  });
});

describe("the parse functions", () => {
  it("return the selected fields with broType and meta", () => {
    const result = parseCPT(document("cpt", "CPT000000099543"), {
      select: { broId: true, conePenetrometerSurvey: { trajectory: { finalDepth: true } } },
    });
    expectTypeOf(result.conePenetrometerSurvey.trajectory.finalDepth).toEqualTypeOf<number>();
    expectTypeOf(result.broType).toEqualTypeOf<"CPT">();
    expect(result).toMatchObject({
      broType: "CPT",
      broId: "CPT000000099543",
      conePenetrometerSurvey: { trajectory: { finalDepth: 7.439 } },
    });
    expect(Object.keys(result).sort()).toEqual([
      "broId",
      "broType",
      "conePenetrometerSurvey",
      "meta",
    ]);
    expect(result.meta.warnings).toEqual([]);
  });

  it("refuse a document of another BRO type", () => {
    expect(() => parseCPT(document("gmw", "GMW000000048066"))).toThrow(/Not a CPT document/);
  });
});

describe("version warnings", () => {
  it("are in meta.warnings, and nothing is logged", async () => {
    const { vi } = await import("vitest");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      // A CPT of version 1.0, which the 1.1 schema reads with a warning.
      const xml = document("cpt", "CPT000000099543").replaceAll("xsd/dscpt/1.1", "xsd/dscpt/1.0");
      const cpt = parseCPT(xml);
      expect(cpt.meta.schemaVersion).toBe("1.0");
      expect(cpt.meta.warnings).toEqual([
        "Schema version 1.0 of CPT is read with version 1.1, as they share major version 1. " +
          "Some fields may be missing or have different formats.",
      ]);
      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });
});
