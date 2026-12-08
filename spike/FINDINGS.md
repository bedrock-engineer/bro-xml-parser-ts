# IR spike — findings (all five BRO types)

The question was whether JSON Schema 2020-12 plus a small `bro:` vocabulary can
carry the IR without losing information, so that the TS producers could be
generated from it instead of from the in-memory XSD tree. For CPT and BHR-GT it
can, and the curation for both stays data.

## How to run

Every script takes a target: `cpt` (the default), `bhrgt`, `bhrg`, `gmw` or `gld`.
The IR now follows the XSD rather than reproducing the current parser (see
"Cleanup" below), so `compare.ts` is expected to fail. The current loop is:

```sh
npx tsx spike/golden.ts cpt          # current parser output
npx tsx spike/emit-ir.ts cpt         # XSD + curation → IR
npx tsx spike/ir-to-ts.ts cpt        # IR → producers
npx tsx spike/produce.ts cpt         # IR producers → spike/out/cpt/
npx tsx spike/validate.ts cpt out    # IR output validated against the IR
npx tsx spike/diff.ts cpt            # every difference from the current output
```

```sh
npx tsx spike/refcodes.ts            # codelists, in the versions the IRs' schemas use
npx tsx spike/check-versions.ts      # is every IR built from BRO's newest release?
```

```sh
npx tsx spike/golden.ts bhrgt     # step 0: golden output from the current parser
npx tsx spike/emit-ir.ts bhrgt    # step 1: XSD + ir/bhrgt.curation.json → ir/bhrgt.schema.json
npx tsx spike/validate.ts bhrgt   # step 2: golden output validated against the IR
npx tsx spike/ir-to-ts.ts bhrgt   # step 3: IR → out/bhrgt-schema.from-ir.ts
npx tsx spike/compare.ts bhrgt    # step 3: IR producers vs golden, per fixture
npx tsc -p spike/tsconfig.json    # step 3: generated types vs current CPTData and BHRGTData
```

## Results

**Step 1.** The emitter walks the XSD exactly as `codegen-schema.ts` does and
writes the IR as JSON Schema. Curation is one JSON file per target holding
`patches`: edits to generated nodes, keyed by field-name path such as
`boreholeSampleAnalysis.investigatedInterval` (the sections below trace how this
shrank from earlier formats). A patch that matches no XSD node fails the emit. The
vocabulary is twelve keywords: `bro:source`, `bro:namespaces`,
`bro:latitudeFirst`, `bro:at`, `bro:each`, `bro:decode`, `bro:domain`,
`bro:unit`, `bro:occurs`, `bro:nillable`, `bro:presence` and `bro:decoder`.
Each keyword has a
meta-schema, so Ajv strict mode rejects a misspelled keyword (`bro:dekode`) and an
invalid value (`"bro:decode": "txt"`).

**Step 2.** All golden outputs validate against their IR: 4 CPT fixtures and 18
BHR-GT fixtures (5 BMB, 13 with lab analysis). For CPT, six deliberate mutations
are all caught.

**Step 3, producers.** Producers generated from the IR alone produce output
deep-equal to the golden files for every fixture of both targets, warnings
included. The comparison is sensitive: dropping a single BHR-GT patch fails the
fixtures that exercise it (the coarse particle-size flatten fails 8, the
`liquidUsed` rename 2, the water-content `omit` 7).

**Step 3, types.** Types are inferred from the generated producers, as in `src/`;
the spike no longer uses json-schema-to-typescript. Only the flat CSV row types are
emitted, from the IR's row `$defs`. For CPT the inferred type and `CPTData` are
mutually assignable, and so are the inferred type and `BHRGTData`.

## BHR-GT: what the curation turned out to be

The hand-written lab-analysis subtree (`bhrgt-analysis.ts`, 751 lines) is almost
entirely a restatement of the XSD. The walk already produces the whole
`boreholeSampleAnalysis` subtree, wrapper elements included. What the hand-written
code adds reduces to 42 patches of five kinds, plus five CSV row shapes:

