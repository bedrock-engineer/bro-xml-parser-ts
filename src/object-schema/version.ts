/**
 * Which BRO type and version a document is, from the namespace of its dispatch
 * document and the {@link ObjectSchema}s the library has. Nothing here is per type:
 * each schema says which namespace it reads.
 *
 * - The type is the schema whose namespace has the same family as the document's
 *   (the namespace without its version; see {@link namespaceFamily}).
 * - A document with another major version than the schema is refused.
 * - One with another minor version is read, with a warning. A bare major
 *   (`.../dsbhrg/3`), which several BRO services give, stands for the whole major.
 */

import { BROParseError } from "../types/index.js";
import { namespaceFamily } from "../namespaces.js";
import type { ObjectSchema } from "./schema.js";

/** The version of a document, and what to warn about. */
export interface VersionDetectionResult {
  /** The version in the document's namespace: `1.1`, or a bare major such as `3`. */
  version: string;
  namespace: string;
  warnings: Array<string>;
}

/** The version at the end of a namespace: `.../dscpt/1.1` → `1.1`, `.../dsbhrg/3` → `3`. */
function versionOf(namespace: string): string | null {
  return /\/(\d+(?:\.\d+)?)$/.exec(namespace)?.[1] ?? null;
}

/** The namespace of the document's dispatch document. */
export function documentNamespace(doc: Document): string {
  const namespace = doc.documentElement.namespaceURI;
  if (!namespace) {
    throw new BROParseError("No namespace found in the BRO-XML document", {
      code: "MISSING_NAMESPACE",
      hint: "BRO-XML documents declare the namespace of their BRO type",
    });
  }
  return namespace;
}

/**
 * The schema of a document's BRO type, among `schemas`; `null` for a document of another kind.
 *
 * @throws {BROParseError} `MISSING_NAMESPACE`
 */
export function detectSchema<S extends ObjectSchema>(
  doc: Document,
  schemas: ReadonlyArray<S>,
): S | null {
  const family = namespaceFamily(documentNamespace(doc));
  return schemas.find((schema) => namespaceFamily(schema.namespace) === family) ?? null;
}

/**
 * Check that the document is of the schema's BRO type and of a version it reads.
 *
 * @throws {BROParseError} `MISSING_NAMESPACE`, `WRONG_BRO_TYPE` or
 *   `INCOMPATIBLE_VERSION`
 */
export function detectAndValidateVersion(
  doc: Document,
  schema: ObjectSchema,
): VersionDetectionResult {
  const namespace = documentNamespace(doc);
  const type = schema.broType;
  if (namespaceFamily(namespace) !== namespaceFamily(schema.namespace)) {
    throw new BROParseError(`Not a ${type} document: its namespace is ${namespace}`, {
      code: "WRONG_BRO_TYPE",
      expected: type,
      namespace,
      hint: `A ${type} document has namespace ${schema.namespace}.`,
    });
  }

  const version = versionOf(namespace) ?? "unknown";
  const supported = versionOf(schema.namespace) ?? "unknown";
  const [major] = version.split(".");
  const [supportedMajor] = supported.split(".");
  if (major !== supportedMajor) {
    throw new BROParseError(`Incompatible schema major version: ${version}`, {
      code: "INCOMPATIBLE_VERSION",
      namespace,
      detectedVersion: version,
      supportedVersion: supported,
      hint:
        `This library reads ${type} schema major version ${supportedMajor} (${supported}). ` +
        `The provided document uses major version ${major}.`,
    });
  }
  const warnings =
    version.includes(".") && supported.includes(".") && version !== supported
      ? [
          `Schema version ${version} of ${type} is read with version ${supported}, as they share ` +
            `major version ${major}. Some fields may be missing or have different formats.`,
        ]
      : [];
  return { version, namespace, warnings };
}
