import { CHARACTER_REPOSITORY } from '../src/app/characters/character-repository';
import { IndexedDbCharacterRepository } from '../src/app/characters/indexeddb-character-repository';

// Tests use the fixture database. The application always uses the signed-in account's repository.
export default [{ provide: CHARACTER_REPOSITORY, useFactory: () => new IndexedDbCharacterRepository() }];
