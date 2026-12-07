/**
 * `describe` over the JSON codelists in spike/refcodes: the official description
 * of a coded value, looked up by its own codeSpace.
 */
import { CODELISTS } from "./refcodes/index.js";

export interface Codelist {
  uri: string;
  name: string;
  version: string;
  source: string;
  codes: { code: string; description: string | null; imbro: boolean; imbroA: boolean }[];
}

const byCode = new Map<string, Map<string, string | null>>();

function codesOf(uri: string): Map<string, string | null> | undefined {
  let codes = byCode.get(uri);
  if (!codes) {
    const list = CODELISTS[uri];
    if (!list) return undefined;
    codes = new Map(list.codes.map((c) => [c.code, c.description]));
    byCode.set(uri, codes);
  }
  return codes;
}

/** The official description of a coded value, or `null` when it is absent or unknown. */
export function describe(coded: { code: string; codeSpace: string } | null | undefined): string | null {
  if (!coded) return null;
  return codesOf(coded.codeSpace)?.get(coded.code) ?? null;
}
