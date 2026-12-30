# @bedrock-engineer/bro-xml-parser

> **Pre-1.0:** This library is under active development. Minor versions may include breaking changes.

TypeScript parser library for Dutch [Basisregistratie Ondergrond](https://basisregistratieondergrond.nl/) (BRO) XML data, focussing on geotechnical and geological data.

The [BRO contains many BRO types](https://basisregistratieondergrond.nl/inhoud-bro/registratieobjecten/). This library currently only covers five:

1. **CPT** (Cone Penetration Test)
2. **BHR-GT** (Geotechnical Borehole)
3. **BHR-G** (Geological Borehole)
4. **GMW** (Groundwater Monitoring Well) 
5. **GLD** (Groundwater Level)

Support for more BRO types is desired but not our curent focus. PRs are welcome.

**Live demo:** [bro.bedrock.engineer](https://bro.bedrock.engineer/) ([source](https://github.com/bedrock-engineer/bro-xml-app))

## Why the web?

Geoscience and hydrology tooling leans heavily on Python. While Python and its scientific and geospatial ecosystem is unmatched for analysis and calculation, it is not the most suitable platform for displaying the contents of BRO/XML and being able to distribute that. Here, the web is unbeatable and the web's language is JavaScript. 

Why TypeScript, then? Mostly a quality-of-life choice for developers. The BRO/XML schema is encoded as types so the shape of every parsed object is known while you write it.
This gives useful autocompletion and lets the compiler catch mistakes before. It makes the parser pleasant to build on.

## Installation

No dependencies in the browser.

```bash
npm install @bedrock-engineer/bro-xml-parser
```

On Node.js, Cloudflare Workers and Deno, install two extra dependencies:

```
npm install @xmldom/xmldom xpath
```

## Usage

```typescript
import { parse, parseCPT, parseBHRGT } from "@bedrock-engineer/bro-xml-parser";

// Any BRO type, detected from the document's namespace
const data = parse(xmlText);
console.log(data.broType); // "CPT" | "BHR-GT" | "BHR-G" | "GMW" | "GLD"

// Or one BRO type: parseCPT, parseBHRGT, parseBHRG, parseGMW, parseGLD
const cpt = parseCPT(xmlText);
const borehole = parseBHRGT(xmlText);
```

The same import works everywhere. In a browser the parser reads with the native
DOM; on Node.js, Cloudflare Workers and Deno it reads with `@xmldom/xmldom` and
`xpath`, which you install there. The package's export conditions make that
choice (`workerd`, `deno` and `node` before `browser`), so nothing is configured.
To choose yourself, import `@bedrock-engineer/bro-xml-parser/browser` or `/xmldom`:
a Web Worker, for one, is built with the `browser` condition but has no
`DOMParser`, so it needs `/xmldom`.

### Where the types come from

Every type is read from the **object schemas** of
[bedrock-parsers](https://github.com/bedrock-engineer/bedrock-parsers), which it
generates from BRO's XSDs. Its Python parser follows the same rules, and gives
the same output. Each type has an interface generated from its schema, named
after the XSD type: `CPTObject`, `GMWObject`, `BHRGTObject`, `BHRGObject` and
`GLDObject`, and the ones inside them under `CPT`, `GMW`, `BHRGT`, `BHRG` and `GLD`
(`CPT.DeliveredLocation`, `GMW.MonitoringTube`, `BHRGT.Layer`, `GLD.MeasureTVP`). Field names are
BRO's own. A field is `| null` only when BRO allows it to be missing; a file
without a value BRO requires is refused with a `BROParseError` that names it.

### Units

A number whose unit BRO fixes is a plain number in that unit, and `CPT_UNITS`,
`GMW_UNITS`, `BHRGT_UNITS`, `BHRG_UNITS` and `GLD_UNITS` give that unit, in the shape
of the data: an object's fields by name, an array's items in place of the array, a
CSV block's columns by name.

```typescript
import { parseCPT, CPT_UNITS } from "@bedrock-engineer/bro-xml-parser";

const cone = parseCPT(xmlText).conePenetrometerSurvey.conePenetrometer;
cone.coneDiameter; // 44
CPT_UNITS.conePenetrometerSurvey.conePenetrometer.coneDiameter; // "mm"
```

A number in another unit than the one BRO fixes gives a warning and `null`, so a
number is never in another unit than its field says. A number whose unit BRO does
not fix is a `Measure`, `{ value, uom }`, with the unit the file gives.

### Coded values

Fields that carry a BRO code (quality class, soil name, method, …) parse to a
`Coded` object — the `code` plus the `codeSpace` domain the XML declares:

```typescript
cpt.conePenetrometerSurvey.qualityClass;
// { code: "klasse2", codeSpace: "urn:bro:cpt:QualityClass" }
```

Keeping the `codeSpace` from the instance is what lets [`describe`](#reference-codes)
resolve the human-readable text without ever guessing the domain.

### Warnings

`meta.warnings` lists what could not be read, and where, such as
`Number with unit "cm" instead of "m": "35.029" at conePenetrometerSurvey/trajectory/finalDepth`.
For the types read from an object schema it also lists text in the document that
the schema does not read.

## Reading only some fields

Pass `select` to read only the fields you need: the rest of the document is
not read at all, which is much faster for large documents. The mask has the
shape of the type, so it autocompletes, and a misspelled field is a type error.
`true` takes a field whole; an object takes some of its fields (of each item,
for an array):

```typescript
const cpt = parseCPT(xmlText, {
  select: {
    broId: true,
    deliveredLocation: { location: true },
    conePenetrometerSurvey: { qualityClass: true, trajectory: { finalDepth: true } },
  },
});
cpt.conePenetrometerSurvey.trajectory.finalDepth; // number — typed from the selection
```

To keep a mask in a constant, write it with `satisfies Mask<CPTObject>`. To give
the fields other names or flatten them, map the result in plain TypeScript.

## Only the types you read

Each parse function is its own export, and a bundler keeps only the object schemas
of those you import; `parse` needs all five, as it detects the BRO type. Gzipped:

| Imported | Browser | Node.js, Workers, Deno (with xmldom and xpath) |
|---|---|---|
| `parse` | 24 kB | 72 kB |
| `parseCPT`, `parseBHRGT` | 15 kB | 62 kB |
| `parseCPT` | 8 kB | 56 kB |

## Soil colours

The colours BRO uses for soil names are in their own entry point,
`@bedrock-engineer/bro-xml-parser/colors` (`getSoilColor`, `BRO_SOIL_COLORS`, …).

## API

| Method                            | Returns     | Description                |
| --------------------------------- | ----------- | -------------------------- |
| `parse(xml)`                      | `BROData`   | Auto-detect type and parse |
| `parseCPT(xml)`                   | `CPTData`   | Parse CPT file             |
| `parseBHRGT(xml)`                 | `BHRGTData` | Parse BHR-GT file          |
| `parseBHRG(xml)`                  | `BHRGData`  | Parse BHR-G file           |
| `parseGMW(xml)`                   | `GMWData`   | Parse GMW file             |
| `parseGLD(xml)`                   | `GLDData`   | Parse GLD file             |
| Each `parse*` method with `(xml, { select })` | the selected fields | Parse only some fields |

The full API reference is at [bedrock.engineer/docs/bro-xml-parser](https://bedrock.engineer/docs/bro-xml-parser/getting-started/).

## Supported Schemas

| Type   | Schema Version | Link                                                                                                                                                              |
| ------ | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CPT    | `dscpt/1.1`    | [BRO CPT docs](https://basisregistratieondergrond.nl/inhoud-bro/registratieobjecten/bodem-grondonderzoek/geotechnisch-sondeeronderzoek-cpt/)                      |
| BHR-GT | `dsbhr-gt/2.1` | [BRO BHR-GT docs](https://basisregistratieondergrond.nl/inhoud-bro/registratieobjecten/bodem-grondonderzoek/booronderzoek-bhr/geotechnisch-booronderzoek-bhr-gt/) |
| BHR-G  | `dsbhrg/3` (3.2.0) | [BRO BHR-G docs](https://basisregistratieondergrond.nl/inhoud-bro/registratieobjecten/bodem-grondonderzoek/booronderzoek-bhr/geologisch-booronderzoek-bhr/)       |
| GMW    | `dsgmw/1.1`    | [BRO GMW docs](https://basisregistratieondergrond.nl/inhoud-bro/registratieobjecten/grondwatermonitoring/grondwatermonitoringput-gmw/) |
| GLD    | `dsgld/1.0`    | [BRO GLD docs](https://basisregistratieondergrond.nl/inhoud-bro/registratieobjecten/grondwatermonitoring/grondwaterstandonderzoek-gld/) |

`SUPPORTED_VERSIONS` gives the namespace and XSD release of each at runtime.

## Reference Codes

BRO/XML values use camelCase domain codes like `"langwerpig"`, `"mechanischDiscontinu"`, or `"ISO19901d8v2014"` some are intuitive, some are cryptic. The BRO publishes official human-readable descriptions for all of these codes.

Coded values parse to `{ code, codeSpace }` (a `Coded`), carrying the domain the
XML declares. Resolve any of them with the single `describe` function, generated
from the [BRO reference codes API](https://publiek.broservices.nl/bro/refcodes/v1/codes):

```typescript
import { describe } from "@bedrock-engineer/bro-xml-parser/reference-codes";

const bore = parseBHRGT(xmlText);

for (const log of bore.boreholeSampleDescription?.descriptiveBoreholeLog ?? []) {
  for (const layer of log.layer) {
    const description = describe(layer.soil?.geotechnicalSoilName);
    console.log(`${layer.upperBoundary}–${layer.lowerBoundary}m: ${description}`);
    // e.g. "0–0.1m: Fijne minerale grond die zich gedraagt als klei, ..."
  }
}
```

Because a `Coded` carries its own `codeSpace`, `describe` never has to guess which
table a code belongs to. The per-domain `*_CODES` tables and the `CODES_BY_DOMAIN`
index are also exported for advanced use.

Run `npm run codegen:reference-codes` to regenerate the lookup tables from the latest API.

## License

Apache 2.0 — [Jules Blom](https://julesblom.com) at [Bedrock.engineer](https://bedrock.engineer)
