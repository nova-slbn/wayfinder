import { createInterface } from "node:readline";
import { ensureCoreToken, resolveCoreConfig } from "./config";

export async function runMcpStdio(portOverride?: number) {
  const config = resolveCoreConfig(portOverride ? { port: portOverride } : {});
  const token = ensureCoreToken(config.tokenFile);
  const endpoint = `http://${config.host}:${config.port}/mcp`;

  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  for await (const line of rl) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let id: unknown = null;
    try {
      const parsed = JSON.parse(trimmed) as { id?: unknown };
      id = parsed.id ?? null;
    } catch {
      process.stdout.write(
        JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }) + "\n",
      );
      continue;
    }
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: trimmed,
      });
      if (res.status === 204) continue;
      const text = await res.text();
      if (text.trim()) process.stdout.write(text.trim() + "\n");
    } catch (err) {
      process.stdout.write(
        JSON.stringify({
          jsonrpc: "2.0",
          id,
          error: {
            code: -32000,
            message: `Wayfinder Core unreachable at ${endpoint}: ${(err as Error).message}`,
          },
        }) + "\n",
      );
    }
  }
}
