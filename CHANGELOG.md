# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).
While the major version is `0`, breaking changes are released as minor versions.

## [Unreleased]

### Changed

- **Every type is read from bedrock-parsers' object schemas.** bedrock-parsers
  generates them from BRO's XSDs, and its Python parser gives the same output
  for every test document; the library no longer walks the XSDs. The types are
  interfaces generated from the schemas, `CPTObject`, `GMWObject`, `BHRGTObject`,
  `BHRGObject` and `GLDObject`, with the ones inside them under `CPT`, `GMW`,
  `BHRGT`, `BHRG` and `GLD`. BHR-G is read with its newest schema, release 3.2.0.
  Breaking:
  - Names follow BRO: the measurements are `conePenetrationTest.cptResult` and
    each dissipation test's `disResult`, with rows `ConePenetrationTestResultRecord`
    and `DissipationTestResultRecord` (were `measurements`, `CPTMeasurement` and
    `DissipationMeasurement`). `phenomenonTime` and `resultTime` are
    `{ timePosition }`. New: `registrationObject` (`CPT_O`, `GMW_PO`, …), and every
    other element BRO defines.
  - A number whose unit BRO fixes is a plain number in that unit, not
    `{ value, uom }`; another unit warns and gives `null`.
  - CPT rows stay in the order of the document; they were sorted by penetration
    length.
  - ETRS89 and WGS84 locations are given as `x` longitude, `y` latitude, like RD
    (`x` easting).
  - A field is only `| null` where BRO allows it to be missing, and a file
    without a required value is refused with a `BROParseError` naming the fields.
    A partial date can be `{ voidReason }`.
  - Warnings say where in the document they are, and also list text that the
    schema does not read.
  - BHR-GT's laboratory analysis has BRO's structure and names, not the earlier
    hand-written ones: `determinationResult` is an array (BRO allows two, and the
    second was dropped); the particle size fractions are under
    `basicParticleSizeDistribution` and its standard and detailed distributions;
    a direct shear test is one object per interval; and `determinationStep`,
    `consolidationStep`, `skemptonB_Coefficient` and
    `volumetricMassDensitySolidsDetermination` are BRO's names. A determination
    that was not performed is `null`, not left out. The hand-written
    `bore-types` and analysis types are removed; use the `BHRGT` interfaces. The
    hand-written BHR-G types (`BHRGLayer`, `MunsellColour`, …) are removed too;
    use the `BHRG` interfaces.
  - A GLD observation has the structure of WaterML 2.0 as BRO profiles it,
    instead of the earlier flat summary: the time series is `result.point`, each
    point `{ time, value: { value, uom }, metadata }`, and the observation type,
    status and process details are BRO's named parameters under `metadata` and
    `procedure`. `GLDObservation` and `GLDObservationPoint` are removed.
  - The columns of BHR-GT's CSV blocks are those of the records BRO publishes,
    which each block links. Some earlier names were wrong, not only different:
    the triaxial load stage called its last two columns `porePressure` and
    `volumeChange`, where BRO's `ShearStressAtSpecificLoad` record has
    `volumetricChange` and `poreWaterPressureDifference`.
- **`parseEntry(adapter, CPT_SCHEMA, xml, { select })` parses one type with only
  its schema,** so a bundler leaves the other types' schemas out: with CPT and
  BHR-GT only, the Workers bundle is about 63 kB gzipped instead of 72 kB. The
  schemas ship with only what the reader reads.
- **The supported versions come from the object schemas.** Each schema names the
  namespace of its documents, and `SUPPORTED_VERSIONS` gives it with the XSD
  release, `{ namespace, release }`. A document of another minor version of the
  same major is still read with a warning; one whose namespace has only a major
  (`.../dsbhrg/3`) is read without one. `DataType` is removed; use `BROFileType`.
- **Nothing is logged.** A warning about the schema version was written to the
  console as well as to `meta.warnings`; now it is only in `meta.warnings`, like
  every other warning.
- **An XPath the engine cannot evaluate is an error.** The adapters logged it and
  returned nothing, so a failure looked like a missing element. Now they throw
  `XPath evaluation failed: … (query: …)`. A query that matches nothing still
  returns nothing.
- **The soil colours moved to their own entry point,**
  `@bedrock-engineer/bro-xml-parser/colors`.
- **Every `parse*` method takes `select`, to read only some fields.** On a 5 MB BHR-GT with laboratory analysis, reading a viewer's fields
  takes a quarter of the time of reading the whole. The mask
  has the shape of the type and is type-checked; the result has the selected
  fields only. Fields that are not selected are not read.

