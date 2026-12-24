import { detectTailscaleIpv4, ensureCoreToken, resolveCoreConfig } from "./config";
import { runMcpStdio } from "./mcp-stdio";
import { CoreServer } from "./server";
import { summarizeTelemetry } from "./telemetry";
import { join } from "node:path";

async function main() {
  const args = process.argv.slice(2);
  const cmd = args[0] || "help";

  if (cmd === "serve") {
    const tailscale = args.includes("--tailscale");
    const portIdx = args.indexOf("--port");
    const port = portIdx >= 0 ? Number(args[portIdx + 1]) : undefined;
    const dataIdx = args.indexOf("--data-dir");
    const dataDir = dataIdx >= 0 ? args[dataIdx + 1] : undefined;

    const tsHost = tailscale ? process.env.WAYFINDER_TAILSCALE_HOST || detectTailscaleIpv4() : undefined;
    const config = resolveCoreConfig({
      ...(port ? { port } : {}),
      ...(dataDir ? { dataDir } : {}),
      ...(tsHost ? { tailscaleHost: tsHost } : {}),
    });
    const token = ensureCoreToken(config.tokenFile);
    const server = new CoreServer({ config, token });
    const bound = await server.start();
    console.error(
      `Wayfinder Core listening on ${bound.hosts.map((h) => `http://${h}:${bound.port}`).join(", ")}`,
    );

    const shutdown = async () => {
      await server.stop();
      process.exit(0);
    };
    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
    return;
  }

  if (cmd === "mcp") {
    const portIdx = args.indexOf("--port");
    const port = portIdx >= 0 ? Number(args[portIdx + 1]) : undefined;
    await runMcpStdio(port);
    return;
  }

  if (cmd === "stats") {
    const config = resolveCoreConfig();
    const summary = await summarizeTelemetry(join(config.dataDir, "telemetry.jsonl"));
    console.log(JSON.stringify(summary, null, 2));
    return;
  }

  if (cmd === "token") {
    const config = resolveCoreConfig();
    const token = ensureCoreToken(config.tokenFile);
    if (args.includes("--reveal")) {
      console.log(token);
    } else {
      console.log(config.tokenFile);
    }
    return;
  }

  console.log(
    [
      "wayfinder core <command>",
      "  serve [--port 47390] [--tailscale] [--data-dir PATH]",
      "  mcp [--port 47390]",
      "  stats",
      "  token [--reveal]",
    ].join("\n"),
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
