/**
 * An object schema as the library ships it: bedrock-parsers' object schema of one
 * BRO type, with only what the reader reads, and what the library needs to know
 * about it.
 */

import type { BROType } from "../types/index.js";
import type { SchemaNode } from "./reader.js";

declare const OBJECT: unique symbol;

/** The object schema of BRO type `K`, which reads entries of type `T`. */
export interface ObjectSchema<K extends BROType = BROType, T = unknown> {
  /** The BRO type it reads. */
  readonly broType: K;
  /** The namespace of the dispatch documents it reads, such as `http://www.broservices.nl/xsd/dscpt/1.1`. */
  readonly namespace: string;
  /** The release of BRO's XSD it was generated from, such as `1.1.1`. */
  readonly release: string;
  /** The object schema itself. */
  readonly node: SchemaNode;
  /** The type of what it reads; only for TypeScript. */
  readonly [OBJECT]?: T;
}

/** The type of what an object schema reads. */
export type ObjectOf<S> = S extends ObjectSchema<BROType, infer T> ? T : never;
