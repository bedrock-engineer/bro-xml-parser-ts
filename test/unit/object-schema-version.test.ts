import { describe, it, expect } from "vitest";
import { detectAndValidateVersion, detectSchema } from "@/object-schema/version";
import { SCHEMAS, SUPPORTED_VERSIONS } from "@/parser";
import { CPT_SCHEMA } from "@/object-schema/generated/cpt";
import { BHRG_SCHEMA } from "@/object-schema/generated/bhrg";
import { BROParseError } from "@/types";

function createMockDocument(namespace: string | null): Document {
  return { documentElement: { namespaceURI: namespace } } as unknown as Document;
}

describe("detectAndValidateVersion", () => {
  it.each(SCHEMAS.map((schema) => [schema.broType, schema] as const))(
    "accepts the namespace of the %s object schema without a warning",
    (_type, schema) => {
      const result = detectAndValidateVersion(createMockDocument(schema.namespace), schema);
      expect(result.namespace).toBe(schema.namespace);
      expect(result.warnings).toHaveLength(0);
    },
  );

  it("reads another minor version of the same major, with a warning naming both", () => {
    const doc = createMockDocument("http://www.broservices.nl/xsd/dscpt/1.0");
    const result = detectAndValidateVersion(doc, CPT_SCHEMA);
    expect(result.version).toBe("1.0");
    expect(result.warnings).toEqual([
      "Schema version 1.0 of CPT is read with version 1.1, as they share major version 1. " +
        "Some fields may be missing or have different formats.",
    ]);
  });

  it("accepts https:// for http://", () => {
    const doc = createMockDocument("https://www.broservices.nl/xsd/dscpt/1.1");
    expect(detectAndValidateVersion(doc, CPT_SCHEMA).warnings).toHaveLength(0);
  });

  it("accepts a bare-major namespace with no warning", () => {
    // Several BRO REST services give the whole-major form, `.../dsbhrg/3`.
    const doc = createMockDocument("http://www.broservices.nl/xsd/dscpt/1");
    const result = detectAndValidateVersion(doc, CPT_SCHEMA);
    expect(result.version).toBe("1");
    expect(result.warnings).toHaveLength(0);
  });

  it("reads every minor of the major with a bare-major schema, such as BHR-G 3", () => {
    const doc = createMockDocument("http://www.broservices.nl/xsd/dsbhrg/3.1");
    const result = detectAndValidateVersion(doc, BHRG_SCHEMA);
    expect(result.version).toBe("3.1");
    expect(result.warnings).toHaveLength(0);
  });

  it("refuses another major version, bare or not", () => {
    for (const namespace of [
      "http://www.broservices.nl/xsd/dscpt/2",
      "http://www.broservices.nl/xsd/dscpt/2.0",
    ]) {
      expect(() => detectAndValidateVersion(createMockDocument(namespace), CPT_SCHEMA)).toThrow(
        /Incompatible schema major version/,
      );
    }
  });

  it("refuses a document of another type, known or not, with one error naming its namespace", () => {
    for (const namespace of [
      SUPPORTED_VERSIONS["BHR-GT"].namespace,
      "http://example.com/unknown/schema",
    ]) {
      expect(() => detectAndValidateVersion(createMockDocument(namespace), CPT_SCHEMA)).toThrow(
        expect.objectContaining({
          code: "WRONG_BRO_TYPE",
          message: `Not a CPT document: its namespace is ${namespace}`,
        }),
      );
    }
  });

  it("refuses a document without a namespace", () => {
    expect(() => detectAndValidateVersion(createMockDocument(null), CPT_SCHEMA)).toThrow(
      expect.objectContaining({ code: "MISSING_NAMESPACE" }),
    );
  });

  it("gives the versions in the error details", () => {
    try {
      detectAndValidateVersion(
        createMockDocument("http://www.broservices.nl/xsd/dscpt/2.0"),
        CPT_SCHEMA,
      );
      expect.fail("Should have thrown");
    } catch (error) {
      expect(error).toBeInstanceOf(BROParseError);
      if (error instanceof BROParseError) {
        expect(error.code).toBe("INCOMPATIBLE_VERSION");
        expect(error.details.detectedVersion).toBe("2.0");
        expect(error.details.supportedVersion).toBe("1.1");
      }
    }
  });
});

describe("detectSchema", () => {
  it("finds the schema of a document by the family of its namespace", () => {
    expect(
      detectSchema(createMockDocument("http://www.broservices.nl/xsd/dsbhrg/3.1"), SCHEMAS)
        ?.broType,
    ).toBe("BHR-G");
    expect(
      detectSchema(createMockDocument("http://www.broservices.nl/xsd/dsbhr-gt/2.0"), SCHEMAS)
        ?.broType,
    ).toBe("BHR-GT");
    expect(detectSchema(createMockDocument("http://example.com/x/1.0"), SCHEMAS)).toBeNull();
  });

  it("refuses a document without a namespace", () => {
    expect(() => detectSchema(createMockDocument(null), SCHEMAS)).toThrow(
      expect.objectContaining({ code: "MISSING_NAMESPACE" }),
    );
  });
});
