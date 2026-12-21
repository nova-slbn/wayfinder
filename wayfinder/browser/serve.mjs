// A private, short-lived view of trial material. No worker, shell RPC, project
// writes, arbitrary file routes or access to existing journal entries.
import { randomBytes, createHash } from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import { destination, handleMark } from "../evidence/delivery.ts";
import { request } from "../evidence/contract.ts";
export const usage = `wayfinder open [CANDIDATE | --html FILE.html | --demo sleeve-movement] [--item N] [--wayfinder ID] [--link | --android]
Open a private trial in the default browser. With no target, browse staged HTML and image trials.
Use --link to return a local URL without launching a browser. --android uses one USB debugging device.
Choose end session to close the link. It expires after 30 minutes idle or two hours total.
Review a mark to save privately or save and send to a staged trial’s agent.
--wayfinder ID adds a ready wayfinder trial as an explicit recipient. --item selects one proof.`;
export const deskUsage = `wayfinder desk [--reviews]
wayfinder trial CANDIDATE [--revision SHA --round N --run N]
Open the star with desk or open skill reviews in the journal with --reviews.
The workshop holds worlds, trials, reports, memos and versions. Each map has stations.
The journal keeps earlier experiences as memories. Sketches are interactive creations.
In the personal library, use synthesis to try HTML or UI components from the gallery.
Departure covers preparation for independent distribution (DISTRIBUTION.md).
Use trial to open a standalone review window. Use wayfinder --json list for a ready ID and exact revision, round and run.
Only the owner chooses to run a build or send feedback. A trial window stays on the requested candidate.
Use the terminal on the desktop. Closing that terminal leaves the window open.`;
const errors = {
  connection:
    "A window waiting for its host\nI left the window closed. I could not connect to the local wayfinder plugin.\nCheck the connection with wayfinder doctor.\nWF-DESK-CONNECTION",
  deskArgs:
    "Things left closed\nI left the window closed. The trial needs one ID and either all three revision fields or none.\nCheck wayfinder trial --help.\nWF-DESK-ARGS",
  stale:
    "A trial I could not open\nI left the window closed. This exact trial is unavailable for feedback.\nCheck the ready revisions with wayfinder list.\nWF-DESK-STALE",
  window:
    "A window left closed\nI could not start the desktop window. No build ran.\nCheck the wayfinder desktop installation.\nWF-DESK-WINDOW",
  args: "I left the browser closed.\nI need one target and one destination. Check wayfinder open --help.\nWF-OPEN-ARGS",
  source:
    "I left the trial closed.\nI could not read a supported local proof for that target. Run wayfinder open to see available trials.\nWF-OPEN-SOURCE",
  launch:
    "I could not open the browser.\nRun wayfinder open --link on the computer where you want to try it.\nWF-OPEN-LAUNCH",
  android:
    "I could not open the trial on the phone.\nConnect one authorized Android debugging device and retry with --android.\nWF-OPEN-ANDROID",
  service:
    "I could not start the trial.\nThe private viewer did not start on this computer. Check the profile with wayfinder doctor.\nWF-OPEN-SERVICE",
};
const failure = (key) => Object.assign(Error(key), { reason: key });
const media = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
};
const kind = (path) => path?.split(".").at(-1)?.toLowerCase();
const idPattern = /^[a-z0-9][a-z0-9._-]*$/;
import { deskSession } from "./desk.mjs";
function options(args, command) {
  if (command !== "open") {
    try {
      const trial = command === "trial";
      const { positionals, values } = parseArgs({
        args,
        allowPositionals: true,
        options: {
          ...(trial
            ? {
                revision: { type: "string" },
                round: { type: "string" },
                run: { type: "string" },
              }
            : { reviews: { type: "boolean" } }),
        },
      });
      const { revision, round, run } = values;
      if (
        positionals.length !== Number(trial) ||
        (trial && !idPattern.test(positionals[0])) ||
        ([revision, round, run].some((x) => x !== undefined) &&
          !(
            /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(revision) &&
            /^[1-9]\d*$/.test(round) &&
            /^\d+$/.test(run)
          ))
      )
        throw Error();
      return { ...values, desk: true, id: positionals[0] };
    } catch {
      throw failure("deskArgs");
    }
  }
  let p;
  try {
    p = parseArgs({
      args,
      allowPositionals: true,
      options: {
        item: { type: "string" },
        wayfinder: { type: "string" },
        html: { type: "string" },
        demo: { type: "string" },
        link: { type: "boolean" },
        android: { type: "boolean" },
      },
    });
  } catch {
    throw failure("args");
  }
  const { html, demo, link, android, item, wayfinder } = p.values;
  if (
    p.positionals.length +
      Number(html !== undefined) +
      Number(demo !== undefined) >
      1 ||
    (item !== undefined &&
      (!p.positionals.length || !/^[1-9]\d*$/.test(item))) ||
    (wayfinder !== undefined && !idPattern.test(wayfinder)) ||
    (link && android) ||
    (html !== undefined && !/\.html?$/i.test(html)) ||
    (demo !== undefined && demo !== "sleeve-movement") ||
    p.positionals.some((x) => !idPattern.test(x))
  )
    throw failure("args");
  return {
    html,
    demo,
    link,
    android,
    item: Number(item),
    wayfinder,
    id: p.positionals[0],
  };
}
function file(path) {
  const info = statSync(path);
  if (!info.isFile() || !info.size || info.size > 64 * 1024 * 1024)
    throw failure("source");
  const bytes = readFileSync(path),
    type = media[kind(path)];
  return {
    hash: createHash("sha256").update(bytes).digest("hex"),
    html: type
      ? '<style>body{margin:0}img{display:block;max-width:100%;margin:auto}</style><img alt="Trial proof" src="data:' +
        type +
        ";base64," +
        bytes.toString("base64") +
        '">'
      : bytes.toString("utf8"),
  };
}
function sources({ data, store, root, permits, published }, opt) {
  if (opt.html || opt.demo) {
    const path = opt.html
      ? resolve(opt.html)
      : join(root, "examples", opt.demo + ".html");
    const title = opt.demo?.replaceAll("-", " ") ?? basename(path);
    const value = file(path);
    return [
      {
        title,
        detail: "",
        subject: title + " · " + value.hash.slice(0, 12),
        read: () => value,
      },
    ];
  }
  const results = [];
  for (const c of opt.id ? [store.get(opt.id)] : store.list()) {
    if (
      !c ||
      !idPattern.test(c.id) ||
      c.stage !== "ready" ||
      !permits(c.trial?.destinations, "assembly")
    )
      continue;
    for (const [i, item] of (c.trial?.items ?? []).entries())
      for (const side of ["proof", "before"]) {
        if (opt.item && (i + 1 !== opt.item || side !== "proof")) continue;
        const source = item[side],
          url = item[side + "Url"];
        // Generated previews may have no staged source left. Consult the existing
        // local download index only, without starting its listener or fetching URLs.
        const generated =
          source === "project:preview" || source?.startsWith("build:");
        if (
          generated &&
          (!url || !existsSync(join(data, "keys", "feedback-token")))
        )
          continue;
        const path = generated ? published(url) : source;
        if (
          typeof path !== "string" ||
          !(/\.html?$/i.test(path) || Object.hasOwn(media, kind(path)))
        )
          continue;
        const allowed = () => {
          const dir = join(data, "proofs", c.id);
          const current = store.get(c.id);
          const changed =
            current?.trial?.items[i]?.[side] !== source ||
            current?.trial?.items[i]?.[side + "Url"] !== url;
          if (changed || !permits(current?.trial?.destinations, "assembly"))
            return false;
          const safe = generated
            ? published(url) === path &&
              realpathSync(path).startsWith(
                join(realpathSync(data), "downloads") + sep,
              )
            : dirname(path) === dir &&
              realpathSync(path) ===
                join(realpathSync(data), "proofs", c.id, basename(path));
          return (
            safe &&
            current?.stage === "ready" &&
            current.commit === c.commit &&
            current.round === c.round &&
            current.run === c.run &&
            current.agentId === c.agentId &&
            current.project === c.project &&
            current.feedback?.at(-1)?.at === c.feedback?.at(-1)?.at
          );
        };
        try {
          if (!allowed()) continue;
        } catch {
          continue;
        }
        const linked = c.feedback?.findLast(
          (f) =>
            f.next?.commit === c.commit &&
            f.next.round === c.round &&
            f.agentId === c.agentId,
        );
        const context = linked?.text?.split("\n")[0];
        const prefix =
          c.id +
          " · " +
          linked?.commit +
          " · round " +
          linked?.round +
          " · item ";
        const scoped =
          context?.startsWith(prefix) &&
          /^\d+ · (proof|before)$/.test(context.slice(prefix.length));
        results.push({
          title:
            c.title +
            " · " +
            item.title +
            (side === "before" ? " · before" : ""),
          destination: destination(c),
          request: scoped
            ? linked.text.slice(context.length + 1)
            : linked?.text,
          prior: scoped ? context : undefined,
          reply: linked?.next.summary,
          itemTitle: item.title,
          side,
          round: c.round,
          detail: item.expect || c.summary,
          subject: [
            c.id,
            c.commit,
            "round " + c.round,
            "item " + (i + 1),
            side,
          ].join(" · "),
          read() {
            if (!allowed()) throw failure("source");
            return file(path);
          },
        });
      }
  }
  if (opt.id && !results.length) throw failure("source");
  return opt.id
    ? results
    : [...results, ...sources({ root }, { demo: "sleeve-movement" })];
}