| Patch | Count | What it does |
|---|---|---|
| `presence` | 24 | A determination or stage key is omitted when not performed (`omit`); one leaf is `required` |
| `flatten` | 6 | `determinationResult` and the four particle-size groups are spliced into their parent |
| `rename` | 6 | `usedMedium` → `liquidUsed`, `determinationStep` → `determinationSteps`, `skemptonB_Coefficient` → `skemptonBCoefficient`, … |
| `columns` | 6 | The CSV `values` blocks become columns decoders |
| `array` | 2 | A 0..1 element is emitted as an array |

There is no determination dispatch. Every determination is a fixed element that is
present or absent, which `bro:presence: "omit"` covers. The particle-size
fractions that sit in either of two mutually exclusive groups (`fracEither`) need
no new keyword: flattening merges same-named leaves into an XPath union,
`./detailed/fraction0to2um | ./standard/fraction0to2um`. Leaves resolve their node
first and read `@uom` relative to it, so the union works in every XPath 1.0 engine.

No new runtime code was needed. The columns decoder from the CPT spike handles all
five BHR-GT CSV shapes unchanged.

## Editorial choices the patches made visible

Written as patches, the curation separates what BRO requires from what we chose.

`numberOfFalls` is optional in the XSD (0..1), but `intOr0` turned a missing value
into "zero falls": 21 of 30 plasticity points in the fixtures. Fixed on main; a
missing value is now `null`, and the spike needs no `default` patch.

`determinationResult` occurs 1..2 in the XSD. Flattening it keeps the first result
and drops the second. No fixture has two results, so the golden files cannot show
the loss.

`saturatedPermeabilityAtSpecificLoad` and
`shearStressChangeDuringHorizontalDeformationDetermination` are 0..1 in the XSD but
emitted as arrays. That is harmless, but it is not what the XSD says.

The renames date from the initial commit's hand-written resolvers, before the XSD
walk existed, and every refactor since carried them along. They and the flattening
are not BRO's; BHR-G generates the same subtree without them.

## GLD: following the XSD instead of reproducing today's output

GLD was the one curation that looked irreducible: `gld-curation.ts` hand-writes the
observation because BRO types it as an `om:OM_Observation` with an untyped result.
The spike followed the XSD instead of reproducing the current output.

BRO publishes its own restricted profiles of O&M, WaterML2, GML, SWE and ISO 19139
(`schema.broservices.nl/profile/...`). They are small, and they define almost the
whole observation. The walker only descended into BRO namespaces; with an opt-in
allowlist (`walkNamespaces`) it walks the profiles too. Three walker gaps showed up
and were fixed in `scripts/lib/bro-xsd.ts`: `<xs:group ref>` was not resolved (the
whole `OM_CommonProperties` group was invisible), a number with a `uom` attribute
that is not called `MeasureType` was read as a plain number, and the GML property
idiom was only unwrapped for named `*PropertyType`s, not for an inline wrapper like
WaterML's `point` → `MeasurementTVP`. None of the three changes the generated
`src/schemas/*-schema.ts`; BRO's own XSDs don't use these constructs.

What is left for curation is exactly where BRO's profiles leave a slot open:

| Slot | XSD | What GLD puts there |
|---|---|---|
| `metadata` | `gmd:MD_Metadata` substitution group | `wml2:ObservationMetadata` |
| `phenomenonTime` | `gml:AbstractTimeObject` | `gml:TimePeriod` |
| `procedure` | `xs:any` | `wml2:ObservationProcess` |
| `result` | untyped (the profile says `TODO`) | `wml2:MeasurementTimeseries` |
| `qualifier` | a choice of SWE quality components | `swe:Category` |
| `NamedValue/value` | untyped | a coded value |
| `featureOfInterest` | abstract feature, always empty | a reference |

That is nine patches and two new patch kinds: `element` (the concrete element in an
open slot, walked in place) and `decode` (for untyped leaves), plus `reference`.
`gml:ReferenceType` and `swe:Reference` leaves read `@xlink:href`. The curation is
14 lines of JSON, against 75 lines of TS.

