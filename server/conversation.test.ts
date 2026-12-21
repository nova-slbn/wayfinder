import { it, expect, vi } from "vitest";
import contribute from "../index.server";
import { renderUiTool } from "./render-tool";
import { genuiBlockDataSchema } from "../shared/rpc";
import { compile, evaluate, initialState } from "../shared/core";


it("runs the plugin's setup, retired demo, checked render and stop against a local timeline", async () => {
  const hooks = new Map(),
    methods = new Map();
  const settings = { autoInstructions: true, autoRepair: true, webLookups: false, extraFolders: "" };
  const unsubscribe = vi.fn();
  const stop = contribute({
    registerSettings: () => ({
      read: async () => ({ status: "ready", values: settings }),
      subscribe: () => unsubscribe,
    }),
    addHook: (name: string, handler: unknown) => hooks.set(name, handler),
    handle: (rpc: { name: string }, handler: unknown) => methods.set(rpc.name, handler),
  } as never);
  const timeline: any[] = [];
  const send = vi.fn();
  const agent = {
    id: "test",
    send,
    timeline: {
      append: async (item: unknown) => timeline.push({ item }),
      refetch: async () => ({ entries: timeline }),
    },
  };
  const ctx = { agent, paseo: { agents: { ref: () => agent } } };
  const create = hooks.get("agent.create.before");
  const request = { config: { systemPrompt: "owner" } };
  const taught = await create({ request });
  expect(taught.config.systemPrompt).toContain("wayfinder_check");
  expect(await create({ request: taught })).toBeUndefined();
  settings.autoInstructions = false;
  expect(await create({ request })).toBeUndefined();
  settings.autoInstructions = true;
  expect((await methods.get("genui.append_demo")({ agentId: "test" }, ctx)).appended).toBe(false);
  const shown = await renderUiTool.execute(
    { answer: "Estimate", spec: 'Row([Metric("Price","12")],minWidth:130)' },
    ctx as never,
  );
  expect(shown.isError).not.toBe(true);
  expect(timeline.map((x) => x.item.kind)).toEqual(["genui-text", "genui-block"]);
  for (const { item } of [timeline[1]]) {
    const { code } = genuiBlockDataSchema.parse(item.data);
    const { program } = compile(code);
    expect(evaluate(program!, initialState(program!)).diagnostics).toEqual([]);
  }
  const invalid = await renderUiTool.execute({ answer: "Test", spec: "Unknown()" }, ctx as never);
  expect(invalid.isError).toBe(true);
  expect(timeline.length).toBe(2);
  expect(hooks.has("agent.turn.after")).toBe(false); expect(hooks.has("agent.permission.before")).toBe(false); expect(send).not.toHaveBeenCalled();
  stop!();
  expect(unsubscribe).toHaveBeenCalled();
});

it.each(["hermes", "hermes-larc", "example-provider"])(
  "offers a working example through tools alone for %s",
  async (provider) => {
    const hooks = new Map();
    const values = { autoInstructions: true, autoRepair: false, webLookups: false, extraFolders: "" };
    const stop = contribute({
      registerSettings: () => ({ read: async () => ({ status: "ready", values }), subscribe: () => () => {} }),
      addHook: (name: string, handler: unknown) => hooks.set(name, handler),
      handle: () => {},
    } as never);
    const submit = { name: "submit_candidate" };
    const request = { agentId: "fixture-" + provider, provider, tools: [submit], env: { EXISTING: "yes" } };
    const open = () => hooks.get("agent.open.before")({ request });
    const result = await open();
    expect(result.env.EXISTING).toBe("yes");
    const [original, render, check, guide] = result.tools;
    expect(original).toBe(submit);
    expect(guide.name).toBe("wayfinder_guide");
    expect(check.name).toBe("wayfinder_check");
    expect((await guide.execute({medium:"jsx"})).text).toContain("ReactDOM.createRoot");
    const start = await guide.execute(guide.input.parse({}));
    expect(start.text).toContain("reversal"); const spec = 'Text("Example")';
    const append = vi.fn();
    const ctx = { agent: { id: request.agentId }, paseo: { agents: { ref: () => ({ timeline: { append } }) } } };
    const reference = await guide.execute({ topic: "reference" });
    const created = await hooks.get("agent.create.before")({ request: { config: {} } });
    expect(reference.text).toContain(created.config.systemPrompt);
    expect((await guide.execute({ topic: "trial" })).text).toContain("submit_candidate");
    expect((await render.execute({ answer: "Example", spec }, ctx)).isError).not.toBe(true);
    expect(append).toHaveBeenCalledTimes(2);
    values.autoInstructions = false;
    expect((await open()).tools).toEqual([submit]);
    stop!();
  },
);
