/**
 * Browser runtime adapter using native DOM APIs
 *
 * Uses DOMParser for XML parsing and native XPath evaluation.
 */

import type { XMLAdapter } from "../types/index.js";
import { malformedXML, xpathFailed } from "./errors.js";

class BrowserXMLAdapter implements XMLAdapter {
  private parser: DOMParser;

  constructor() {
    this.parser = new DOMParser();
  }

  parseXML(xmlText: string): Document {
    const doc = this.parser.parseFromString(xmlText, "text/xml");

    const parserError = doc.querySelector("parsererror");
    if (parserError) {
      throw malformedXML(parserError.textContent.trim());
    }

    return doc;
  }

  evaluateXPath(
    doc: Document | Node,
    query: string,
    namespaceResolver: (prefix: string | null) => string | null,
  ): Node | null {
    try {
      // Get the Document object (needed for .evaluate() method)
      // If we received a Document, use it directly
      // If we received a Node, get its ownerDocument
      const document = doc.nodeType === 9 ? (doc as Document) : (doc as Node).ownerDocument;

      if (!document) {
        throw new Error("Cannot evaluate XPath: node has no ownerDocument");
      }

      const result = document.evaluate(
        query,
        doc, // Use original doc/node as context
        namespaceResolver,
        XPathResult.FIRST_ORDERED_NODE_TYPE,
        null,
      );

      return result.singleNodeValue;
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
      // Get the Document object (needed for .evaluate() method)
      const document = doc.nodeType === 9 ? (doc as Document) : (doc as Node).ownerDocument;

      if (!document) {
        throw new Error("Cannot evaluate XPath: node has no ownerDocument");
      }

      const result = document.evaluate(
        query,
        doc, // Use original doc/node as context
        namespaceResolver,
        XPathResult.ORDERED_NODE_SNAPSHOT_TYPE,
        null,
      );

      const nodes: Array<Node> = [];
      for (let i = 0; i < result.snapshotLength; i++) {
        const node = result.snapshotItem(i);
        if (node) {
          nodes.push(node);
        }
      }

      return nodes;
    } catch (error) {
      throw xpathFailed(error, query);
    }
  }
}

let shared: BrowserXMLAdapter | undefined;

/** The adapter of `browser.ts`'s parse functions, made on first use. */
export function adapter(): XMLAdapter {
  return (shared ??= new BrowserXMLAdapter());
}
