// Node-specific test setup
// Ensure the peer dependencies of the xmldom adapter are available
export {}; // ensure this file is a module (top-level await requires it)

try {
  await import('@xmldom/xmldom');
  await import('xpath');
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  throw new Error(
    `Failed to load Node dependencies: ${message}. ` +
      'Please ensure @xmldom/xmldom and xpath are installed.'
  );
}