- **`CPT_UNITS`, `GMW_UNITS`, `BHRGT_UNITS`, `BHRG_UNITS` and `GLD_UNITS`** give
  the unit BRO fixes for each number, in the shape of the data, so an app can
  label and export the numbers that the parser gives without a unit.
- **Parse functions instead of `BROParser`:** `parse(xml)` and `parseCPT`,
  `parseBHRGT`, `parseBHRG`, `parseGMW` and `parseGLD`, each `(xml, { select }?)`.
  No adapter is passed: each entry point binds them to its own, and the export
  conditions pick the entry as before (`workerd`, `deno`, `node` → xmldom;
  `browser` → the native DOM), so the same import works on every runtime.
  `/browser` and `/xmldom` choose one yourself. Each function is its own export,
  so a bundler keeps only the object schemas of those you import (`parseCPT`
  alone is 8 kB gzipped in a browser). Removed: `BROParser`, `getAdapter`,
  `XMLAdapter`, `parseEntry` and the `*_SCHEMA` exports (`SCHEMAS` keeps them).
- **One XML adapter for Node.js, Cloudflare Workers and Deno**, on
  `@xmldom/xmldom` and `xpath`: install those two on every runtime but the
  browser. The bare package name resolves to it there (the `node`, `workerd` and
  `deno` export conditions), and `/xmldom` names it. The `/node` and `/workers`
  entry points are removed, and so is fontoxpath, which made the largest test
  document 8% faster to parse and the Node install 81 kB larger. The Workers entry
  did not load in plain Node ESM (`xpath` has no named ESM exports); this one does.
- **`dataType` is `broType`, and `BROFileType` is `BROType`,** the glossary's
  name for a kind of BRO entry, as in bedrock-parsers' parser and tables. The
  error codes follow: `WRONG_DOCUMENT_TYPE` is `WRONG_BRO_TYPE` and
  `UNKNOWN_DATA_TYPE` is `UNKNOWN_BRO_TYPE`. An object schema's `type` is
  `broType`.
- **A document of another BRO type gives the same error whichever way it is
  parsed:** `WRONG_BRO_TYPE`, `Not a CPT document: its namespace is …`. Through
  `parseEntry` it was `UNSUPPORTED_SCHEMA`, and through `BROParser` the message
  named the other type; `UNSUPPORTED_SCHEMA` is removed. `parser.parse` on a
  document without a namespace gives `MISSING_NAMESPACE`, like the `parse*`
  methods, and `UNKNOWN_BRO_TYPE` names the namespace it does not know.
- **`parseEntry` takes a string or a parsed `Document`,** and is the one way an
  entry is read: `BROParser` calls it too. Nothing is cached between calls.
- **Text that is not well-formed XML is a `BROParseError` with code
  `MALFORMED_XML`**, with the line and column where the parser gives them; the
  adapters threw a plain `Error`. Every refused document is now a
  `BROParseError`, and `code` is typed as `BROParseErrorCode`, the union of the
  codes. A plain `Error` is about the call or the library, not the document: a
  `select` mask with a field the type lacks, or an XPath the engine cannot
  evaluate.
- **`Location` is with the other value types** (`Coded`, `Measure`); it is
  exported from the same entry points as before.

### Removed

- **`meta.dataType`.** It repeated the top-level `dataType`, which is the one
  that narrows `BROData`. `ParseMeta` takes no type parameter.
- **`QualityRegime`.** No parsed field had that type: `qualityRegime` is a
  `string`.
- **`alias` on the parsed types.** The parser never set it; an app that labels
  what it parsed can add the field to its own type.

- **`parseCustom`, `parseSelection`, `project`, `presets` and `producers`.** Use
  `select` to read only some fields, and plain TypeScript over the result to name
  or flatten them. `CPT_PRODUCER` and the other producer exports are removed too.
- **`BRO_NAMESPACES`, `KNOWN_BRO_PREFIXES`, the `Namespaces` type and the
  `namespaces` argument of `new BROParser`.** Each object schema names the
  namespaces its XPaths use, and they are matched to what a document declares.
- **The XSD walk** (`codegen:schema`, `check:xsd-coverage`) and the IR spike:
  bedrock-parsers generates the object schemas, and `sync:object-schemas` copies
  them in.