Compared with the current output, the XSD-faithful observation:

- carries `measurementInstrumentType`, `processReference`, `processType`,
  `interpolationType`, `gmd:contact` and `gmd:dateStamp`, which the hand-written
  curation never read;
- gives `value` as a `Measure` instead of a number plus a separate `unit`;
- gives the coded parameters as `Coded` instead of bare strings, and keeps `status`
  as its full URN instead of the tail;
- keeps the parameters as WaterML's generic `parameter: [{name, value}]` list,
  keyed by URN, instead of one field per parameter;
- uses the XSD's nesting and names (`phenomenonTime.beginPosition`,
  `result.point[]`).

It drops `observationId`, the observation's `gml:id`: the walker ignores
attributes everywhere.

The cost is size. A point is about 97 bytes of compact JSON today and 412 bytes
XSD-faithful; 302 without the six `swe:Category` fields GLD never fills. A real
GLD document has thousands of points per observation. For Parquet this does not
matter (the projection picks columns); for the webapp it does.

Everything outside `observation` is identical to the current output. Both GLD
fixtures validate against the IR.

## Units: from every value into the schema

Every `uom` in BRO's own XSDs is `fixed` on the element's type: 16 in CPT, 154 in
BHR-GT, 170 in BHR-G, 26 in GMW. Across all fixtures no measure field ever carries
more than one unit. A `Measure { value, uom }` therefore repeats a schema constant
in every value.

The walker now reads the fixed `uom` (`TreeNode.unit`, the same lookup as the fixed
`codeSpace`). The IR records it as `bro:unit` on a new decode, `quantity`: a bare
number in that unit. In TS the value is `Quantity<"kPa">`, a `number` branded with
its unit, so the unit stays visible to the consumer:

```ts
{ finalDepthBoring: Quantity<"m"> | null; sampleContainerDiameter: Quantity<"mm"> | null; taperAngle: Quantity<"deg"> | null }
```

`Quantity<"m">` is not assignable to `Quantity<"kPa">`, a plain number cannot pose
as a quantity, and arithmetic yields a plain `number`. At runtime the decoder checks
the document's `uom` against the fixed unit; on a mismatch it warns and yields
`null`, so a number is never returned in a unit other than its type names.

All CPT and BHR-GT fixtures still match the golden output, measure for quantity
(69 and 5318 values, no unit warnings). Of 168 measures in the two IRs, 167 are
quantities. The exceptions are GLD's WaterML point `value`, whose `uom` the XSD
does not fix and which stays a `Measure`, and CPT's curated dissipation
`penetrationLength`, which now restates its unit (`m`) in the curation because an
`add` fragment cannot refer to an XSD type. JSON size barely changes (−1% for
BHR-GT); the CSV blocks dominate.

What the brand does not give: the unit at runtime. A webapp axis label or a CSV
export needs it as data. The IR has it per field, so a generated `UNITS` map (or
the Frictionless field metadata) can carry it; the spike does not generate one.

## Cleanup: following the XSD everywhere

Once the XSD is treated as authoritative (only the CSV blocks and the slots BRO's
profiles leave open stay curated), the curation for all five types is:

| Type | Curation |
|---|---|
| CPT | 2 `element` (`gml:TimeInstant`), 2 `reference`, 2 `columns` (the SWE DataArrays) |
| BHR-GT | 6 `columns`, 13 `presence: omit` (the analysis and each lab determination: keyed only when performed) |
| BHR-G | none |
| GMW | none |
| GLD | 4 `element`, 3 `decode`, 1 `reference`, plus the qualifier `element` |

The patch kinds `hide`, `rename`, `flatten`, `array`, `default` and `add` had no
users left and were removed. The emitter writes BHR-G's `nitgCode` itself: field
names lowercase a leading acronym as a whole, so the codegen's only BHR-G rename
is a casing rule.

Walking BRO's OGC profiles for every type (not just GLD) needed two more walker
fixes and one emitter rule. An XSD `restriction` restates its content model, so the
walker no longer also walks the base type (CPT's observations restrict O&M and came
out with every field twice). A walked `gml:Point` is recognised by its shape (its
only field is `gml:pos`) and decoded as a location. Main's generated
`src/schemas/*-schema.ts` stay byte-identical with all walker changes.

