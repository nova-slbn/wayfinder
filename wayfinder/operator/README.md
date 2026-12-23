# wayfinder

In Paseo, open **wayfinder**. It is one folded star: pull a point to unfold sketches, workshop, library, journal or maps beside the work, pull it again to fold it away, and choose **all** to see every point at once. Open the canvas to mark a selection, request another interpretation or save work to your local library. Improve wayfinder opens a separate repair session. Pull **workshop** for trials, memos, versions and worlds. Pull **sketches** to return to your sketch. The settings mark sits at the end of the small ribbon that also folds the star. Both views use the same delivery records as the CLI.

## Where to find things

- The **workshop** is where you develop and deliver changes. Open **worlds** to see your software projects. See [map review findings](MAPS.md#map-review-findings) for the correction format and an example. Git repositories, Entire projects, `workshop.json`, and existing `assembly.json` recipes keep their existing names.
- In **maps**, each **station** marks a place on a world’s map.
- Open **trials** to try a proposed change, inspect its **reports** and send feedback. **history** keeps the feedback for that candidate with the revisions that followed.
- Read observations you set aside during a trial in **memos**. Use **versions** to return to an earlier filed desktop build.
- **journal** records how the work went for you. Choose **memories** to see entries from earlier builds or earlier versions of a map.
- **departure** is the [preparation for independent distribution](DISTRIBUTION.md). It is a review process. It has no publish button.
- A **sketch** is an interactive creation. Open **library → synthesis → edit a sketch** to experiment with HTML or use the **gallery** of UI components. The personal library holds your saved work and lessons.

Use `/wayfinder-library` to open the personal library and `/wayfinder` for an individual chat. The `assembly` launcher remains available.

Open [journal and maps](MAPS.md) to record a first attempt, inspect the code behind a decision or follow up after a fix. The [transition guide](TRANSITION.md) covers switching an existing host and returning to its prior setup.

## Start in conversation

Install the candidate folder with `paseo plugin install /absolute/path/to/wayfinder` on a test daemon with trusted plugins enabled. Open wayfinder and pull sketches to try Sleeve movement. An agent can answer with ordinary text or render a sketch using the chat tool. Neither route requires a repository.

## Open a trial from a browser or Hermes Desktop

Use the wayfinder package on the computer running your browser. The viewer runs with the chat window closed. Sending needs the Paseo daemon and CLI on the delivery host. Run one of these commands from the package folder, or use the installed wayfinder command.

    bin/wayfinder open
    bin/wayfinder open --demo sleeve-movement
    bin/wayfinder open --html ./interaction.html
    bin/wayfinder open CANDIDATE
    bin/wayfinder open CANDIDATE --item 2
    bin/wayfinder open CANDIDATE --wayfinder WAYFINDER_CANDIDATE
    bin/wayfinder open --android --html ./interaction.html
    bin/wayfinder --json open --link --demo sleeve-movement

The default browser opens on the same computer. The picker includes ready web and image proofs, generated previews and one example. A named candidate opens only its supported proofs. For Android, connect one authorized debugging device. The command sets up a temporary USB reverse connection, opens the phone’s browser and removes the route on shutdown. **End session** closes the private viewer. The link expires after 30 minutes without a viewer request or two hours overall. Keep it private.

For a new interaction, a local agent such as Hermes can create one self-contained HTML file with inline scripts and assets and launch it with `wayfinder open --html FILE`. The frame has no host APIs or network dependencies. The agent can discover this command with `wayfinder --json capabilities`. The link returned by `--link` belongs to the machine running the CLI. A remote agent needs an authorized way to run the command there.

**Draw** freezes the current view for cursor or touch annotation. **Save in journal** writes a private mark with its files on the host. For a ready trial choose the world, then an intent. **Review mark** shows the exact recipient, revision, words and selected attachments. **Save and send** keeps a journal copy and queues feedback for that trial. The agent gets the words and host file paths. It needs access to that host to open them. Check the contents of a drawing or clip before sharing. Omitting session details leaves the trial identity in the delivery request.

Use **check revision** after requesting a change. The viewer follows the recorded next commit and round when exactly one revised proof has the same item title. Use workshop history for renamed items, multiple matches or an expired session. Decisions and native launches stay in workshop. Resolve an uncertain receipt there before any further send.

A loose file or example has no recipient. To report a problem with wayfinder itself, add `--wayfinder ID` with a ready trial whose world ID is `wayfinder`. Select that destination explicitly. A viewer link grants its holder access to the listed material and feedback actions until it expires. Keep it on your own devices.

## Start with Git

On the Linux daemon host, make the package's `bin` directory available on PATH or link `bin/wayfinder` into a directory on PATH. Use Node 22.18 or later, Git, flock, and the Paseo CLI associated with the daemon. Start with `wayfinder doctor` and `wayfinder capabilities`. Use `wayfinder onboard LINK` from an owner terminal, or choose **workshop → worlds → Add a world**. Commit the world’s recipe and work on a branch. Submit from the branch through the agent tool or `wayfinder submit --title "…" --summary "…"`.

Existing `assembly.json` recipes and `ASSEMBLY_CONFIG` remain supported alongside `workshop.json` and `WORKSHOP_CONFIG`. For a new profile the same config supports loopback downloads and a local project directory. Prefer a separate `WORKSHOP_CONFIG` (or `ASSEMBLY_CONFIG`) for testing. Set it in both the terminal and daemon launch environment. A separate `PASEO_HOME` isolates daemon settings and agent sessions. Optional integrations include Entire delivery, GitHub review, native marks, Android builds and desktop launchers.

## Review several worlds

Use **General feedback** or a pin on a proof. **Request changes** sends work back to the author. **Observation**, **Understand this** and **Try an experiment** ask for a chat reply while keeping the same trial available. Open the agent session for the answer. The agent receives instructions about scope and isolation, with its existing permissions.

**Save text to memos** saves just the words on the delivery host. Marks and attachments stay in the current draft. **memos** collects the notes across worlds and retains the original revision and round even after a candidate leaves the workshop.

Ready cards show missing reports, review gaps and limits reported with `submit --unverified "…"` or the submission tool's `unverified` field. **history** pairs change requests with the next submission, its summary and the available check and review results. Confirm the behavior yourself before assuming that submission addressed the request. Earlier records may lack these links.

## Operate from a terminal or Hermes

`wayfinder --json capabilities` describes the protocol and command roles. `wayfinder --json list` lists candidates. `wayfinder --json show ID` returns the full record and a separate target with revision, round, run and last feedback. Always capture the target before composing feedback.

An agent inside Paseo defaults to its `PASEO_AGENT_ID`. From a separate local shell, `submit --agent ID` needs a real, reachable Paseo recipient. A remote Hermes shell must have the CLI, access to the intended delivery host's checkout and records, and a recipient known to that host. Hermes CLI access and sketch rendering are independent.

`wayfinder feedback ID --revision SHA --round N --last-feedback TIME -- "note"` checks the target under the candidate lock. Use `--last-feedback=` for an empty time. For an uncertain send, inspect both `show ID` and the agent conversation before repeating it. Review and release decisions belong to the owner.

For a discussion, first confirm that capabilities lists `feedbackIntents`. Supply `--intent observe`, `--intent understand` or `--intent experiment` after the candidate ID and before the message delimiter. Omission requests changes. Resolve outstanding receipts with this version before rolling back to a client without intent support.

`assembly list` and `assembly show ID` retain their historical output. The packaged `assembly` entry point reaches the same core. During a rollback use the previous launcher and the same records. For the terminal recovery path, stop the plugin worker for the chosen profile before running `wayfinder recover`. Recovery can resume filing after an interrupted owner decision. Keep the package source, data profile and release launcher distinct.

If a feedback send loses its acknowledgement, the host keeps the draft attachments and a receipt. Read the candidate with `wayfinder --json show ID` and look for that receipt in the recipient's conversation. Use `wayfinder feedback-recover ID TOKEN delivered` after finding it, or `wayfinder feedback-recover ID TOKEN unsent` once you have established that the turn did not reach Paseo. The workshop card offers the same recovery with **Found in conversation** and **Confirmed unsent**. An unsent confirmation lets you resume and send from the current trial. While it is unclear, leave the receipt open.

Standalone HTML sample files in `examples/` open directly from disk. They require no server, agent, Git repository or network connection. Paseo's web lookups can be turned off from the conversation settings.

### The star on Traverse

The desktop window and the plugin load the same star. On the web and desktop, each name and count follows the folds. Press a point to open it or the spiral to return to the last selection. The striped wing opens settings, the spiral folds the desk and the fan spreads or restores the five sections on wide screens. Escape reverses one step. Opening it turns the name into the upper edge of its leaf. The other names rest on the margins of the central sheet. Below 930 pixels they share a single folded edge and one leaf at a time. During a turn the old ink folds out of sight before the new surface faces you. Pulled folds can reverse at any point. Respect reduced motion.

Run `bash wayfinder/update/desktop.sh --launcher` after the verified switch. The installer uses uv to provision a private managed Python and PySide6, then registers the applications entry and its review action. For a pre-switch desktop rehearsal, append the verified release directory to that command. The normal launcher follows the installed CLI. Keep the local Paseo daemon running with the wayfinder plugin enabled. No Paseo window is needed. Drag the left corner opposite the window buttons, use F11 to fit and Ctrl+W to close.

### Opening the trial being discussed

From Homura's Traverse terminal, use `wayfinder --json list` and match the conversation to one ready candidate. When several fit, ask which one. Pass its exact fields to the desktop command.

```
wayfinder --json trial ID --revision FULL_SHA --round ROUND --run RUN
```

A local user can also run `wayfinder trial ID` to open the currently ready revision. A successful reply means the private window appeared. Opening it never launches a build, records a verdict or dispatches feedback. The owner uses the card's own launch action, marks each expectation, and sends feedback. A new revision requires a new window. Keep `wayfinder open` for a browser or a connected phone.

### Following the daily review

Open `journal` → `skill reviews` or run `wayfinder desk --reviews`. The local operator file `~/.config/wayfinder/review.json` holds the SSH host alias in `host` and the absolute path of the skills repository's evaluations directory in `evaluations`. For a local copy use `file` in place of `host`. The reader uses a fixed read-only command on the Hermes host and joins cases by exact skill bundle. The last readable scan and manually recorded pairs stay in the private assembly data directory under `wayfinder-reviews`. Only a refresh or opening this page reads the scan. Missing or outdated evidence stays visible.

A proposal date measures review activity. To judge an improvement, compare the same task before and after, record whether all requirements were met, then compare corrections, retries and elapsed minutes. Keep the baseline revision with the task. Include recovery time. Confirm a promising result on another task. No causal benefit is inferred from a passing check or an uneventful day.
