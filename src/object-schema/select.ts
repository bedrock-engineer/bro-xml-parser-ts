/**
 * The types of reading part of a BRO entry: a mask in the shape of the entry's type
 * says which fields to read. `true` takes a field whole; an object takes some of
 * its fields, and of each item of an array. {@link parseEntry} reads by a mask.
 */

import type { Coded, Location, Measure, VoidReason } from "./values.js";

/** Values that are read whole: a mask can take them, not part of them. */
type Whole = string | number | boolean | Coded | Location | Measure | VoidReason;

/** The object a field holds, without `null`, and the item of an array. */
type Inner<T> = NonNullable<T> extends ReadonlyArray<infer I> ? NonNullable<I> : NonNullable<T>;

/** A mask for a field of type `T`: `true`, or, for an object, a mask for some of its fields. */
export type Mask<T> = [Inner<T>] extends [Whole]
  ? true
  : true | { [K in keyof Inner<T>]?: Mask<Inner<T>[K]> };

/**
 * `M` with every key that `T` does not have set to `never`, so that a mask with a
 * misspelled field is an error where the field is.
 */
export type Exact<T, M> = M extends true
  ? M
  : { [K in keyof M]: K extends keyof Inner<T> ? Exact<Inner<T>[K], M[K]> : never };

/** The part of `T` that mask `M` selects: the selected fields, with their docs, in the order of `T`. */
export type Selected<T, M> = M extends true
  ? T
  : null extends T
    ? Selected<NonNullable<T>, M> | null
    : T extends ReadonlyArray<infer I>
      ? Array<Selected<I, M>>
      : { [K in keyof T as K extends keyof M ? K : never]: Selected<T[K], M[K & keyof M]> };