`spike/diff.ts` lists every difference from the current output. All of them are
intended:

- **All types**: `standardizedLocation` (EPSG:4258, latitude first) has `x`/`y`
  swapped, so `x` is always easting/longitude. The list of latitude-first CRSs is
  in the IR as `bro:latitudeFirst`.
- **CPT**: the observations are generated. `measurements` is `cptResult` and
  `disResult` (row-for-row identical); `parameters` (25 booleans) is visible;
  `phenomenonTime`/`resultTime` are `{ timePosition }`; the unread O&M fields are
  present (null in BRO data). Rows are still sorted by penetration length: BRO
  stores them out of measurement order, and in every fixture with elapsed time,
  depth order equals time order. `dropEmptyRows` never fired and is gone.
- **BHR-GT**: the inherited names and shapes are gone (`usedMedium`,
  `determinationStep`, `consolidationStep`, `skemptonB_Coefficient`,
  `volumetricMassDensitySolidsDetermination`; particle-size fractions in their four
  groups under `basicParticleSizeDistribution`; `waterContentDetermination.determinationResult[]`
  keeps a second result; two 0..1 elements are objects, not arrays; optional stages
  inside a determination are `null`). All 797 particle-size values, 58 water
  contents and 11 settlement step lists are preserved in their XSD places.
- **GLD**: as in the GLD section.

One bug surfaced in the generic CSV decoder: BHR-GT declares
`blockSeparator=" "`, which reads back empty because attribute text is trimmed, so
every BHR-GT CSV decoded to one row. A separator attribute that is present but
empty now means "any run of whitespace". The hand-written decoder never read the
encoding and was right only because whitespace is the default.

## Step 4: a Python reader driven only by the IR

`spike/py/bro_ir.py` (about 320 lines of Python on lxml, plus a 45-line check
harness) reads BRO/XML using nothing but the IR. It has no knowledge of any BRO
type. `uv run spike/py/bro_ir.py --check cpt bhrgt bhrg gmw gld` reads every
fixture and compares the result with the TypeScript reader's output
(spike/out/<type>), type-strictly: all 31 fixtures of all five types are
identical, warnings included, on the first run.

The comparison is sensitive. Breaking the reader in one place fails the fixtures
that depend on it: no axis swap fails 29, a reversed unit check 29, ignoring
`omit` 18, no whitespace separator 6, no sort 4.

What this settles:

- **The IR is enough to read BRO in another language.** Nothing type-specific
  had to be ported; the Python reader implements the vocabulary once.
- **XPath 1.0 suffices.** lxml is an XPath 1.0 engine, and every XPath in the
  five IRs ran unchanged.
- **The spec is written down**: `spike/ir/READER.md` describes everything a
  third reader needs, including namespace version adaptation, the presence model
  and the CSV rules that so far lived only in TypeScript.

What it exposed: the TypeScript reader parses numbers as JavaScript does, taking
the longest numeric prefix (`12abc` is 12). The Python reader copies this to
match, but no fixture contains a malformed number (switching Python to strict
parsing fails nothing), so the behaviour is untested and should not be part of
the spec. READER.md leaves it open.

## Step 5: relational projection to Frictionless and Parquet

`spike/py/project.py` derives tables from the IR alone, reads documents with the
IR reader, and writes one Parquet file per table plus a Frictionless
`datapackage.json` (`spike/out/parquet/<type>/`). `spike/py/query.py` queries
them with DuckDB across documents and tables, taking units from the package.

The projection rules (our choices, separate from the IR): the registration
object is one row per document, keyed by `broId`; every array (objects, leaves or
a CSV block) is a child table named by its field path, keyed by the document's
`broId` (as `<root>_broId`) plus the position in each enclosing array; nested
single objects are flattened; a quantity is a number column with `bro:unit`, a
code is its code with `bro:domain`, a location is `_x`, `_y`, `_epsg` declared in
`bro:geometries`. A column is `required` (NOT NULL) only when the XSD guarantees a
value.

