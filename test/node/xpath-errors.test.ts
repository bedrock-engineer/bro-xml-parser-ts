import { describe, it, expect, vi } from "vitest";
import { XmldomXMLAdapter } from "@/adapters/xmldom-adapter";

describe("the xmldom adapter", () => {
  const adapter = new XmldomXMLAdapter();
  const doc = adapter.parseXML('<a xmlns="urn:x"><b>1</b></a>');
  const resolver = (prefix: string | null) => (prefix === "x" ? "urn:x" : null);

  it("returns nothing for a query that matches nothing", () => {
    expect(adapter.evaluateXPath(doc, "//x:none", resolver)).toBeNull();
    expect(adapter.evaluateXPathAll(doc, "//x:none", resolver)).toEqual([]);
  });

  it("throws, with the query, when it cannot evaluate one, and logs nothing", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      // A prefix the resolver does not know.
      expect(() => adapter.evaluateXPath(doc, "//y:b", resolver)).toThrow(
        /XPath evaluation failed: .*\(query: \/\/y:b\)/,
      );
      expect(() => adapter.evaluateXPathAll(doc, "//y:b", resolver)).toThrow(
        /XPath evaluation failed/,
      );
      // Not an expression at all.
      expect(() => adapter.evaluateXPathAll(doc, "//x:b[", resolver)).toThrow(
        /XPath evaluation failed/,
      );
      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });
});