- **`CPTMeasurement` and `DissipationMeasurement` are derived from their column
  lists instead of written by hand.** Their types now match what the parser
  returns. Every `CPTMeasurement` column is optional and `number | null`, so
  `penetrationLength` and `coneResistance` are no longer typed as always present.
  `DissipationMeasurement.elapsedTime` is `number | null`. A sentinel or `NaN`
  cell already decoded to `null`; the old types hid that. Parsed output is
  unchanged. A `<parameters>` flag that isn't a known CPT column is now skipped
  instead of becoming an untyped row key.

### Fixed

- **A missing `numberOfFalls` is `null`, not `0`.** The element is optional in
  the XSD, and a plasticity point without it was reported as zero falls. It now
  reads as unknown, like every other optional leaf. `stepNumber` in settlement and
  direct-shear steps is decoded the same way; it is mandatory in the XSD, so
  valid documents are unaffected.

## [0.11.0] - 2026-10-23

### Added

- **Reference-code descriptions for GMW and GLD.** The codegen now includes the
  `urn:bro:gmw:` and `urn:bro:gld:` domains (targeting the parsed schema
  versions, GMW 1.1 and GLD 1.0), so `describe` resolves coded values for
  groundwater monitoring wells and groundwater level dossiers — 23 GMW and 11
  GLD domains. Previously these fields fell through to the raw code because only
  CPT, BHR-GT and BHR-G domains were generated.

### Fixed

- Codegen no longer aborts a domain when the BRO reference API returns a code
  with a `null` description (e.g. gmw `CoordTransformation`, `EventName`). Such
  codes are skipped, so the remaining codes in that domain still generate.

## [0.10.0] - 2026-10-21

### Added

- **New `/workers` entry point for edge runtimes (Cloudflare Workers, Deno).**
  `WorkersXMLAdapter` pairs `@xmldom/xmldom` with the pure-JS `xpath` package
  (XPath 1.0) instead of fontoxpath, bundling to ~66 kB gzipped so it fits
  comfortably in a Worker. XPath 1.0 suffices by construction: the browser
  adapter evaluates the same schema queries with native `document.evaluate()`,
  which supports nothing newer. A parity suite asserts deep-equal parse results
  against `NodeXMLAdapter` on every fixture. The package's root export also
  gains a `workerd` condition, so bundlers targeting Cloudflare resolve the
  workers entry automatically. Requires the optional peer dependencies
  `@xmldom/xmldom` and `xpath`.

## [0.9.0] - 2026-10-05

### Added

- **The BHR-GT lab-analysis (BMA) schema is now XSD-complete.** A path-level
  diff against the XSD (260 leaves) found and closed the remaining gaps:
  `analysisOperator` (chamber-of-commerce / EU company number),
  `investigatedMaterial` on the investigated interval (soil name, colour,
  content classes, median classes), `performanceIrregularity` /
  `materialIrregularity` on every determination that defines them,
  `madeSpecimenForHorizontalDeformation` on the direct-shear determination,
  `waterContent` / `volumetricMassDensity` on `madeSpecimenForLoading`,
  `verticalStrain` on the triaxial saturation stage, `deformationRate` on
  settlement determination steps, and the permeability determination's
  `makingMethod`, `porousDiscWet` and `swellObserved`. The standard `>63µm`
  particle-size buckets are now also read from the detailed coarse group, where
  the XSD equally allows them.

### Changed

- **BREAKING: BHR-GT lab-analysis (BMA) measured values are `Measure` objects.**
  The 0.8.0 measure migration covered the generated schemas but missed the
  hand-curated `boreholeSampleAnalysis` subtree, which decodes the same
  `uom`-carrying GML measure pattern. Every decimal field there is measure-typed
  in the XSD and now parses to `{ value, uom }`: the investigated-interval
  `beginDepth`/`endDepth`, water/organic-matter/carbonate content, volumetric
  mass densities, all particle-size fractions, consistency limits, and the
  oedometer/triaxial/direct-shear stage fields (~50 fields). The only bare
  numbers left are true counters (`stepNumber`, `numberOfFalls`) and the CSV
  time-series rows, whose cells carry no `uom` in the data. The CPT dissipation
  test's `penetrationLength` likewise becomes `Measure | null` (previously a
  bare number that defaulted to `0` when absent).
- **BREAKING: repeatable coded fields are lists.** `removedMaterial` (1..\* in
  the XSD) on the water-content, organic-matter, carbonate, density-of-solids
  and particle-size determinations, and `performanceIrregularity` (0..2) on the
  consistency-limits determination, were bound as a single `Coded | null` and
  silently dropped repeats; they are now `Array<Coded | null>`. The
  permeability determination's `ringWaterRepellent` is a bi-state ja/nee
  indicator in the XSD and now parses as `boolean | null` (was raw text).

