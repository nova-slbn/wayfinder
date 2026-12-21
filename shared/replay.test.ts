import { expect, it, vi } from "vitest";
import {
  compile,
  compileStreaming,
  evaluate,
  initialState,
  specToMarkdown,
} from "./core";
import { renderReplyMarkdown, repairRequest, specProblems } from "./fallback";
import { segmentMessage } from "./segment";

const fence = (body: string) => "```ui\n" + body + "\n```";
const denied = async () => ({ ok: false as const, error: "denied" });
const hold =
  'Card("Reservation Hold Expiring",[Button("OK",Set($acknowledged,true))])';
const search =
  'Card("Reservation Unavailable",[Row([Button("No",Set($search,false)),Button("Yes",Set($search,true))])])';

it("replays independent old fences without requesting replacement messages or sending a reply", async () => {
  const reply = [hold, search].map(fence).join("\n\n");
  const blocks = segmentMessage(reply, "complete").filter(
    (s) => s.kind === "fence",
  );
  expect(blocks).toHaveLength(2);
  for (const [i, block] of blocks.entries()) {
    const { program, complete } = compileStreaming(block.code);
    expect(complete).toBe(true);
    const name = i ? "search" : "acknowledged";
    const state = initialState(program!);
    expect(state).toEqual({ [name]: false });
    const { roots, diagnostics } = evaluate(program!, state);
    expect(diagnostics).toEqual([]);
    const button = (value: boolean) =>
      expect.objectContaining({
        type: "Button",
        props: expect.objectContaining({
          action: [{ kind: "action", type: "set", name, value }],
        }),
      });
    expect(roots[0].props.children).toEqual(
      i
        ? [
            expect.objectContaining({
              props: expect.objectContaining({
                children: [button(false), button(true)],
              }),
            }),
          ]
        : [button(true)],
    );
  }
  expect(await repairRequest(reply, denied)).toBeNull();
  expect(
    await repairRequest(
      [
        fence("$acknowledged = true\n" + hold),
        fence("$search = false\n" + search),
      ],
      denied,
    ),
  ).toBeNull();
});

it("preserves explicit values and rejects ambiguous or unsafe state", () => {
  expect(
    initialState(compile("$acknowledged = true\n" + hold).program!),
  ).toEqual({ acknowledged: true });
  for (const spec of [
    "Text($missing)",
    "Text($search)\n" + search,
    "search = false\n" + search,
    'Button("x", Set($x, !$x))',
    'Button("x", Set($search, 1))\n' + search,
    'Button("x", Set($constructor, true))',
    'Button("x", Set($__proto__, false))',
    'Button("x", Set("x", true))',
    "$x = true\n$x = false\nText($x)",
  ])
    expect(compile(spec).program, spec).toBeNull();
});

it("normalizes named chart rows after evaluating data and preserves the text version", async () => {
  const spec =
    'd = Load("data.json")\nChart("bar",["a","b"],[{name:"A",values:d.map(x=>x*2)},{name:"B",values:[3,null],tone:"good"}])';
  const result = await specProblems(spec, async () => ({
    ok: true,
    value: [1, 2],
  }));
  expect(result.problems).toEqual([]);
  expect(result.roots?.[0].props.series).toEqual({
    A: [2, 4],
    B: { values: [3, null], tone: "good" },
  });
  expect(specToMarkdown(spec.replace('Load("data.json")', "[1,2]"))).toContain(
    "4",
  );
  for (const rows of [
    "[[1]]",
    '[{name:"A",values:[1]},{name:"A",values:[2]}]',
    '[{name:" ",values:[1]}]',
    '[{name:"A",values:["1"]}]',
    '[{name:"__proto__",values:[1]}]',
    '[{name:"A",values:[1],tone:"bogus"}]',
    '[1,{name:"A",values:[1]}]',
    '[{name:"A",values:[1],extra:2}]',
  ])
    expect(
      (await specProblems('Chart("bar",["a"],' + rows + ")", denied)).problems
        .length,
      rows,
    ).toBeGreaterThan(0);
});

it("accepts leading decimals, muted text and base-ten logs through the existing expression rules", async () => {
  const result = await specProblems(
    'Slider($n, 0, 3, .5)\nText(Math.log10(Math.max(...[.1,.25,-.2e1])),tone:"muted")',
    denied,
  );
  expect(result.problems).toEqual([]);
  expect(result.roots?.[1].props).toEqual({
    text: String(Math.log10(0.25)),
    tone: "muted",
  });
  expect(specToMarkdown("Text(Math.sin(Math.PI/2) + Math.cos(0))")).toContain(
    "2",
  );
  expect(
    specToMarkdown("Math = {PI: 7}\nsin = x => x + 1\nText(sin(Math.PI))"),
  ).toContain("8");
  for (const spec of [
    "Text(Math.E)",
    "Text(Math)",
    "Text(.)",
    "Text(.5abc)",
    "Text(Math.log10())",
    "Text(Math.random())",
    'Text("x",tone:"badly")',
  ])
    expect(compile(spec).program).toBeNull();
});

it("keeps bad fences as source without loading a prefix and isolates repair to failing blocks", async () => {
  const broken = 'Card("broken",[Text(Load("file.json"))])\n])';
  const good = 'Text("still here")';
  const duplicate = 'Entity("item",url:"a",url:"b")';
  const load = vi.fn(denied);
  const reply = [broken, good, duplicate].map(fence).join("\n");
  const text = await renderReplyMarkdown(reply, load);
  expect(text).toContain(broken);
  expect(text).toContain("still here");
  const request = await repairRequest(reply, load);
  expect(request).toContain("Block 1:");
  expect(request).not.toContain("Block 2:");
  expect(request).toContain("Block 3:");
  expect(load).not.toHaveBeenCalled();
  expect(
    await repairRequest(fence('Text(Load("private.json"))'), load),
  ).toContain("denied");
});
