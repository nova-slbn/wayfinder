import {runtimeGuide} from "../shared/runtime";
import { defineAgentTool } from "@getpaseo/plugin/server";
import { z } from "zod";
import { recall } from "./practice";
import {
  UI_REFERENCE,
  UI_REFERENCE_MORE,
  buildFullInstructions,
} from "../shared/instructions";

// Some providers expose tools without the system prompt. Serve the same reference
// on demand. Never give a guide call the ability to submit, message or read files.
export function guideTool(web: boolean, folders: readonly string[]) {
  return defineAgentTool({
    name: "wayfinder_guide",
    title: "wayfinder guide",
    description:
      "For interactions request guidance by medium and intent, including HTML, React or JSX capabilities. Use reference for ui expressions.",
    input: z.object({
      intent: z.string().max(300).optional(),
      medium: z.string().max(100).optional(),
      topic: z.enum(["start", "reference", "trial"]).default("start"),
    }),
    async execute({ topic, medium, intent }) {
      if (topic === "reference")
        return {
          text: [
            buildFullInstructions(web, folders),
            UI_REFERENCE,
            UI_REFERENCE_MORE,
          ].join("\n"),
        };
      if (topic === "trial")
        return {
          text: [
            "Use only the project's authorized delivery route. The owner controls acceptance and rejection.",
            "For wayfinder projects, submit committed work once with submit_candidate if offered. Otherwise use wayfinder submit from the same Paseo session with its own PASEO_AGENT_ID or verified --agent ID. Never substitute a provider name or another agent.",
            "Without a verified identity, prepare a handoff with the project, branch, full commit, checks and what to try. Leave submission to the originating session.",
            "Use wayfinder list to locate the candidate and wayfinder show ID locally to check its revision, round and latest feedback. Keep the raw record private. Recheck all three before acting on a draft. A changed target needs fresh review.",
            "A trial can be ready while its parent is pending. Check the pinned commit against the current base. A rebuild cannot land a parent.",
          ].join("\n"),
        };
      return {
        text: [
          runtimeGuide([medium,intent].join(" ")),
          "Use matching skills and creative judgment. Research facts as needed and investigate practitioners when precedent is missing, context is novel or a rethink is requested. Keep originals. Inspect actual output, reversal, reduced motion and relevant inputs. Disclose unverified behavior.",
          await recall([medium, intent].filter(Boolean).join(" ")),
        ].join("\n"),
      };
    },
  });
}