## [0.8.0] - 2026-10-02

### Fixed

- **`https://` schema namespaces now parse.** BRO namespace URIs occur with both
  `http://` and `https://` schemes in the wild, naming the same schema. A
  document declaring e.g. `https://www.broservices.nl/xsd/dscpt/1.1` was
  detected but then parsed to nulls, because the XPath prefixes stayed bound to
  the `http://` URIs. Namespace matching (version detection and per-document
  prefix adaptation) is now scheme-canonical.

### Changed

- **BREAKING: measured values are `Measure` objects, not bare numbers.** BRO
  carries a unit of measure on every measure-typed element (`uom="m"`,
  `uom="mm"`, `uom="kPa"`, …) which was previously dropped. These fields now
  parse to `{ value, uom }` — depths, boundaries, diameters, lengths, offsets
  and positions across CPT, BHR-GT, BHR-G and GMW (e.g. `trajectory.finalDepth`,
  `boring.finalDepthBoring`, `layer.upperBoundary`,
  `sampler.sampleContainerDiameter`, `screen.screenLength`). GLD observation
  points are unchanged: they already carried their unit in a separate `unit`
  field.
- **Internal: producer DSL cleanup.** Deduplicated the combinator meta type into
  `ProducerMeta`, simplified the type-level object/`oneOf` test to a `kind`
  check, and unified the leaf combinators' optional-`at` handling behind one
  helper. No API or behavior change.

### Added

- **`measure()` leaf combinator and `Measure` type.** A first-class leaf like
  `code()`: reads the element text plus its `uom` attribute into
  `Measure = { value: number; uom: string }`, with the same presence and
  absence semantics as the other leaves (`Measure | null`, missing-value
  sentinels → `null`). Available on the `producers` authoring surface; the
  `Measure` type is exported from both entry points. The schema generator emits
  it for every XSD `MeasureType`/`MeasureNillableType` leaf.

#### Migration

| 0.7.x | 0.8.0 |
| --- | --- |
| `trajectory.finalDepth` (`number \| null`) | `trajectory.finalDepth` (`Measure \| null`) — number in `.value`, unit in `.uom` |
| `layer.upperBoundary === 0.5` | `layer.upperBoundary?.value === 0.5` |
| custom schemas: `p.number()` on a measure element | `p.measure()` (or keep `p.number()` for a bare number) |

## [0.7.0] - 2026-09-28

### Fixed

- **Optional nested objects are typed `T | null`.** An `object()` field with the
  default (optional) presence returns `null` when its element is absent, but the
  type claimed it was always present. The inferred types now carry `| null` for
  every optional nested object/`oneOf` (e.g. `layer.soil`, `layer.rock`, CPT
  `additionalInvestigation`, `sampledInterval[].sampler`, `coreRecovery`,
  `siteCharacteristic`, `fluidMudLayer`), matching the runtime. Leaves and arrays
  are unchanged. Code that assumed these were non-null will need a null check.
- **`prettifyBroCode` no longer mangles acronyms or digits.** Codes containing two
  or more adjacent capitals or any digit (e.g. `ISO22476D1`, `RTKGPS5tot10cm`) are
  now returned unchanged instead of being lower-cased into `Iso22476 d1`.

### Added

- **Top-level `dataType` discriminant.** Each data type carries its own top-level
  `dataType` literal, so `switch (data.dataType)` narrows a `BROData` union with no
  hand-written type guards. (`meta.dataType` still carries the same value, but
  TypeScript cannot narrow on a nested discriminant, so switch on `data.dataType`.)
- **Layer/description types are public.** `BHRGTLayer`, `SoilDescription`,
  `RockDescription`, `Grainshape`, `BHRGLayer`, and the other layer/fraction types
  used to render a borehole are no longer `@internal`, so they appear in the API
  docs. `SoilDescription` is now exported from the entry points.

### Changed

- **BREAKING: `getSoilColor` takes a `Coded` value.** It now accepts a coded
  colour (`layer.colour`) rather than a bare string, matching the rest of the
  coded-value API.
- **BREAKING: field renames for cross-type consistency.** See the migration table.
- **BREAKING: removed `producers.COMMON_REGISTRATION_PRODUCERS` and
  `producers.REGISTRATION_HISTORY`.** These pre-generation field-map helpers were
  unused by the bundled schemas and had drifted from them. Spell the `brocom:*`
  leaves out directly in a custom schema (e.g. `id: p.text("./brocom:broId")`). The
  `RegistrationHistory` type is unchanged and still exported.