async function serve(env, opt) {
  let entries = [],
    desk;
  if (opt.desk) {
    try {
      desk = await deskSession(env, opt);
    } catch (e) {
      throw failure(e.message === "stale" ? "stale" : "connection");
    }
  } else
    try {
      entries = sources(env, opt);
      const other = opt.wayfinder && destination(env.store.get(opt.wayfinder));
      if (
        opt.wayfinder &&
        (other?.project !== "wayfinder" || other.id !== opt.wayfinder)
      )
        throw failure("source");
      for (const entry of entries)
        entry.targets = [entry.destination, other].filter(
          (v, i, a) => v && a.findIndex((t) => t?.id === v.id) === i,
        );
    } catch {
      throw failure("source");
    }
  const token = randomBytes(32).toString("hex");
  const assets = join(env.root, "browser");
  const index = readFileSync(join(assets, "index.html"));
  const script = readFileSync(join(assets, desk ? "desk.js" : "app.js"));
  const created = Date.now();
  let host = "",
    last = created,
    reverse,
    stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    clearInterval(timer);
    desk?.close();
    server.close();
    server.closeAllConnections();
    if (reverse)
      try {
        execFileSync("adb", ["reverse", "--remove", reverse], {
          stdio: "ignore",
          timeout: 4000,
        });
      } catch {}
  };
  const timer = setInterval(() => {
    if (
      !desk &&
      (Date.now() - last > 1800000 || Date.now() - created > 7200000)
    )
      stop();
  }, 15000);
  timer.unref();
  const server = createServer(async (req, res) => {
    const send = (status, v = {}, type = "application/json") => {
      res.writeHead(status, {
        "Content-Type": type,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
        "Content-Security-Policy":
          "default-src 'none'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'unsafe-inline'; img-src data: blob:; media-src blob: data:; font-src data:; connect-src 'self' data: blob:; frame-src 'self' about:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
      });
      res.end(Buffer.isBuffer(v) ? v : JSON.stringify(v));
    };
    try {
      if (req.headers.host !== host) return send(403);
      if (req.method === "GET" && req.url === "/")
        return send(200, index, "text/html; charset=utf-8");
      if (req.method === "GET" && req.url === "/app.js")
        return send(200, script, "text/javascript; charset=utf-8");
      if (
        req.method !== "POST" ||
        req.url !== "/session" ||
        req.headers.authorization !== "Bearer " + token ||
        req.headers.origin !== "http://" + host ||
        req.headers["content-type"] !== "application/json"
      )
        return send(403);
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        if ((size += chunk.length) > (desk ? 12000000 : 8500000))
          return send(413);
        chunks.push(chunk);
      }
      const input = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      last = Date.now();
      if (input.op === "end") {
        res.on("finish", stop);
        return send(200);
      }
      if (desk) return send(200, await desk.handle(input));
      if (input.op === "list")
        return send(
          200,
          entries.map(
            ({ title, detail, subject, request, round, prior, reply }) => ({
              request,
              round,
              prior,
              reply,
              title,
              detail,
              subject,
            }),
          ),
        );
      if (!Number.isInteger(input.index) || !entries[input.index])
        return send(400);
      const target = entries[input.index];
      if (input.op === "follow") {
        const sent = target.sent;
        if (!sent) return send(409, { kind: "changed" });
        const current = env.store.get(sent.id);
        const link = current?.feedback?.find(
          (f) => f.at === sent.at && f.agentId === sent.agentId,
        );
        if (
          !link ||
          current.agentId !== sent.agentId ||
          current.project !== sent.project
        )
          return send(409, { kind: "changed" });
        if (!link.next || current.stage !== "ready")
          return send(200, { stage: current.stage });
        if (
          link.next.commit !== current.commit ||
          link.next.round !== current.round
        )
          return send(409, { kind: "changed" });
        const options = sources(env, { id: sent.id }).filter(
          (e) => e.side === "proof" && e.itemTitle === target.itemTitle,
        );
        if (options.length !== 1) return send(409, { kind: "changed" });
        const next = options[0];
        next.targets = next.destination ? [next.destination] : [];
        const existing = entries.findIndex((e) => e.subject === next.subject);
        if (existing < 0) entries.push(next);
        return send(200, {
          index: existing < 0 ? entries.length - 1 : existing,
        });
      }
      let value;
      try {
        value = target.read();
      } catch {
        return send(409, { kind: "changed" });
      }
      const { html, hash } = value;
      if (input.op === "view")
        return send(200, {
          html,
          hash,
          basis: env.atlas.daily.basis,
          targets: target.targets,
        });
      const chosen =
        input.send &&
        target.targets.find(
          (t) => JSON.stringify(t) === JSON.stringify(input.send.target),
        );
      if (input.send && !chosen) return send(409, { kind: "changed" });
      if (input.op !== "save" || hash !== input.hash)
        return send(409, { kind: "changed" });
      const op = request.parse({
        op: "record",
        id: "daily",
        station: "trials",
        basis: input.basis,
        media: input.media,
        send: chosen
          ? { target: chosen, intent: input.send.intent }
          : undefined,
        entry: {
          kind: "friction",
          text: input.text,
          context: input.include ? target.subject : undefined,
        },
      });
      const result = await handleMark(
        env.store,
        env.atlas,
        op,
        env.line,
        () => {
          try {
            return target.read().hash === hash;
          } catch {
            return false;
          }
        },
      );
      if (result.kind !== "map") return send(409, { kind: "changed" });
      const note = result.entries.find((e) => e.uid === result.recorded);
      if (!note) throw Error();
      if (
        result.delivery === "sent" &&
        chosen.id === target.destination?.id &&
        op.send.intent === "change"
      ) {
        const f = env.store
          .get(chosen.id)
          ?.feedback?.findLast(
            (f) =>
              f.round === chosen.round &&
              f.commit === chosen.revision &&
              f.agentId === chosen.agentId &&
              f.intent === "change",
          );
        if (f) target.sent = { ...chosen, at: f.at };
      }
      return send(200, {
        kind: "map",
        follow: !!target.sent,
        delivery: result.delivery,
        recorded: note.uid,
        entries: [note],
      });
    } catch {
      if (!res.headersSent) return send(409, { kind: "unavailable" });
    }
  });
  server.requestTimeout = 15000;
  try {
    await new Promise((ok, fail) => {
      server.once("error", fail);
      server.listen(0, "127.0.0.1", ok);
    });
    host = "127.0.0.1:" + server.address().port;
    const url = "http://" + host + "/#" + token;
    const launch = (cmd, args) =>
      execFileSync(cmd, args, {
        timeout: 7000,
        stdio: "ignore",
        windowsHide: true,
      });
    if (opt.android) {
      const port = "tcp:" + server.address().port;
      launch("adb", ["reverse", "--no-rebind", port, port]);
      reverse = port;
      launch("adb", [
        "shell",
        "am",
        "start",
        "-W",
        "-a",
        "android.intent.action.VIEW",
        "-d",
        url,
      ]);
    } else if (desk && !opt.link) {
      await desk.open(url, stop);
    } else if (!opt.link) {
      if (process.platform === "win32")
        launch("rundll32", ["url.dll,FileProtocolHandler", url]);
      else launch(process.platform === "darwin" ? "open" : "xdg-open", [url]);
    }
    for (const sig of ["SIGTERM", "SIGINT"]) process.once(sig, stop);
    return {
      ...(desk && !opt.link ? { opened: true, candidate: opt.id } : { url }),
      destination: desk
        ? "desktop"
        : opt.android
          ? "android"
          : opt.link
            ? "link"
            : "browser",
      trials: desk?.count ?? entries.length,
    };
  } catch {
    stop();
    throw failure(opt.android ? "android" : desk ? "window" : "launch");
  }
}

