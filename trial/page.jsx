import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import contribute from "product/index.client.tsx";
import movement from "../wayfinder/movement.html";
import phrase from "./proof.html";
import sketch from "../wayfinder/sleeves.html";
import { question, seats } from "./room.mjs";
import { trial, usePaseo, HtmlFrame } from "./host";
const registrations = {},
  renderers = {};
let transform, pill;
contribute(
  new Proxy(
    {
      paseo: usePaseo(),
      addTimelineTransformer: (c) =>
        (transform = (item, phase) =>
          USE_PROJECTION
            ? require("./projection").project(c, item, phase)
            : c.transform({ item, phase })?.items),
      addTimelineRenderer: (c) => (renderers[c.kind] = c),
      addComposerPill: (c) => {
        pill = c.button;
        trial.refresh();
        return {
          update: (v) => {
            Object.assign(pill, v);
            trial.refresh();
          },
          remove: () => {
            pill = null;
            trial.refresh();
          },
        };
      },
    },
    {
      get: (t, k) =>
        t[k] ||
        ((c) => {
          registrations[k] = c;
        }),
    },
  ),
);
const fence = (s, lang = "ui") => "~~~" + lang + "\n" + s + "\n~~~";
const cost = `$seats = 12
$plan = "Studio"
rate = $plan == "Studio" ? 29 : 12
Card("Listening room", [
 Row([Metric("Monthly", "$" + fmt(rate * $seats)), Metric("Annual", "$" + fmt(12 * rate * $seats))]),
 Row([Choice($plan, ["Basic","Studio"], label:"Plan"), Slider($seats, 1, 50, label:"Seats")]),
 Details("Rate per listener", [Text("$" + rate + " a month")]),
 Button("include equipment", Queue("Include equipment")),
 Button("send estimate", Send($plan + ", " + $seats + " listeners"), variant:"primary")
])`;
const b = sketch.replace("waterfall", "wide fan").replace("spread=34", "spread=73");
trial.sketch = b;
const examples = {
  movement: "Both movements finish on Sleep. Where do they differ?\n" + fence(sketch + movement, "app"),
  timing:
    "When should the last note arrive? Adjust it, then expand to try a variation." +
    "\n" +
    fence(phrase, "app"),
  ...(PHRASE_BUILD
    ? {
        review:
          "Local build · " +
          PHRASE_BUILD.revision.slice(0, 8) +
          " · round " +
          PHRASE_BUILD.round +
          "\nExpand and compare with last note to try a change." +
          "\n" +
          fence(PHRASE_BUILD.proof, "app"),
      }
    : {}),
  reference: fence(cost.replace('label:"Seats"', 'label:"Seats",reference:12')),
  trend: fence(
    'Card("Listening time", [Chart("line",["Mon","Tue","Wed","Thu","Fri","Sat","Sun"],{Streaming:[44,79,108,92,57,127,146],Vinyl:[20,32,37,56,80,74,92]},unit:"min")])',
  ),
  estimate: "Adjust the room size to see both totals.\n" + fence(cost),
  sketch: fence(sketch, "app"),
  ...(Object.keys(TRIAL_VIDEO).length ? {media: ["sample.mp4","sample.webm","large.html"].map(path=>fence('File("'+path+'")')).join("\n")} : {}),
  mixed: [
    "Choose a recording.",
    fence('Card("Field recordings", [File("large.html"), File("sample.mp4")])'),
    fence('Timeline([{time:"4:00",title:"Arrival"}])'),
    ...["North","South"].map(place=>fence('Card("Survey of the bird recordings from the quiet hours at dawn by the water · '+place+'", [Table(["Site"], [["'+place+'"]])])')),
  ].join("\n"),
  nested: fence('File("nested.html")'),
  refused: fence('Card("Files", [File("oversize.mp4"),File("unsupported.mp4"),File("oversize.html")])'),
  attachment: fence('File("sleeves.html")'),
  recovery: fence('<script>throw Error("broken")</script>', "app"),
  stream: fence(cost),
  unfinished: "~~~app\n<title>unfinished</title>",
  form: fence('$name = ""\nForm([Input($name,label:"Record name")])'),

  gallery: null,
  settings: null,
  conversation: question + "\n" + fence(seats),
  ...(ORIGINAL ? { original: fence(ORIGINAL, "app") } : {}),
};
const history = (items) =>
  items.map((html) => ({
    item: { type: "assistant_message", text: fence(html, "app") },
  }));