- **Wrong-document-type errors name the data type, not a parser method.** The
  `WRONG_DOCUMENT_TYPE` hint now reads e.g. `"Document is BHR-GT, not CPT. Use the
  BHR-GT parser."` rather than naming a specific `parse*` method.

#### Migration

| 0.6.x | Unreleased |
| --- | --- |
| `getSoilColor(layer.colour?.code ?? '')` | `getSoilColor(layer.colour)` |
| `bhrgt.analysis` | `bhrgt.boreholeSampleAnalysis` |
| `analysis.investigatedIntervals` | `boreholeSampleAnalysis.investigatedInterval` |
| `interval.beginDepth` / `endDepth` (`number`) | now `number \| null` |
| `bhrg.nITGCode` | `bhrg.nitgCode` |
| `switch (data.meta.dataType)` | `switch (data.dataType)` |
| `...p.COMMON_REGISTRATION_PRODUCERS` / `p.REGISTRATION_HISTORY` | spell out the `brocom:*` leaves in your map |

## [0.6.1] - 2026-09-28

### Fixed

- **Bare-major namespaces now parse.** Documents delivered with a whole-major
  schema namespace (e.g. `.../dsbhrg/3` rather than `.../dsbhrg/3.1`), as several
  BRO REST services return, were rejected with `INCOMPATIBLE_VERSION` — the
  version was read as `"unknown"` (major `0`). The version detector now accepts a
  bare `/<major>` suffix, and the schema parser re-points its XPath namespaces at
  the versions each document actually declares (matching by family), so a
  major-3 BHR-G resolves fully whether it arrives as `/3`, `/3.0`, or `/3.1`.
  A bare-major namespace whose major matches the supported one parses without a
  warning; a specific unrecognized minor (e.g. `3.9`) still warns.

## [0.6.0] - 2026-09-24

Ground-up redesign ("Gen 3"): every registration schema is now generated from the
official BRO XSDs, coded values are first-class, and the parsed shapes mirror the
XSD structure. This is a large breaking change across the whole API.

### Added

- **First-class coded values.** BRO coded elements now parse to `Coded`
  (`{ code, codeSpace }`) objects — the `codeSpace` domain is captured from the
  instance, never guessed from a field name. New `code()` combinator. Read
  `field?.code` for the code.
- **`describe()` for reference codes.** A single `describe(coded)` in the
  `/reference-codes` subpath resolves the official Dutch description by `codeSpace`,
  replacing the ~200 per-field `getXxxDescription` helpers. `prettifyBroCode(code)`
  gives a short label when there is no official text.
- **`project()` typed selector.** Build a narrowed schema by naming fields on the
  full producer — `project(CPT_PRODUCER, (t) => ({ ... }))` — and parse it with
  `parser.parseSelection(xml, selection, dataType)`; the result type is inferred
  from the selection. The built-in presets are now `project()` selections.
- **Schema codegen.** All five registration schemas (CPT, BHR-GT, BHR-G, GMW, GLD)
  are generated from their official XSDs by `npm run codegen:schema`. Hand-written
  code is limited to the OGC/WaterML2/`swe` subtrees the XSD can't express, injected
  as curation.

### Changed

- **BREAKING: coded fields are objects, not strings/numbers.** Every coded field is
  now `Coded | null`; use `field?.code` for the code and `describe(field)` for the
  description. This includes `qualityClass`, now `code()` →
  `{ code: "klasse2", codeSpace: "urn:bro:cpt:QualityClass" }` (previously a parsed
  number that silently mapped the valid codes `nvt`/`onbekend` to `null`).
- **BREAKING: parsed shapes follow the XSD structure.** Previously-flattened
  surfaces are now nested to match the BRO/XML hierarchy — e.g.
  `cpt.conePenetrometerSurvey.trajectory.finalDepth`,
  `gmw.monitoringTube[].screen.screenLength`, `gld.observation` (was
  `observations`), and BHR-GT/BHR-G layers under
  `boreholeSampleDescription.descriptiveBoreholeLog[].layer`. Repeated elements keep
  their XSD-singular names (`monitoringTube`, `dissipationTest`, `observation`).
