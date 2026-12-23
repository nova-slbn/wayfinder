import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { defaultConfigFile, loadConfig } from "../server/core/config.ts";
import { readProject } from "../server/core/project.ts";

test("readProject loads workshop.json and falls back to assembly.json", () => {
  const root = mkdtempSync(join(tmpdir(), "workshop-compat-project-"));
  try {
    assert.equal(readProject(root), null);

    writeFileSync(join(root, "assembly.json"), JSON.stringify({ id: "legacy-app", base: "main", checks: ["true"] }));
    const fromAssembly = readProject(root);
    assert.equal(fromAssembly?.id, "legacy-app");

    writeFileSync(join(root, "workshop.json"), JSON.stringify({ id: "modern-app", base: "main", checks: ["true"] }));
    const fromWorkshop = readProject(root);
    assert.equal(fromWorkshop?.id, "modern-app");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("loadConfig honors WORKSHOP_CONFIG and falls back to ASSEMBLY_CONFIG and legacy paths", () => {
  const root = mkdtempSync(join(tmpdir(), "workshop-compat-config-"));
  const oldWorkshop = process.env.WORKSHOP_CONFIG;
  const oldAssembly = process.env.ASSEMBLY_CONFIG;
  try {
    const workshopCfg = join(root, "workshop-cfg.json");
    const assemblyCfg = join(root, "assembly-cfg.json");
    writeFileSync(workshopCfg, JSON.stringify({ reviewRounds: 7 }));
    writeFileSync(assemblyCfg, JSON.stringify({ reviewRounds: 4 }));

    delete process.env.WORKSHOP_CONFIG;
    process.env.ASSEMBLY_CONFIG = assemblyCfg;
    assert.equal(loadConfig().reviewRounds, 4);

    process.env.WORKSHOP_CONFIG = workshopCfg;
    assert.equal(loadConfig().reviewRounds, 7);

    const home = join(root, "home");
    const legacyDir = join(home, ".config/assembly");
    mkdirSync(legacyDir, { recursive: true });
    const legacyFile = join(legacyDir, "config.json");
    writeFileSync(legacyFile, "{}\n");
    assert.equal(defaultConfigFile(home), legacyFile);

    const workshopDir = join(home, ".config/workshop");
    mkdirSync(workshopDir, { recursive: true });
    const workshopFile = join(workshopDir, "config.json");
    writeFileSync(workshopFile, "{}\n");
    assert.equal(defaultConfigFile(home), workshopFile);
  } finally {
    if (oldWorkshop === undefined) delete process.env.WORKSHOP_CONFIG; else process.env.WORKSHOP_CONFIG = oldWorkshop;
    if (oldAssembly === undefined) delete process.env.ASSEMBLY_CONFIG; else process.env.ASSEMBLY_CONFIG = oldAssembly;
    rmSync(root, { recursive: true, force: true });
  }
});
