import { coreDocumentFixture, homebrewDocumentFixture } from './content-fixtures.testing';
import { validateCoreDocument, validateHomebrewDocument, validatePrereleaseDocument } from './content-schema';

/** Load the real generated modules before timing individual import and replay cases. */
export async function warmContentSchemas() {
  await validateCoreDocument(coreDocumentFixture('feats.json'), 'feats.json');
  await validateHomebrewDocument(homebrewDocumentFixture({}), 'brew.json');
  await validatePrereleaseDocument(homebrewDocumentFixture({
    _meta: { sources: [{ json: 'XUATESTPlaytest' }] },
  }), 'playtest.json');
}