- **BREAKING: tri-state indicators are strings, not booleans.** Fields the XSD types
  as `IndicationYesNoUnknown` — `anthropogenic`, `rooted`, `boreholeCompleted`,
  `continuouslySampled`, `tubeInUse`, `groundLevelStable`, the CPT
  `*ProcessingPerformed` flags, and others — now parse to
  `'ja' | 'nee' | 'onbekend' | null` instead of `boolean | null`. The old boolean
  mapping silently discarded the `onbekend` (unknown) state. Genuine bi-state
  `IndicationYesNo` fields (e.g. registration-history flags) remain `boolean`.
- **BREAKING: GMW/GLD detail changes.** GMW monitoring tubes now nest `materialUsed`
  / `screen` / `plainTubePart` / `sedimentSump` / `insertedPart` instead of
  flattening them onto the tube; the well-history event log exposes its per-event
  `eventData` change record. GLD `groundwaterMonitoringNet` is now an array of
  `{ broId }` objects (was an array of ID strings).

### Removed

- **BREAKING: the ~200 `getXxxDescription` functions** — use `describe()` instead.
- **BREAKING: `parseQualityClass`** and the bespoke `qualityClass` producer — coded
  values are handled uniformly by `code()`.

## [0.5.0] - 2026-09-22

### Changed

- **BREAKING: dropped the trailing underscores from three `producers` combinators.**
  `p.number_` → `p.number`, `p.boolean_` → `p.boolean`, `p.object_` → `p.object`. The
  underscores guarded against a keyword collision that the namespaced API never
  reaches, and were inconsistent with the other combinators (`text`, `date`,
  `integer`, `array`, …) and with zod/io-ts/valibot. Migration is mechanical:
  `.number_(` → `.number(`, `.boolean_(` → `.boolean(`, `.object_(` → `.object(`.

## [0.4.0] - 2026-09-21

### Added

- **GLD (Grondwaterstandonderzoek / groundwater level research)** support, modelled
  from the official `dsgld/1.0` XSD at full coverage. New `parser.parseGLD(xml)`
  (and auto-detection via `parser.parse(xml)`) returning `GLDData`. The
  monitoring-point (GMW tube) reference, monitoring-net membership, and the WaterML2
  observation time-series (`{ time, value, unit, qualifier }` points with per-series
  metadata and processing provenance) are parsed. Note: full GLD dispatch documents
  can be tens of MB (years of measurements); request a bounded observation period
  where possible.
- **GMW (Grondwatermonitoringput / groundwater monitoring well)** support, modelled
  from the official `dsgmw/1.1` XSD at full coverage. New `parser.parseGMW(xml)`
  (and auto-detection) returning `GMWData`. Well-level metadata, delivered and
  standardized location and vertical position, the monitoring-tube array (with
  flattened material / screen / insert surfaces and nested geo-ohm cables and
  electrodes), and the well-history event log are parsed.
- **`producers` authoring surface** for custom schemas: the combinators (`text`,
  `number_`, `integer`, `date`, `boolean_`, `qualityClass`, `scalar`, `object_`,
  `array`, `oneOf`, `custom`) plus domain helpers (`gmlLocation`, `columns`/`col`)
  and shared field-maps. Pass a map of these to `parser.parseCustom(...)`.
- The XSD coverage checker (`npm run check:xsd-coverage`) now emits a full
  `<domain>.leaves.md` (every distinct leaf property with cardinality, base type and
  example XPath) per domain.

### Changed

- **BREAKING: one declarative Producer DSL.** All five data types (CPT, BHR-GT,
  BHR-G, GMW, GLD) parse through a single interpreter (`SchemaParser.produce`); the
  legacy resolver-based parse path is gone.
- **BREAKING: `parseCustom(xml, fields, dataType?)`** now takes a map of
  `producers.*` field producers instead of `{ xpath, resolver }` entries; its return
  type is inferred from the map.
- **BREAKING: output types are inferred from the schema.** The five `*Data` types and
  every nested shape are derived from their producers — a single source of truth, so
  types can no longer drift from the parser. ~60 hand-written interfaces were removed.
  Nested data-shape types stay importable but are excluded from the generated API
  docs. A few previously-published shapes are corrected to match runtime output (e.g.
  time-series and measurement fields are `number | null`; fields that are absent when
  unset are optional keys).
- **BREAKING:** `BROData`, `BROFileType`, `ParseMeta["dataType"]` and the
  version-detector `DataType` now include `"GMW"` and `"GLD"`.

### Removed

- **BREAKING:** the public `resolvers` namespace and the `Schema`, `SchemaField`,
  `ResolverFunction`, `ResolverContext` and `ParsedSchema` types. Build custom
  schemas with the `producers` namespace and the `Producer` / `Produced` /
  `ProducedFields` types instead.