| Type | Documents | Tables (with rows) | Columns | Rows |
|---|---|---|---|---|
| CPT | 4 | 13 (5) | 204 | 4,924 |
| BHR-GT | 17 | 53 (33) | 639 | 165,491 |
| BHR-G | 3 | 86 (7) | 1,106 | 30 |
| GMW | 4 | 9 (6) | 131 | 14 |
| GLD | 2 | 14 (8) | 107 | 19 |

Frictionless validation (types, required, primary and foreign keys) passes for
CPT, GMW and GLD. Every BHR-G error comes from the synthetic fixture
`test_geological_borehole.xml`, which lacks mandatory elements. BHR-GT's only
error is a tooling artefact: frictionless-py reads Parquet through pandas, which
turns a null integer into NaN.

Validation found three things:

- **A duplicate document.** `BHR000000377186` is in both `bhr-gt/` and
  `bhr-gt-bma/`; the primary key caught it. The projection keeps the first copy.
- **`nillable`.** 109 XSD elements are mandatory but `nillable`, and BRO sends
  them empty with `xsi:nil` (`procedure`, `observedProperty`,
  `lowerBoundaryDetermination`, …). The walker now records it (`TreeNode.nillable`,
  `bro:nillable` in the IR); NOT NULL excludes those.
- **`voidReason` dates.** A mandatory BRO date can be a reason it is unknown
  (`onbekend`), which decodes to null, so date columns are never NOT NULL.

### The CSV columns are defined by BRO

Each CSV block names a SWE record definition (`swe:elementType`), and BRO
publishes them next to the XSDs: `bhrgtcommon/2.1/*.xml` (identical to 2.0) and
`cptcommon/1.1/*_record.xml` (documents still point to `cptcommon/1.0`, which is
no longer served). Each gives every column's name, unit and nil value. The XSD
itself types every block as a generic `DataArray`, so only these records say what
the columns are.

The curation now names the record for each CSV block; the emitter fetches it
(through the XSD disk cache) and the IR carries its columns, units and nil
values. Both readers warn when a document's `elementType` names another record;
no fixture does. There are no hand-written column lists left.

Against the hand-written rows this inherited from the first parser:

- **Row counts and values are identical** for all eight blocks; only names and
  completeness change. CPT's rows are unchanged and gain units
  (`coneResistance: Quantity<"MPa">`).
- **Dropped data is back**: consolidation blocks have four columns, and the old
  rows read two. 41,690 of 54,635 rows carry a `verticalStress` that was
  discarded.
- **Wrong names are gone**: the height blocks' second column is `verticalStrain`
  (%), not `height`; the triaxial and direct-shear columns take BRO's names
  (`verticalStress`, `shearStress`, `shearStrain`, `poreWaterPressureDifference`).
- **An invented column is gone**: the old direct-shear rows had a fifth column,
  `heightChange`, that was null in all 35,435 rows. The record and the data have
  four.

One fixture is removed: `bhr-gt/BHR000000377186.xml` was a pretty-printed copy
of `BHR-GT-BMA/BHR000000377186.xml`; the tests that used it load the other copy.

## Audit: what is curated, missed or changed

Three checks over all five types, after the cleanup.

**Missed content.** `spike/py/coverage.py` reads every fixture with the IR
reader while recording each element text and attribute it reads, and lists what
it never reads. No element text in any real BRO fixture goes unread. The
unread attributes are document-local ids (`gml:id`, e.g. `BRO_0007`),
`xsi:nil`, `xsi:type`, `xlink:type="simple"`, the `codeSpace` of empty (nil)
codes, the record links (`elementType/@xlink:href`; the record is checked by
name), GLD's ISO `codeList` on `CI_RoleCode`, and one `gco:nilReason`. Two were
real gaps and are now read: the CSV `decimalSeparator` (a document with `,`
would have been misread silently) and the stated row count
(`elementCount/Count/value`), which both readers now compare with the decoded
rows; it would have caught the whitespace-separator bug at once.

