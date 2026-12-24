# journal and maps

In **journal**, choose an area and record an **experience**, **friction**, a **change**, a **retest** or a **challenge** to an explanation. Choose **Save privately**. Open **entries** to see the full record or **memories** to see only earlier builds and map versions. Choose **continue** on the original observation to record what changed. Continue a change to retest it. The original stays intact.

Each entry records the time and both source revisions. There is no passive tracking. Use `wayfinder map show daily` to find the current basis and areas and `wayfinder map history daily` to read across builds. The workshop area uses the stored key `delivery`. In order, the five kinds above use `tried`, `friction`, `changed`, `retested` and `challenge`. Supply a previous entry uid in `follows` to link updates from the terminal.

Pull **maps** on the wayfinder star or in the agent panel. The route **wayfinder · journal** uses this package’s actual save, follow-up and restart code. The previous delivery rehearsal is archived. Follow a path to a station, reveal its explanation and inspect the source. Follow a link forward to a consumer or back to the station you came from. Record what you tried and its environment. A challenge records the counterexample. Notes are private to this delivery profile and do not approve anything. A draft is editable before sending.

Run `wayfinder map --help` for the CLI. The included example imports from the sleight Git checkout at the pinned historical revision. Use an isolated WORKSHOP_CONFIG during testing.

    wayfinder map import examples/sleight.json /path/to/sleight
    wayfinder --json map show sleight switch
    wayfinder map record sleight switch BASIS '{"kind":"tried","text":"Followed the replacement request through to its consumer."}'
    wayfinder map history sleight
    wayfinder map export sleight private.html

Use the full basis returned by show. Add an optional context and author to the entry. `history MAP BASIS` reads the archived snapshot behind a prior entry. Use a new output filename every time. The offline copy contains source excerpts, claims, gaps and trial ID if supplied. Check it before sharing. It omits notes, checkout locations and agent IDs. It cannot check freshness after export.

## Session marks

Choose **mark** in the workshop, sketches, conversation panel or under an interactive reply. Use **draw** to freeze the displayed sketch or review. Drag with a mouse or finger, undo individual strokes and choose **keep drawing** to attach the annotated view. On supported web clients, **draw on screen** lets you choose another window or tab for one still. For trial feedback sent to the author, use **Draw** on the image or live proof itself. On supported web clients, **speak** records the microphone and **record screen** records the selected screen or window without audio. Review the clips before saving. A mark holds up to eight files and 6 MiB total. **Omit session details** removes the context line. Check recordings separately for anything private.

Closing a mark keeps the draft in that view. Browser text and kept attachments survive a reload within the same tab and active link when tab storage permits. An unfinished stroke or recording does not. Reload starts with private delivery selected. Chat retains a bounded set of drafts while the plugin stays loaded. Save a journal entry to keep it across restarts. **Save in journal** keeps it on the Paseo host under the daily journal, separate from trial verdicts. Where a composer is available, **add to conversation draft** inserts the note and the paths to its files. Only an agent with access to that host can read those paths. You choose when to send it.

In a focused ready trial or its linked map, choose a recipient and intent before reviewing the mark. The same **save and send** action is available in the browser. It uses the workshop feedback receipt. A map with no trial cannot send to a world. In the journal, previewing an entry for the named conversation only prepares a draft. The map **wayfinder · journal** links the mark handler to the lost-receipt test. Follow both paths to see why a saved entry alone says nothing about delivery.

## Authoring

Use the example as a manifest. Give it a stable id, a full Git commit, the scope, a station for each decision or operation, and labeled transitions (main, branch, handoff, retry). A position is a column (0 or 1) and row. Omitting positions stacks stations. Each source has a relative path, symbol and either a 1-based inclusive span or an exact unique anchor string. An anchor resolves to its enclosing lines. Mark test sources with test=true. A question hides the explanation until requested. A gap records what remains unknown. Confirm the consumers and failure exits against Git. A matching excerpt alone never verifies the explanation.

Append the candidate ID to import to bind the route to the current matching commit, agent, run, feedback and parent. Reimport after changes. A different checkout, dirty files or a missing revision describe the relationship to a pinned snapshot. Even on a clean checkout all conclusions remain scoped to the cited material. A changed trial blocks new notes against the earlier trial. A new basis leaves prior entries in history. Anyone with access to this daemon profile can read the notes. Author labels are self-reported.

An optional `github` field such as `owner/repository` adds a copyable revision and line URL to each excerpt. The owner supplies that mapping. No remote is contacted to verify it. These URLs travel in offline exports. A linked trial shows the responsible agent, stage and receipt state at import. Only an Entire binding that matches the commit is displayed. Private binding and agent fields are omitted from the exported page. A pending receipt withholds the conversation preview. Inspect the original delivery in the workshop before deciding how to proceed.

## Map review findings

Run `wayfinder map review-schema` to see the JSON Schema for the installed version. The source is `wayfinder/worlds/map-review.ts` in the wayfinder repository. The review prompt, findings view, correction request and CLI share that definition.

**Review map** asks the agent to produce the findings. You can choose **Flag in journal** to save the evidence at a station, then **Apply explanation** on an editable map to change that station’s explanation. Earlier snapshots and notes remain available.

For agents, use `wayfinder map show MAP` to find the current basis and the exact keys in `route.stations`. Return an array of up to 50 findings. Use `[]` if none are supported. This example uses a fictional revision.

```json
[
  {
    "station": "checks",
    "evidence": "At revision abc1234, workshop.json line 5 runs only true. The station says it runs the test suite.",
    "method": "The configured check exits successfully without running the test suite."
  }
]
```

Each finding requires exactly those three fields. Evidence and proposed wording must contain text after trimming. The schema checks the format. A reviewer still needs to check the claim against the cited source.

If you see text without correction controls, check the array against the installed schema and confirm the station key exists. If the map basis changed, start a new review against the current map.
