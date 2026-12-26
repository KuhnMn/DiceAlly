# Test audit and working checks

## Default checks

`npm test` runs the small core group directly in Node. Use `npm test -- --list` for its current file list.
Use `npm run test:all -- --list` for the whole suite. The list comes from the same catalog used by the runner.

The group covers health/rest operations, slot/resource spending, level/stat calculation, character identity and detached copies, save/reopen/preview handling, synchronization/conflicts, error presentation, search ranking, speed and bounded lazy-module retry. The selection is explicit in `scripts/test-catalog.mjs`, and a tooling test verifies that its files exist and remain Node-compatible.

This is a safety net, not a claim that Compendium rendering, Bastions or all import schemas have been checked. For a feature change, also use the affected checks.

## Check only the affected area

```sh
npm run test:changed -- --list
npm run test:changed
npm run test:changed -- --base origin/main --list
npm test -- src/app/content/homebrew-updates.spec.ts
npm test -- src/app/content/content-import.component.html
```

Explicit spec paths skip the import graph scan. A misspelled spec path fails the command before any tests run.
Changes to the shared test setup select the corresponding runner.

Without paths, changed selection includes staged/unstaged changes and untracked files. `--base` compares the current working tree with a Git revision. A clean tree falls back to the quick group. Explicit paths allow checking an already committed change without pretending it is uncommitted.

The planner follows relative imports, re-exports, dynamic imports, worker URLs, templates and styles to their transitive test consumers. Schema/shared build configuration changes conservatively select the full product suite. Documentation-only changes select no product tests. Production files without discovered test consumers are reported explicitly: absence of a matching test is not proof of correctness. This is a static import-graph heuristic, not runtime coverage or a replacement for engineering judgment about indirect behavior.

For example, changing the Homebrew update helper selects its unit tests and the Game Data UI tests. A cross-cutting change to the shared character document will naturally select more consumers.

## Test environments

- Pure behavior tests use Vitest in Node with `scripts/test-node-setup.ts`.
- Angular tests share a jsdom dialog shim and an isolated repository provider in `scripts/test-ui-setup.ts` and `scripts/test-ui-providers.ts`. Production always resolves the account repository. The test runner disables native Node web storage for the Angular child process when supported.
- Import suites that read all three profiles load the generated validators in `beforeAll` with `warmContentSchemas()`. Each case still runs validation with the normal timeout.

## Broader checks when justified

```sh
npm run test:unit
npm run test:ui
npm run test:all
npm run test:tools
```

All ordinary behavior/data files run directly in Node. Tests needing TestBed, DOM or browser storage use Angular's compiler/runner. The catalog automatically assigns every spec to one runner, so adding a test does not silently remove it from full coverage. `test:all` runs Node first, Angular second, then the test-tooling and release-asset checks; it stops on failure.

A full check is justified for shared document/migration, synchronization/security, schema, or test/build infrastructure changes. A local UI/behavior fix ordinarily needs only its relevant checks. Schema tooling and Firebase-emulator security tests remain separate specialist commands; run them when those contracts change.

For repeated work on one UI file, keep its compiler alive:

```sh
npm run test:ui -- src/app/sheet/spell-cast-control.component.spec.ts --watch
```

Do not watch both runners through one invocation. Avoid a production build just to validate test-only changes. Deployment already creates a fresh production build.

## Schema cache and correctness

Test commands fingerprint all local schema inputs, generator helpers and the dependency lock, and verify the actual generated output hashes. An unchanged cache skips generation. Missing/edited outputs or changed inputs force generation; timestamps alone never decide validity. A missing cache after checkout generates once. The stamp lives under ignored `.angular/cache` and is not committed.

`npm run schemas:generate` still explicitly regenerates, and `npm run schemas:check` still recomputes and checks reviewed artifacts. Deployment continues its authoritative generation/build path.
