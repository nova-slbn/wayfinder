# Development and verification

The canvas renderer and the standalone viewer share the runtime contract in `shared/runtime.ts`. The release builder emits two isolated browser scripts from `runtime/build.mjs`. Only a sketch requesting React or making a recognized direct ReactDOM mount gets the first script. A JSX script also gets the compiler. The header does not provide dependencies to nested documents. A saved source file stays unchanged. A standalone HTML export intended for other browsers needs its own bundled dependencies.

Use inline HTML and CSS with JavaScript or a `text/jsx` script after the root element. JSX modules run in order after the document has loaded. Imports can use react, react-dom and react-dom/client. See `runtime/fixture.html`. Keep frame access isolated. Exchange messages using postMessage and verify the source and message shape on receipt.

The short session instruction points to `wayfinder_guide`. The agent can ask for medium-specific requirements and privately call `wayfinder_check` with HTML, viewport width, reducedMotion, CSS clicks and exact visible expectText. The check uses a temporary browser profile in new Linux user, network and PID namespaces. It reports missing prerequisites as unavailable. It cannot certify appearance, physical devices, timing beyond the check or any input the agent did not exercise. A successful load without an outcome assertion carries a warning.

The checkout includes workshop sources under `workshop/`. The interface is the star in `wayfinder/star/`: one folded object whose points unfold into sketches, workshop, library, journal and maps. It draws the workshop itself from the archive's contracts. The builder applies the host-specific wording and policy guards from `wayfinder/worlds/policy.ts` to the same pinned archive for the worker and launchers. The build fails when an expected binding is missing. Protocol names, recipe names and existing data paths are stable. Internal genui keys keep existing conversations readable.

## Checks

- `npm run typecheck` checks both TypeScript projects. `npm test` exercises the renderer, practice library, permissions, session hooks and disposable repair path.
- `npm run test:workshop` runs the workshop integration suite. The desktop fixtures require runtime kits and the AppImage kit in the workshop deck tools directory or WORKSHOP_TEST_KITS. Keep the optional kernel exhaustion tests off for routine use.
- `node wayfinder/star/preview.mjs` builds an offline preview of the star on a mock host, or of a built package with WF_PACKAGE set. `node wayfinder/star/journeys.mjs [package]` walks every destination at phone and desktop size.
- For browser checks set CHROME and WAYFINDER_CHROME to a local Chromium executable. The private checker can also discover Chromium in the local Playwright cache. `node runtime/test.mjs dist/package` exercises the packaged runner. Set HOST_SRC to the matching Paseo app source directory for the web host projection.
- The Traverse verification script runs the conversation, browser, CLI, private agent tool, media, permission and daemon checks. It needs FFmpeg, the Paseo CLI, jq and Linux namespaces. See TRANSITION.md for the release procedure.
