# wayfinder media and canvas review

Use synthetic files and disposable recipients throughout. Keep the previous candidate for comparison. The trial runs offline and all send actions in it use a mock.

| Work | Decision | Acceptance check |
| --- | --- | --- |
| Nested HTML | Keep scripts-only isolation. Offer workspace opening where the host supports it and a download of the original HTML as inert bytes. | In **nested**, reproduce the page error, download the synthetic original, then open it locally. Verify Playing, Explore and Replay. Never give a downloaded document the host origin. |
| Video | Use the confined file reader. Set byte limits in `shared/preview-limits.ts`. | In **media**, play MP4 and WebM, seek, change speed, open separately, enter and exit fullscreen, close and reopen. Exercise the packaged RPC with a 14 MiB H.264 clip. |
| Composer | Use the browser top layer, follow the visual viewport and keep the canvas mounted. | In **mixed**, keep a multiline composer draft and a separate canvas note. Shrink the viewport, rotate, restore, reach the last tool, close and reopen. Repeat with the installed mobile keyboard before calling device coverage complete. |
| Selection | Count every selectable section, including prose. Derive UI labels from the parsed expressions. | In **mixed**, jump from the last table to the two-file card. Advance to the timeline and go back. Confirm the draft returns and the table names remain distinct. |
| Feedback | Choose an existing session by project, workspace, title or ID. Remember its ID for the originating session in memory. Send only the product note with routing and receipt information. | Choose a fixture destination. Check the full ID, switch back and forth, disconnect, then copy the retained note. Verify duplicate operations dispatch once and uncertain receipts check the chosen recipient. No automatic session or worktree creation. |
| Recovery | Distinguish size, read, source rejection, playback and page failures. | In **refused**, check size and unsupported source errors. In **media**, toggle fail requests, retry with requests enabled and inspect recovery. |

## Local checks

With `HOST_SRC` pointing to Paseo's `packages/app/src`, `CHROME` pointing to Chromium and FFmpeg on PATH, run

```sh
npm run typecheck
npm test
CANVAS_TRIAL=1 MEDIA_TRIAL=1 HOST_SRC="$HOST_SRC" npm run trial
node trial/media.mjs
OUT="$(mktemp -d)"
export OUT
node trial/canvas.mjs
node trial/transport.mjs
```

For the packaged check, use the network-isolated invocation in `wayfinder/update/verify.sh` with a disposable home. Pass absolute paths to the synthetic trial HTML and Chromium as the third and fourth arguments to `wayfinder/evidence/daemon.mjs`. The optional browser bridge exposes only the generated clip. It verifies bytes across the local daemon and worker in desktop and mobile-emulated Chromium. It does not exercise a phone relay, a physical keyboard or a signed-in host.