## [0.3.0] - 2026-09-17

### Added

- **XSD coverage checker** (`npm run check:xsd-coverage`): fetches the official
  BRO XSDs and diffs every parsed type against them, reporting missing
  properties per domain. CPT, BHR-GT and BHR-G are now verified at full coverage
  of their modelled surface.
- CPT: `objectIdAccountableParty`, `deliveryResponsibleParty`, `researchOperator`,
  `coordinateTransformation`, `horizontalPositioningOperator`,
  `verticalPositioningOperator`, `waterDepth`, and the registration-history
  timestamps `latestAdditionTime`, `underReviewTime`, `deregistrationTime`,
  `reregistrationTime`.
- BHR-GT: boring depths (`finalDepthPreparation`, `finalDepthExcavation`,
  `finalDepthTemporaryCasing`), `flushingAdditive`, site characteristics
  (`positionOnGroundBody`, `temporaryChange`), `researchOperator`; boring
  sub-structures (`coreRecovery`, permanent-casing fields on completed intervals,
  `excavatedLayers`, `boringVelocity`, `fluidMudLayer`); rock/discontinuity
  geology (nested `rock` description with `weatheringDegree`,
  `postSedimentaryDiscontinuities`, extra `soil` fields, `specialMaterial`); and
  BMA determination refinements (detailed >63µm particle-size fractions, min/max
  undrained shear strength, saturation-stage extras, `materialIrregularity`,
  `saturatedPermeabilityAtSpecificLoad`).
- BHR-G: vertical-position provenance (`waterDepth`, `verticalPositioningDate`,
  `verticalPositioningMethod`, `verticalPositioningOperator`), site
  characteristics (`landscapeElement`, `hydrologicalSetting`, `currentProcess`),
  `flushingAdditiveUsed`, `utensil`; and a full geological description model —
  nested soil fractions (`sandFraction`, `shellFraction`, `gravelFraction`,
  `peatFraction` with their constituents), `fractionDistribution`,
  `munsellColour`, `mottles`, `chunks`, `thinStrata`, plus many flat soil/layer
  fields. (BHR-G lab analysis, `boreholeSampleAnalysis`, is intentionally not
  modelled yet.)
- Shared `BRORegistrationObject` base interface and many newly exported types
  (e.g. `BHRGTSoilLayer`, `BHRGTRockLayer`, `CoreRecovery`, `FluidMudLayer`,
  `RockDescription`, `SandFraction`, `ShellFraction`, `FractionDistribution`,
  `Chunk`, `Mottle`, `ThinStratum`).

### Changed

- **BREAKING:** `BHRGTLayer` is now a discriminated union
  (`BHRGTSoilLayer | BHRGTRockLayer`) on a `material` field. Narrow on
  `layer.material` before accessing soil-only fields (`geotechnicalSoilName`,
  grain shape, …) or the rock-only `rock` object. This restores a non-null
  `geotechnicalSoilName` on soil layers and stops rock layers from carrying empty
  soil fields.
- **BREAKING:** `CPTData`, `BHRGTData` and `BHRGData` now extend a shared
  `BRORegistrationObject`, which adds `objectIdAccountableParty` and
  `deliveryResponsibleParty` to all three and makes `deliveryAccountableParty`
  available on BHR-G.
- **BREAKING:** `RegistrationHistory` gained `latestAdditionTime`,
  `underReviewTime`, `deregistrationTime` and `reregistrationTime`.
- **BREAKING:** the per-domain `processCPTRegistrationHistory` and
  `processBHRGRegistrationHistory` resolver exports were removed; use the single
  shared `processRegistrationHistory` (also exported from `resolvers`).
- `parseDate` documents BRO's timezone handling (mandatory `+01:00`/`+02:00`
  offsets; the calendar date is the Dutch-local date) with a link to the BRO
  guidance, reinforcing why raw ISO strings are preserved.

### Fixed

- BHR-GT rock layers were silently dropped because the layer parser required
  `geotechnicalSoilName`; rock layers are now retained.
- BHR-G never extracted `deliveryAccountableParty` even though it is present in
  the data; it is now parsed.

## [0.2.0] - 2026-09-16

### Added

