import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { defaultConfigFile, loadConfig } from "../server/core/config.ts";
import { readProject } from "../server/core/project.ts";

test("readProject loads workshop.json strictly", () => {
  const root = mkdtempSync(join(tmpdir(), "workshop-compat-project-"));
  try {
    assert.equal(readProject(root), null);

    writeFileSync(join(root, "workshop.json"), JSON.stringify({ id: "modern-app", base: "main", checks: ["true"] }));
    const fromWorkshop = readProject(root);
    assert.equal(fromWorkshop?.id, "modern-app");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("loadConfig honors WORKSHOP_CONFIG and workshop default paths", () => {
  const root = mkdtempSync(join(tmpdir(), "workshop-compat-config-"));
  const oldWorkshop = process.env.WORKSHOP_CONFIG;
  try {
    const workshopCfg = join(root, "workshop-cfg.json");
    writeFileSync(workshopCfg, JSON.stringify({ reviewRounds: 7 }));

    process.env.WORKSHOP_CONFIG = workshopCfg;
    assert.equal(loadConfig().reviewRounds, 7);

    const home = join(root, "home");
    const workshopDir = join(home, ".config/workshop");
    mkdirSync(workshopDir, { recursive: true });
    const workshopFile = join(workshopDir, "config.json");
    writeFileSync(workshopFile, "{}\n");
    assert.equal(defaultConfigFile(home), workshopFile);
  } finally {
    if (oldWorkshop === undefined) delete process.env.WORKSHOP_CONFIG; else process.env.WORKSHOP_CONFIG = oldWorkshop;
    rmSync(root, { recursive: true, force: true });
  }
});