export async function openTrial(env, args, json) {
  const out = (ok, value) => {
    if (json)
      console.log(
        JSON.stringify({
          protocol: 1,
          command: env.command,
          ok,
          ...(ok
            ? { data: value }
            : { error: { code: value.split("\n").at(-1), message: value } }),
        }),
      );
    else
      console.log(
        ok ? (value.usage ?? value.url ?? "Opened wayfinder.") : value,
      );
    if (!ok) process.exitCode = 1;
  };
  if (args.length === 1 && ["help", "--help", "-h"].includes(args[0]))
    return out(true, { usage: env.command === "open" ? usage : deskUsage });
  if (args[0] === "--serve" && process.send) {
    try {
      const result = await serve(env, options(args.slice(1), env.command));
      process.send({ result });
    } catch (e) {
      process.send({ reason: e.reason ?? "service" });
    }
    return;
  }
  try {
    options(args, env.command);
    const child = spawn(
      process.execPath,
      ["--no-warnings", process.argv[1], env.command, "--serve", ...args],
      {
        detached: true,
        stdio: ["ignore", "ignore", "ignore", "ipc"],
      },
    );
    const reply = await new Promise((ok, fail) => {
      const timer = setTimeout(() => {
        child.kill();
        fail(failure("service"));
      }, 20000);
      child.once("message", (value) => {
        clearTimeout(timer);
        ok(value);
      });
      child.once("error", (e) => {
        clearTimeout(timer);
        fail(e);
      });
      child.once("exit", () => {
        clearTimeout(timer);
        fail(failure("service"));
      });
    });
    if (child.connected) child.disconnect();
    child.unref();
    if (!reply.result) throw failure(reply.reason);
    out(true, reply.result);
  } catch (e) {
    out(false, errors[e.reason] ?? errors.service);
  }
}