- BHR-GT: additional layer and document-level fields, including NEN 5104 soil
  description fields (`soilNameNEN5104`, `gravelContentClassNEN5104`,
  `organicMatterContentClassNEN5104`) as a fallback on IMBRO/A archive data
  where `geotechnicalSoilName` is nil; layer detail fields (`gravelMedianClass`,
  `activityType`, `geotechnicalDepositionalCharacteristic`, `interbedding`,
  `bedding`, `compositeLayer`); and document-level fields
  (`deliveryAccountableParty`, `soilUse`, `meanHighestGroundwaterLevel`,
  `meanLowestGroundwaterLevel`, `temporaryCasingUsed`, `flushingMediumUsed`,
  `preparation`).
- BHR-GT-BMA: newly parsed lab-determination fields, including `conusType`
  (consistency limits), `penetrationDepth` (plasticity), `lutumCorrectionApplied`
  (organic matter), `sampleContainerVolume` (density of solids), the nested
  `madeSpecimenForLoading` (triaxial) and `saturationStageAtCompression`
  (oedometer) containers, the `stressChangeDuringSettlement` time-series, and the
  <63µm particle-size distribution fields (e.g. `fraction2to32um`).
- Exported types `SaturationStageAtCompression`, `SpecimenMadeForLoading`, and
  `StressAtSpecificSettlement`.

### Changed

- **BREAKING:** All date and dateTime fields are now `string | null` (the raw
  ISO 8601 lexical value) instead of `Date`. This applies to every temporal
  field across CPT, BHR-G and BHR-GT results, including registration/report
  timestamps, event dates and measurement times. Construct a `Date` (or
  `Temporal`) value yourself when needed, e.g. `new Date(value)`.
- **BREAKING:** `deliveredVerticalPositionDatum` and
  `deliveredVerticalPositionReferencePoint` are no longer lowercased; the
  original BRO code-list casing is preserved (e.g. `"NAP"` instead of `"nap"`).

### Fixed

- Partial dates are no longer silently dropped. BRO date elements are a choice
  of full date (`YYYY-MM-DD`), year-month (`YYYY-MM`), year (`YYYY`) or
  `voidReason`; date xpaths now read the wrapper element, so year-month and year
  values are parsed at their original precision instead of becoming `null`. A
  `voidReason` (e.g. `onbekend`) still yields `null`.
- Removed the UTC-midnight off-by-one hazard: date-only values were parsed via
  `new Date("YYYY-MM-DD")` (interpreted as UTC midnight), which could report the
  previous day for consumers reading local date components. Values are now
  returned as-is.
- `parseGMLLocation` now reads `srsName` from a nested `gml:Point` when it is not
  present on the location element itself, so BHR-GT `deliveredLocation`
  coordinates and EPSG code are parsed correctly.
- `parseFloat` and `parseInt` now treat the literal `"NaN"` as `null` instead of
  logging a `Failed to parse float value` warning for every occurrence. BRO uses
  `"NaN"` as the missing-value marker in the BHR-GT-BMA lab value tables
  (settlement/consolidation time-series), whereas CPT uses the `-999999`
  sentinel.

### Removed

- **BREAKING:** Removed the exported `lowerText` resolver. Its only uses were the
  vertical-position fields above, which no longer need normalization.
- Removed the internal `parseJaNee` resolver; use `parseBoolean`, which already
  handles `ja`/`nee` (and `true`/`false`/`1`/`0`).

### Internal

- Centralized all date parsing on the single `parseDate` resolver. Several nested
  structures previously parsed dates inline with `new Date()`, duplicating logic
  and carrying the same bugs; these now route through `parseDate`.

[Unreleased]: https://github.com/bedrock-engineer/bro-xml-parser-ts/compare/v0.11.0...HEAD

[0.6.0]: https://github.com/bedrock-engineer/bro-xml-parser-ts/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/bedrock-engineer/bro-xml-parser-ts/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/bedrock-engineer/bro-xml-parser-ts/compare/v0.3.0...v0.4.0

[0.3.0]: https://github.com/bedrock-engineer/bro-xml-parser-ts/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/bedrock-engineer/bro-xml-parser-ts/compare/v0.1.7...v0.2.0

[0.11.0]: https://github.com/bedrock-engineer/bro-xml-parser-ts/compare/v0.10.0...v0.11.0
[0.10.0]: https://github.com/bedrock-engineer/bro-xml-parser-ts/compare/v0.9.0...v0.10.0
[0.9.0]: https://github.com/bedrock-engineer/bro-xml-parser-ts/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/bedrock-engineer/bro-xml-parser-ts/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/bedrock-engineer/bro-xml-parser-ts/compare/v0.6.0...v0.7.0
