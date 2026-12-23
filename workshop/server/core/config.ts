// Where things are. One file the owner can edit: ~/.config/assembly/config.json. Every key is optional.
import { existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

export interface Config {
  /** The assembly repository: the deck tools are run from <repo>/deck/tools. */
  repo: string;
  /** The folder desktop builds are filed in. */
  deck: string;
  /** Read-only artifact inputs granted by the host, keyed by project id and input name. */
  buildInputs: Record<string, Record<string, string>>;
  /** Candidates, downloads, keys. */
  data: string;
  /**
   * Reviewer for a work agent, by the work agent's provider name; "default" for the rest. Empty on a fresh
   * installation: the line then asks Paseo which providers are available (reviewer.ts).
   */
  reviewers: Record<string, string>;
  /** Mode a reviewer agent starts in, by reviewer provider name (optional). */
  reviewerModes: Record<string, string>;
  writingStyle?: string;
  /** How often a failed review goes back to the agent before the owner decides. */
  reviewRounds: number;
  reviewTimeoutMinutes: number;
  /** Per check command, counted from when it gets a slot (see checkResources). */
  checksTimeoutMinutes: number;
  /**
   * Checks share this machine with the owner's desktop: at most `slots` check commands run at once across every
   * project (the plugin and command-line pipelines alike), each at low priority in its own user scope, stopped when it
   * needs more than `memoryMax` of memory and `memorySwapMax` of swap (systemd sizes such as "6G"), so a growing check
   * ends instead of pushing the desktop into swap. Its scope is stopped when it ends, so nothing it started lingers.
   * Waiting for a slot is not timed.
   */
  checkResources: { slots: number; memoryMax: string; memorySwapMax: string; nice: number };
  /**
   * Builds and reviews share this machine with the owner's desktop (server/core/slots.ts). At most `slots` of
   * each run at once across every project and process; nothing heavy starts while less than
   * `minAvailableMemory` is available. A build runs at `nice` in its own user scope, stopped when it needs more
   * than `memoryMax` of memory and `memorySwapMax` of swap (systemd sizes such as "6G"); the scope is stopped
   * when the build ends.
   * Waiting for a slot or for memory keeps the candidate alive, so it is not counted against its stage limit.
   */
  heavyWork: {
    builds: { slots: number; memoryMax: string; memorySwapMax: string; nice: number };
    reviews: { slots: number };
    minAvailableMemory: string;
  };
  /** Where phone builds are downloaded from. Bound only to this address. */
  downloads: { host: string; port: number };
  /** Adding a project: where clones go, where existing checkouts are looked for, the Entire project new repositories are made in. */
  onboard: {
    clones: string; sources: string; entireProject: string;
    importDeck?: boolean;
    /** Turn the repository's Approvals gate on, counting the owner's own approval. */
    gates: boolean;
    /** Approve the clone's Codex hooks when they are identical to ones approved before; Codex's config file. */
    codexHooks: boolean; codexConfig: string;
  };
  android: { sdk: string; keystore: string; passwordFile: string; alias: string };
  /**
   * What is kept: decided candidates per project, accepted builds per project (the current one and
   * rollbacks), and trial desktop builds per command (those of open cards, then the newest earlier ones).
   */
  retention: { decidedPerProject: number; acceptedBuilds: number; trialBuilds: number };
  /** How long a stage may run before the candidate is stopped with that reason, in minutes. */
  stageLimitsMinutes: { submitted: number; checking: number; reviewing: number; building: number; accepting: number };
  /** Ask the work agent for one closing line when a candidate is ready, so Paseo notifies the owner. */
  notifyThroughAgent: boolean;
  /** A desktop notification on the assembly host when a candidate is ready. */
  desktopNotify: boolean;
  transcribe?: string[];
  transcription: { enabled: boolean; baseUrl: string; model: string; language: string; apiKeyFile: string };
}

function expand(path: string): string {
  return path.startsWith("~/") ? join(homedir(), path.slice(2)) : path;
}

export function defaults(home = homedir(), packagedRepo?: string): Config {
  const workshopData = join(home, ".local/share/workshop");
  const legacyData = join(home, ".local/share/assembly");
  const data = existsSync(workshopData) || !existsSync(legacyData) ? workshopData : legacyData;
  const source = import.meta.dirname ? resolve(import.meta.dirname, "../..") : "";
  const records = join(data, "onboarding");
  const legacyClones = join(home, "entire");
  const legacy = existsSync(records) && existsSync(legacyClones) && readdirSync(records).some(name =>
    name.endsWith(".json") && (existsSync(join(legacyClones, name.slice(0, -5), "workshop.json")) || existsSync(join(legacyClones, name.slice(0, -5), "assembly.json"))));
  const workshopDeck = join(home, "Documents/workshop deck");
  const legacyDeck = join(home, "Documents/assembly deck");
  const deck = existsSync(workshopDeck) || !existsSync(legacyDeck) ? workshopDeck : legacyDeck;
  const workshopKey = join(home, ".config/workshop/transcription.key");
  const legacyKey = join(home, ".config/assembly/transcription.key");
  const apiKeyFile = existsSync(workshopKey) || !existsSync(legacyKey) ? workshopKey : legacyKey;

  return {
    repo: packagedRepo ?? (source && existsSync(join(source, "paseo-plugin.json")) ? source : join(home, "entire/assembly")),
    deck,
    buildInputs: {},
    data,
    // Hosts set up before reviewers were chosen from Paseo's providers keep the pair they ran with.
    reviewers: legacy ? { claude: "codex/gpt-6.2-sol", default: "claude/claude-opus-5-5" } : {},
    reviewerModes: {},
    reviewRounds: 2,
    reviewTimeoutMinutes: 30,
    checksTimeoutMinutes: 30,
    checkResources: { slots: 2, memoryMax: "6G", memorySwapMax: "512M", nice: 10 },
    heavyWork: {
      builds: { slots: 1, memoryMax: "12G", memorySwapMax: "1G", nice: 10 },
      reviews: { slots: 2 },
      minAvailableMemory: "3G",
    },
    downloads: { host: "127.0.0.1", port: 6769 },
    onboard: {
      clones: legacy ? join(home, "entire") : join(data, "projects"), sources: join(home, "projects"), entireProject: "",
      importDeck: legacy, gates: legacy, codexHooks: legacy, codexConfig: join(home, ".codex/config.toml"),
    },
    android: {
      sdk: "/opt/android-sdk",
      keystore: join(data, "keys/trial.jks"),
      passwordFile: join(data, "keys/trial.pass"),
      alias: "assembly-trial",
    },
    retention: { decidedPerProject: 10, acceptedBuilds: 2, trialBuilds: 2 },
    stageLimitsMinutes: { submitted: 15, checking: 45, reviewing: 45, building: 120, accepting: 20 },
    notifyThroughAgent: true,
    desktopNotify: false,
    transcription: { enabled: true, baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini-transcribe", language: "en", apiKeyFile },
  };
}

export function defaultConfigFile(home = homedir()): string {
  const workshopFile = join(home, ".config/workshop/config.json");
  const legacyFile = join(home, ".config/assembly/config.json");
  return existsSync(workshopFile) || !existsSync(legacyFile) ? workshopFile : legacyFile;
}

export function loadConfig(file = process.env.WORKSHOP_CONFIG || process.env.ASSEMBLY_CONFIG || defaultConfigFile(), packagedRepo?: string): Config {
  const base = defaults(homedir(), packagedRepo);
  if (!existsSync(file)) return base;
  const given = JSON.parse(readFileSync(file, "utf8")) as Partial<Config>;
  const merged: Config = {
    ...base,
    ...given,
    transcription: { ...base.transcription, ...(given.transcription ?? {}) },
    reviewers: { ...base.reviewers, ...(given.reviewers ?? {}) },
    reviewerModes: { ...base.reviewerModes, ...(given.reviewerModes ?? {}) },
    downloads: { ...base.downloads, ...(given.downloads ?? {}) },
    android: { ...base.android, ...(given.android ?? {}) },
    retention: { ...base.retention, ...(given.retention ?? {}) },
    stageLimitsMinutes: { ...base.stageLimitsMinutes, ...(given.stageLimitsMinutes ?? {}) },
    checkResources: { ...base.checkResources, ...(given.checkResources ?? {}) },
    heavyWork: {
      builds: { ...base.heavyWork.builds, ...(given.heavyWork?.builds ?? {}) },
      reviews: { ...base.heavyWork.reviews, ...(given.heavyWork?.reviews ?? {}) },
      minAvailableMemory: given.heavyWork?.minAvailableMemory ?? base.heavyWork.minAvailableMemory,
    },
    onboard: { ...base.onboard, ...(given.onboard ?? {}) },
  };
  merged.onboard.clones = expand(merged.onboard.clones);
  merged.onboard.sources = expand(merged.onboard.sources);
  merged.onboard.codexConfig = expand(merged.onboard.codexConfig);
  merged.transcription.apiKeyFile = expand(merged.transcription.apiKeyFile);
  merged.repo = expand(merged.repo);
  merged.deck = expand(merged.deck);
  merged.data = expand(merged.data);
  merged.android.keystore = expand(merged.android.keystore);
  merged.android.passwordFile = expand(merged.android.passwordFile);
  return merged;
}

/** The stage watchdog handles missing heartbeats. Leave room for a command to reach its own deadline and stop. */
export function checkLimits(config: Config) {
  return {
    checksTimeoutMinutes: config.checksTimeoutMinutes,
    checkResources: config.checkResources,
    checking: Math.max(config.stageLimitsMinutes.checking, config.checksTimeoutMinutes + 1),
  };
}

export function ensureDirs(config: Config): void {
  for (const name of ["candidates", "downloads", "work"]) {
    mkdirSync(join(config.data, name), { recursive: true });
  }
}
