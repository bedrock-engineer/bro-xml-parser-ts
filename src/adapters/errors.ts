import { BROParseError } from "../types/index.js";

/**
 * An XPath engine returns nothing for a query that matches nothing; it throws only
 * when it cannot evaluate the query. That is an error in the library or its
 * schema, not in the document, with the query it was for.
 */
export function xpathFailed(error: unknown, query: string): Error {
  const message = error instanceof Error ? error.message : String(error);
  return new Error(`XPath evaluation failed: ${message} (query: ${query})`, { cause: error });
}

/** A document that is not well-formed XML. */
export function malformedXML(
  message: string,
  position?: { line: number; column: number },
): BROParseError {
  const where = position ? ` (line ${position.line}, column ${position.column})` : "";
  return new BROParseError(`Malformed XML: ${message}${where}`, {
    code: "MALFORMED_XML",
    ...position,
  });
}