function Page() {
  const [key, choose] = useState(location.hash.slice(1) || "estimate"),
    [light, tint] = useState(false),
    [open, toggle] = useState(false);
  const [count, setCount] = useState(0);
  trial.history = history(
    key === "review" ? [phrase] : key === "timing" ? (PHRASE_BUILD ? [PHRASE_BUILD.proof] : []) : [b, sketch],
  );
  trial.refresh = () => setCount((c) => c + 1);
  const [size, resize] = useState(innerWidth);
  React.useEffect(() => {
    window.onresize = () => resize(innerWidth);
  }, []);
  const [cursor, advance] = useState(Infinity);
  React.useEffect(() => {
    if (key !== "stream") return;
    let n = 0;
    const id = setInterval(() => {
      advance((n += 10));
      if (n >= examples.stream.length) clearInterval(id);
    }, 100);
    return () => clearInterval(id);
  }, [key]);
  const colors = light
    ? {
        surface0: "#fffdf9",
        surface1: "#f7f3ed",
        surface2: "#ece8e2",
        foreground: "#201e29",
        foregroundMuted: "#655d68",
        accent: "#006c67",
        accentForeground: "white",
        border: "#c4bbb4",
        statusSuccess: "#226c40",
        statusWarning: "#965100",
        statusDanger: "#ab2740",
      }
    : {
        surface0: "#13151c",
        surface1: "#1c202a",
        surface2: "#282d39",
        foreground: "#f2ede7",
        foregroundMuted: "#adb2c2",
        accent: "#89d7cd",
        accentForeground: "#101519",
        border: "#404351",
        statusSuccess: "#a2d795",
        statusWarning: "#f4c482",
        statusDanger: "#ff9799",
      };
  document.body.style.cssText =
    "--bg:" + colors.surface0 + ";--ink:" + colors.foreground + ";--quiet:" + colors.foregroundMuted;
  const props = {
    theme: { colors },
    layout: { compact: size < 650, platform: "web" },
    agentId: "trial",
    timestamp: new Date(0),
    params: {},
    context: "agent",
    host: { id: "fixture" },
  };
  const text = examples[key]?.slice(0, key === "stream" ? cursor : Infinity);
  const [reply, record] = useState(() => readFixtureReply());
  function readFixtureReply() {
    try {
      return localStorage.getItem("genui.fixture.last:" + location.pathname) || "";
    } catch {
      return "";
    }
  }
  trial.onReply =
    key === "conversation"
      ? (text) => {
          try {
            localStorage.setItem("genui.fixture.last:" + location.pathname, text);
          } catch {}
          record(text);
        }
      : null;
  const rows =
    key === "conversation" && CHECKED_ROWS.length
      ? CHECKED_ROWS
      : text &&
        transform(
          { type: "assistant_message", messageId: key, text },
          text === examples[key] ? "complete" : "streaming",
        );
  const next =
    key === "conversation" &&
    reply &&
    transform(
      {
        type: "assistant_message",
        messageId: "room-plan",
        text: "Try this arrangement, then compare the wider version.\n" + examples.sketch,
      },
      "complete",
    );
  function renderRow(item, i) {
    const { Component, schema } = renderers[item.kind];
    return <Component key={item.id ?? i} {...props} item={{ ...item, data: schema.parse(item.data) }} />;
  }
  // The combined package registers the library screen with the star; the conversation entry always registers the panel.
  const Screen = (key === "gallery" ? (registrations.addScreen ?? registrations.addWorkspacePanel) : registrations.addSettingsScreen).Component;
  const Pop = pill?.behavior.Content;
  return (
    <main>
      <nav>
        local trial · {HtmlFrame ? "Paseo web frame" : "legacy web frame"}
        <select
          aria-label="example"
          value={key}
          onChange={(e) => {
            choose(e.target.value);
            location.hash = e.target.value;
            advance(0);
            document.querySelector("output").textContent = "";
          }}
        >
          {Object.keys(examples).map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
        <button onClick={() => tint(!light)}>{light ? "dark" : "light"}</button>
        <label>
          <input type="checkbox" onChange={(e) => (trial.fail = e.target.checked)} />
          fail requests
        </label>
      </nav>
      <article key={key} style={text == null ? { display: "flex", flexDirection: "column", height: "82vh" } : undefined}>
        {text == null ? <Screen {...props} workspaceId="fixture" openScreen={() => {}} /> : rows ? rows.map(renderRow) : text}
        {next && (
          <>
            <p>you · {reply}</p>
            {next.map(renderRow)}
          </>
        )}
      </article>
      {pill && <button onClick={() => toggle(!open)}>{pill.label}</button>}
      {open && Pop && <Pop {...props} close={() => toggle(false)} />}
      <footer>
        <output aria-live="polite" />
        <textarea id="draft" placeholder="local composer · nothing leaves this page" />
      </footer>
    </main>
  );
}
createRoot(document.querySelector("#root")).render(<Page />);
