// Only a desktop window created here receives this session. Keep the local
// daemon credential in the CLI. The frame holding a proof has no host RPC.
import { spawn, execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, dirname } from "node:path";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { destination } from "../evidence/delivery.ts";
import { reviews } from "./reviews.mjs";

export function pin(env, opt) {
  if (!opt.id) return;
  const t = destination(env.store.get(opt.id));
  if (!t || t.id !== opt.id || (opt.revision && (t.revision !== opt.revision || t.round !== Number(opt.round) || t.run !== Number(opt.run))))
    throw Error("stale");
  return t;
}

// A terminal opened by Hermes can predate login. Resolve only the current
// user's graphical session for Qt, leaving the daemon and calling shell alone.
export function desktopEnvironment(
  env,
  read = () =>
    execFileSync("/usr/bin/systemctl", ["--user", "show-environment"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 2000,
    }),
) {
  if (env.WAYLAND_DISPLAY || env.DISPLAY || env.QT_QPA_PLATFORM) return env;
  const result = { ...env };
  try {
    for (const line of read().split("\n")) {
      const match = /^(WAYLAND_DISPLAY|DISPLAY|XDG_SESSION_TYPE|XAUTHORITY)=([^\s]+)$/.exec(line);
      if (match && !result[match[1]]) result[match[1]] = match[2];
    }
  } catch {
    // Keep Qt's normal discovery on hosts without a user service manager.
  }
  return result;
}

const methods = new Set([
  "line.list",
  "line.launch",
  "line.act",
  "line.feedback_history",
  "line.media",
  "line.markup",
  "line.live",
  "line.later",
  "line.settle_feedback",
  "line.compact_window",
  "line.onboard",
  "line.test_trial_setup",
  "line.project_confirm",
  "line.use_version",
  "line.status",
  "line.outstanding",
  "wayfinder.evidence",
  "wayfinder.canvas",
  "wayfinder.lookup",
  "wayfinder.routes",
  "wayfinder.policy",
  "wayfinder.worlds",
  "wayfinder.focus",
  "wayfinder.create_world_map",
  "wayfinder.trial_record",
  "wayfinder.correct_map",
  "settings.preferences.read",
  "settings.preferences.write",
]);
export async function deskSession(env, opt) {
  const target = pin(env, opt);
  const profile = process.env.PASEO_HOME || join(homedir(), ".paseo");
  const { listen, serverId } = JSON.parse(readFileSync(join(profile, "paseo.pid"), "utf8"));
  const server = [join(dirname(process.execPath), ".."), join(homedir(), ".local/share/fnm/aliases/default")]
    .map((base) => join(base, "lib/node_modules/@getpaseo/cli/node_modules/@getpaseo"))
    .find((dir) => existsSync(join(dir, "client/dist/daemon-client.js")));
  if (!server) throw Error("client");
  const { readLocalCredential } = await import(join(server, "server/dist/server/server/local-credential.js"));
  const { DaemonClient } = await import(join(server, "client/dist/daemon-client.js"));
  const client = new DaemonClient({
    url: "ws://" + listen + "/ws",
    clientId: "wayfinder-desk-" + randomUUID(),
    clientType: "cli",
    localCredential: () => readLocalCredential(profile) ?? undefined,
    reconnect: { enabled: false },
    connectTimeoutMs: 5000,
  });
  const invoke = (method, input) => client.invokePluginRpc("wayfinder", method, input);
  const current = () => !target || isDeepStrictEqual(target, destination(env.store.get(target.id)));
  let window, receipt;
  try {
    await client.connect();
    const listing = await invoke("line.list", target ? { candidate: target.id } : {});
    if (target && (!current() || !listing.cards.some((c) => c.id === target.id && c.revision === target.revision))) throw Error("stale");
    const agents = new Set(listing.cards.map((c) => c.agentId));
    return {
      count: target ? 1 : listing.cards.length,
      close() {
        void client.close();
        window?.kill();
      },
      async open(url, stop) {
        const python = join(homedir(), ".local/share/wayfinder/desktop/python/bin/python3");
        window = spawn(python, ["-I", join(env.root, "browser/window.py")], {
          env: desktopEnvironment(process.env),
          stdio: ["pipe", "pipe", "inherit"],
          detached: true,
        });
        window.stdin.on("error", () => {});
        window.stdin.end(url + "\n");
        await new Promise((resolve, reject) => {
          const timeout = setTimeout(() => reject(Error("startup")), 12000);
          window.once("error", reject);
          window.once("exit", () => {
            clearTimeout(timeout);
            reject(Error("exit"));
            stop();
          });
          window.stdout.once("data", (chunk) => {
            clearTimeout(timeout);
            if (String(chunk).includes("ready")) resolve();
            else reject(Error("startup"));
          });
        });
      },
      async handle({ op, method, input }) {
        if (op === "desk") return { id: target?.id, host: serverId, reviews: !!opt.reviews };
        if (op !== "rpc") throw Error("op");
        if (method === "wayfinder.reviews") return reviews({ data: env.data }, input);
        if (method === "timeline" && agents.has(input.id)) return client.fetchAgentTimeline(input.id, { direction: "tail", limit: 100 });
        if (!methods.has(method)) throw Error("method");
        if (target && method.startsWith("line.")) {
          if (receipt && method === "line.list") return receipt;
          if (!current() || receipt) return { kind: "changed" };
          if (method === "line.list") {
            const view = await invoke(method, { candidate: target.id });
            if (receipt && method === "line.list") return receipt;
            if (!current() || receipt) return { kind: "changed" };
            return {
              ...view,
              cards: view.cards
                .filter((c) => c.id === target.id && c.revision === target.revision && c.round === target.round)
                .map((c) => ({ ...c, actions: c.actions.filter((a) => a === "feedback") })),
            };
          }
          if (
            !["line.act", "line.launch", "line.markup", "line.live", "line.feedback_history", "line.media", "line.compact_window"].includes(
              method,
            )
          )
            throw Error("scope");
          if (method === "line.act" && !["feedback", "keep"].includes(input.action)) throw Error("action");
          const ref = input.target ?? input;
          if (
            method !== "line.media" &&
            (ref.id !== target.id || (ref.revision && ref.revision !== target.revision) || (ref.round && ref.round !== target.round))
          )
            throw Error("target");
        }
        const answer = await invoke(method, input);
        if (
          target &&
          answer?.ok &&
          ((method === "line.act" && input.action === "feedback") || (method === "line.markup" && input.action === "sendSavedBatch")) &&
          !current()
        ) {
          // Leave the reviewed revision visible after dispatch, with no new recipient.
          receipt = {
            ...listing,
            cards: listing.cards.filter((c) => c.id === target.id).map((c) => ({ ...c, actions: [], note: answer.message, launchable: false })),
          };
        }
        if (method === "line.list") for (const c of answer.cards) agents.add(c.agentId);
        return answer;
      },
    };
  } catch (e) {
    await client.close();
    throw e;
  }
}