**Changed names.** Of 1,819 fields across the five IRs, one output key differs
from its XSD element name beyond the first letter's case: `nitgCode`
(`NITGCode`), from the acronym rule.

**Curation.** The `reference` patches (`featureOfInterest`) became a walker rule:
an object the walk finds no fields in is read as its `xlink:href`. Output is
unchanged. What is left cannot be derived from the XSD: CPT 4 patches (2 name a
SWE record, 2 fill `phenomenonTime`), BHR-GT 19 (6 name a SWE record, 13 drop the
key of an analysis or determination not performed), GLD 9 (open O&M/WaterML
slots, untyped parameter values and the observation ID), BHR-G and GMW none.

**What decoding gives up, deliberately**: a `voidReason` date (`onbekend`, 3 in
the fixtures) is `null`; an `xsi:nil` element and an absent one both give
`null`; `gml:id`s are not read, including GLD's `observation_175618`, which looks
like a BRO observation number.

**PoC leftovers outside the spike**: `test/fixtures/bhr-g/test_geological_borehole.xml`
is invented. Its root `BHR_G_CompleteReport` does not exist in any BRO XSD
(the registration object is `BHR_G_O`), `anthropogenic` carries a `codeSpace`
the XSD does not give it, and `sandMedianClass` sits under `soil`, where BHR-G
has no such element. It is BHR-G's main test fixture (`fixtures.bhrG.dispatch`,
about 10 tests). `docs/BRO-BHR-G.md`, `docs/BRO-BHR-GT.md` and `docs/BRO-XML.md`
describe the same fictional `*_CompleteReport` roots. The docs and tests on main
also still use the first parser's names (`determinationSteps`, `cellPressure`,
`measurements`, …); they move with the adoption.

## Follow-up decisions

**Unknown dates are marked, not null.** A BRO partial date may give
`<brocom:voidReason>onbekend</brocom:voidReason>` instead of a date. That was
`null`, the same as an absent date. Now it is `{ voidReason: "onbekend" }`
(`bro:voidReason` in the IR; the allowed reasons come from the XSD enumeration,
so the TS type is `string | { voidReason: "onbekend" } | null`). In Parquet it is
a `<name>_voidReason` column beside the date column. Three values in the fixtures
change: CPT `finalProcessingDate` once, BHR-G `boringEndDate` twice.

**GLD observations carry their ID.** Most `gml:id`s are document-local labels
(`BRO_0007`), and BRO says it does not store them. The exceptions in GLD are the
observation, observation process and time series IDs, which the supplier assigns
and BRO stores; the observation ID ("observatie ID") is unique within the GLD,
cannot be changed, and addresses one observation in BRO's REST API
(`/gm/gld/v1/objects/{broId}/observations/{observationId}`). The GLD curation
reads it into `id` (patch `"observation": { "id": true }`). Sources: the GLD
catalogue (docs.geostandaarden.nl/bro/gld, §5.3.5.1) and the GLD output message
catalogue (bro-productomgeving.nl, §3.2.3).

**The synthetic BHR-G fixture is gone.** `test/fixtures/bhr-g/test_geological_borehole.xml`
is deleted and the BHR-G tests use `BHR000000398575` with its real values. BHR-G's
Frictionless package now validates.

**Reference codes are JSON, shared by every reader.** The descriptions of BRO's
codes lived only in `src/reference-codes/`: 289 generated TypeScript modules that
no other language can read. `spike/refcodes.ts` writes the same codelists (same
domains, same version choice) as `spike/refcodes/<domain>.json`, one per codelist,
named after its URN (`urn:bro:gmw:SockMaterial` → `gmw.SockMaterial.json`). Each
keeps what BRO's refcodes API gives: the codes in order, the description, and
whether the code is allowed under IMBRO and IMBRO/A (which main dropped). The
codelists stay out of the IR on purpose: BRO adds codes without a new XSD, so a
JSON Schema `enum` would reject valid documents. The IR names the codelist
(`bro:domain`); the codelists are a separate, refreshable resource.

