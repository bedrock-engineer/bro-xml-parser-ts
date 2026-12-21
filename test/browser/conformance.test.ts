/// <reference types="vite/client" />
/**
 * The conformance documents parsed with the BrowserXMLAdapter, in a real browser:
 * native DOMParser and document.evaluate must give what bedrock-parsers gives.
 * The documents are loaded through Vite, as there is no file system here.
 */
import { describe, it, expect } from 'vitest';
import { parse } from '@/browser';

const files = import.meta.glob<string>('../conformance/*/*.{xml,json}', {
  query: '?raw',
  import: 'default',
});
const load = (path: string): Promise<string> => files[path]!();

const documents = Object.keys(files)
  .filter((path) => path.endsWith('.xml'))
  .map((path) => [path.replace('../conformance/', '').replace(/\.xml$/, ''), path] as const);

describe('BrowserXMLAdapter against bedrock-parsers', () => {
  it.each(documents)('%s', async (_name, path) => {
    const base = path.replace(/\.xml$/, '');
    const { broType: _broType, meta, ...object } = parse(await load(path));

    const warnings = `${base}.expected-warnings.json` in files
      ? JSON.parse(await load(`${base}.expected-warnings.json`))
      : [];
    expect(meta.warnings).toEqual(warnings);
    expect(object).toEqual(JSON.parse(await load(`${base}.expected.json`)));
  });
});
