/**
 * Runtime adapter using @xmldom/xmldom and xpath, for every runtime without a
 * native DOM: Node.js, Cloudflare Workers, Deno.
 *
 * Uses @xmldom/xmldom for XML parsing and the pure-JS `xpath` package (XPath 1.0)
 * for XPath evaluation. XPath 1.0 is sufficient by construction: the browser
 * adapter evaluates the same schema queries with the native `document.evaluate()`,
 * which only supports XPath 1.0, so no schema query can require more.
 */

import { DOMParser } from "@xmldom/xmldom";
// `xpath` is CommonJS: Node gives its functions only on the default export.
import xpath from "xpath";
import type { XMLAdapter } from "../types/index.js";
import { malformedXML, xpathFailed } from "./errors.js";

/** The `xpath` package resolves namespaces through `lookupNamespaceURI`. */
function wrapResolver(
  namespaceResolver: (prefix: string | null) => string | null,
): XPathNSResolver {
  return { lookupNamespaceURI: namespaceResolver };
}

export class XmldomXMLAdapter implements XMLAdapter {
  /** xmldom reports a recoverable error and goes on; here every error refuses the document. */
  parseXML(xmlText: string): Document {
    let first: string | undefined;
    const parser = new DOMParser({
      onError: (level, message) => {
        // Warnings are ignored; a fatal error throws by itself.
        if (level === "error") {
          first ??= message;
          throw new Error(message);
        }
      },
    });
    try {
      // @xmldom/xmldom ships its own Document type; structurally compatible for our XPath usage
      return parser.parseFromString(xmlText, "text/xml") as unknown as Document;
    } catch (error) {
      const message = first ?? (error instanceof Error ? error.message : String(error));
      const locator = (error as { locator?: { lineNumber?: number; columnNumber?: number } })
        .locator;
      throw malformedXML(
        message,
        locator?.lineNumber === undefined
          ? undefined
          : { line: locator.lineNumber, column: locator.columnNumber ?? 0 },
      );
    }
  }

  evaluateXPath(
    doc: Document | Node,
    query: string,
    namespaceResolver: (prefix: string | null) => string | null,
  ): Node | null {
    try {
      const result = xpath.selectWithResolver(query, doc, wrapResolver(namespaceResolver), true);
      return xpath.isNodeLike(result) ? result : null;
    } catch (error) {
      throw xpathFailed(error, query);
    }
  }

  evaluateXPathAll(
    doc: Document | Node,
    query: string,
    namespaceResolver: (prefix: string | null) => string | null,
  ): Array<Node> {
    try {
      const result = xpath.selectWithResolver(query, doc, wrapResolver(namespaceResolver), false);
      return xpath.isArrayOfNodes(result) ? result : [];
    } catch (error) {
      throw xpathFailed(error, query);
    }
  }
}

let shared: XmldomXMLAdapter | undefined;

/** The adapter of `xmldom.ts`'s parse functions, made on first use. */
export function adapter(): XMLAdapter {
  return (shared ??= new XmldomXMLAdapter());
}