All three consumers read them. TypeScript's `describe` (`spike/describe.ts`, over a
generated `refcodes/index.ts` of JSON imports) gives the same result as main's for
all 7,277 coded values in the fixture outputs, as does Python's `describe` in
`bro_ir.py`. The projection writes the codelists a package's code columns use as
one `refcodes` table (`domain`, `code`, `description`, `imbro`, `imbroA`), so a
code's meaning is a join on the column's `bro:domain`; `query.py` shows it.
Every document's codeSpace equals the codelist the XSD fixes for its element.

Two codes have no description. `urn:bro:RegistrationStatus`, the codeSpace every
document gives its registration status, is not a codelist BRO publishes: the API
has one per type (`urn:bro:cpt:RegistrationStatus`, `urn:bro:gmw:…`). Main's
`describe` has never resolved it either. And `rvs` (GMW tube material) is not in
the codelist; it appears only in `GMW-synthetic-geoohm.xml`, another synthetic
fixture.

**CPT leaves out the O&M elements BRO does not use.** CPT's cone penetration
and dissipation tests are OGC Observations & Measurements (ISO 19156)
observations. BRO keeps its messages valid against the OGC standards, so the
BRO-wide O&M profile still allows `metadata`, `parameter`, `relatedObservation`,
`validTime` and `type`, and requires `procedure`, `featureOfInterest` and
`observedProperty`. The CPT interface description (Koppelvlakbeschrijving
Uitgifteservice CPT, §10.1) says only `phenomenonTime` and `resultTime` are used;
`relatedObservation` is not; `procedure`, `featureOfInterest` and
`observedProperty` are not used and are sent as `xsi:nil`; "De overige elementen
zijn optioneel en kunnen in een XML bericht weggelaten worden." The CPT curation
lists those 16 fields (8 per observation) under `notUsed`, with that citation,
and the IR leaves them out. No fixture had any value in them. The CPT package
goes from 13 data tables, 8 always empty, to 5: `cpt`, `cptResult`,
`dissipationTest`, `disResult`, `removedLayer`.

CPT is the only type this applies to. BHR-GT, BHR-G and GMW contain no O&M at all,
and GLD is built on O&M and fills `metadata`, `parameter` and `procedure`. Their
interface documentation (berichtencatalogi) has no list of unused elements.
BHR-G's 87 tables come from its own XSD's repeatable elements.

