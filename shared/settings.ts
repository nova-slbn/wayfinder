import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const genuiSettings = defineSettings({
  id: "preferences",
  scope: "host",
  version: 1,
  schema: z.object({
    autoInstructions: z.boolean().default(true),
    repairProvider: z.string().min(1).max(100).default("codex"),
    repairModel: z.string().max(150).default(""),
    autoRepair: z.boolean().default(false),
    webLookups: z.boolean().default(true),
    extraFolders: z.string().default(""),
  }),
});

export function parseFolders(value: string): string[] {
  return value
    .split(/[,\n]/)
    .map((folder) => folder.trim())
    .filter((folder) => folder !== "");
}
