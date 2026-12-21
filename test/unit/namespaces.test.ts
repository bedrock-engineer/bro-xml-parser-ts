import { describe, it, expect } from 'vitest';
import { namespaceFamily } from '@/namespaces';

describe('namespaceFamily', () => {
  it('strips a major.minor version suffix', () => {
    expect(namespaceFamily('http://www.broservices.nl/xsd/dsbhrg/3.1')).toBe(
      'http://www.broservices.nl/xsd/dsbhrg'
    );
  });

  it('strips a bare-major version suffix', () => {
    expect(namespaceFamily('http://www.broservices.nl/xsd/dsbhrg/3')).toBe(
      'http://www.broservices.nl/xsd/dsbhrg'
    );
  });

  it('leaves a version-free URI unchanged', () => {
    expect(namespaceFamily('http://www.w3.org/1999/xlink')).toBe(
      'http://www.w3.org/1999/xlink'
    );
  });
});