**Field definitions come from the XSD.** BRO generates its XSDs from its UML
information model with Imvertor, which writes each element's definition into its
`xs:documentation` as "Definition: … Explanation: …". The IR carries the
definition as `description` and the explanation as `bro:explanation`, in Dutch as
BRO writes them. Only the element's own annotation is used; a type's annotation
describes the type (GML's "This property type is not provided directly by GML"),
not the field. Coverage is BRO's: BHR-G 850 of 939 fields, BHR-GT 225 of 553, GLD
16 of 84, GMW 3 of 129, CPT none (cptcommon and dscpt have no annotations).

**BRO issues one schema version per type, and BHR-G was behind.** BRO's public
API returns every registration in the current version, older ones converted:
CPT000000061388 comes back as CPT 1.1, and the endpoint of an older BHR-G version
does not exist. Older versions only occur in files saved earlier, so one IR per
type, built from the version BRO issues, is enough. BHR-G release 3.2.0 moved its
namespaces from `.../dsbhrg/3.1` and `.../brocommon/3.0` to major-only `.../3`,
so minor versions now change within one namespace. The BHR-G IR was built from
3.1; it is now built from `dsbhrg/3`. Against 3.1 it adds 13 fields (`uuCode`,
`soilNameBerendsenStouthamer`, `geologicalSoilNameInterpreted`,
`gravelContentClassTo50`, `sandMedianClass50to2000`, the last four at each soil
level), makes 31 fields nillable (depths such as `boredInterval[].beginDepth`)
and rewords 135 explanations; it removes nothing. Both BHR-G fixtures, one in the
3.1 and one in the `/3` namespace, read the same as before with the new IR. To
build from `/3`, the emitter now binds its prefixes to the namespaces the loaded
XSDs declare (`adaptNamespacesToDocument`), not to the library's constants. The
library's own BHR-G schema is still generated from 3.1.

The IR records the release it was built from in `bro:source.version` (the XSD's
`version` attribute, `3.2.0`), since a major-only namespace no longer shows it.
`refcodes.ts` takes each type's codelists in the newest version at or below that
release, so codelists follow the IR instead of a table of their own. For BHR-G
that moved 114 codelists from 3.1 to 3.2, adding 15 codes in 6 of them (such as
`fysischGeografischStandaardArchief` and `UU_LLG_BerendsenStouthamer2001`) and
changing none. `check-versions.ts` compares each IR's release with the newest one
on schema.broservices.nl and exits 1 when an IR is behind; the directory of
BHR-GT 2.0 holds a schema with release 1.99.1.

Both readers now read numbers by the same rule: the TS leaves `number`,
`integer`, `measure` and `quantity` and the GML coordinates in `spike/decoders.ts`
take only text that is wholly a number, as Python does, instead of the longest
numeric prefix (`parseFloat`). The output of all 29 fixtures is unchanged.

## Comparison

| Question | Current (`TreeNode` → TS producers) | IR (JSON Schema + `bro:`) |
|---|---|---|
| Where the parse knowledge lives | Generated TS plus curation as TS code | One JSON file per target; curation is data |
| CPT curation | `cpt-curation.ts`, 152 lines | `cpt.curation.json`, 6 patches (2 name a SWE record) |
| BHR-GT curation | `bhrgt-analysis.ts`, ~745 lines | `bhrgt.curation.json`, 19 patches (6 name a SWE record) |
| CPT measurement columns | Listed in `cpt-curation.ts` | Derived from the XSD `<parameters>` flags |
| Row types | Derived from the column lists | Emitted from the IR's row `$defs` |
| Code to add per language | A full port of the producers and curation | A reader for 9 decodes, `object`/`array`, presence and one `columns` decoder |
| GLD curation | `gld-curation.ts`, 75 lines | `gld.curation.json`, 9 patches |
| BHR-G / GMW curation | one rename / none | none |
| Validating any implementation's output | Not possible | Ajv (or any JSON Schema validator) against the IR |
| TS emitter | `codegen-schema.ts`, 259 lines | `ir-to-ts.ts`, 125 lines, plus `decoders.ts` (91 lines) at runtime |
| IR emitter | — | `emit-ir.ts`, 351 lines, plus `vocabulary.ts` (129 lines) |

## Observations

The output model nulls every leaf, so `required` and nullability in the schema
cannot carry XSD mandatoriness. `bro:occurs` keeps it. The relational projection
will need it for `NOT NULL`.

Partial dates fit through a custom format (`bro-date`), which Ajv checks.

Nested objects are anonymous in the generated producers. The current code exports
named types such as `DissipationTest`, `RemovedLayer` and the 30-odd BHR-GT
determination types. Adding a `title` to those nodes in the IR would let the
emitter name them; the spike does not do this yet.

`emit-ir.ts` copies the leaf type rules from `codegen-schema.ts`. If the IR were
adopted, `codegen-schema.ts` would read the IR instead, and the rules would live in
one place.

The generic `columns` decoder drops one behaviour of the hand-written CPT one: the
warning for a non-`.` decimal separator. None of the fixtures trigger it, so the
comparison could not catch it. A `decimalSeparator` field in the decoder spec
would restore it.

The decoder spec and the patch semantics need a precise written definition before
a second language implements them. Examples: `includeWhen` is compared
case-insensitively, a skipped flag skips that CSV position, `sortBy` is numeric
ascending, and a flattened array reads its first item.

Namespace version adaptation (re-pointing prefixes to the versions a document
declares) is runtime behaviour in `SchemaParser`, not something the IR describes.
Every runtime needs it.

## Not yet tested

GeoParquet geometry instead of `_x`/`_y`/`_epsg` columns. Custom producers have no
warning sink in TS (the record check uses `console.warn` there).
