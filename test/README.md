# Tests

The parser is tested mainly by conformance: each real BRO document in
`test/conformance/<type>/` is parsed, and the whole object must equal what
bedrock-parsers gives for it (`<document>.expected.json`) and validate against the
type's object schema. `scripts/sync-object-schemas.ts` copies the documents, their
expected output and the object schemas from bedrock-parsers; documents that add no
XML path the others lack are left out of the copy. The same documents are parsed with
each XML adapter: with the xmldom adapter in `conformance/`, and with the browser
adapter in real Chromium in `browser/conformance.test.ts`.

Other tests cover what a comparison of whole objects cannot. `unit/` has version
detection, the value decoders, namespaces, colours, code labels, and type-level checks
that run under `vitest --typecheck`. `node/` has the `select` mask and the parse functions,
XPath and input errors, and analysis containers that no real document has, which are
injected into one that does. Tests that read a real document read it through
`helpers/documents.ts`; `fixtures/invalid/` holds the one document that is not real.

```bash
npm test                 # everything
npm run test:unit
npm run test:node        # includes conformance
npm run test:browser     # needs Playwright's Chromium: npx playwright install chromium-headless-shell
npm run typecheck
```

A field the parser reads wrongly shows up as a conformance failure, so a new field
needs no test of its own. When the parser and bedrock-parsers disagree, the fix
belongs in whichever of the two is wrong; bedrock-parsers then gives new expected
output, and a sync brings it here.
