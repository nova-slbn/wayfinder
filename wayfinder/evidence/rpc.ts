import { defineRpc } from "@getpaseo/plugin";
import { request, reply } from "./contract";

export const evidenceRpc = defineRpc({
  name: "wayfinder.evidence",
  input: request,
  output: reply,
});
