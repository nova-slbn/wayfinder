import {scripts} from "../runtime/build.mjs";
import { execFileSync } from "node:child_process";
import { build } from "esbuild";
import { resolve } from "node:path";
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
const source = process.env.TRIAL_ROOT || ".";
const host = process.env.HOST_SRC;
const hosted = process.env.TEST_PASEO_SERVER
  ? await (await import("./host-compiler.mjs")).compileFixture(process.env.TEST_PASEO_SERVER, source)
  : null;
const files = {"Slider.ui":readFileSync("fixtures/gallery/Slider.ui","utf8")}, data = {};
const alias = {
  "react-native": "react-native-web",
  "@getpaseo/plugin/client": resolve("trial/host.jsx"),
  product: resolve(source),
  react: resolve("node_modules/react"),
  "react-i18next": resolve("trial/lang.js"),
};
if (host) Object.assign(alias, { "@": resolve(host), frame: resolve(host, "html-frame/index.web.tsx") });
else alias.frame = resolve("trial/no-frame.js");
const videos = {};
if (process.env.MEDIA_TRIAL) {
  mkdirSync("dist/media", { recursive: true });
  for (const ext of ["mp4","webm"]) {
    const name = "sample." + ext;
    const file = "dist/media/" + name;
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i",
      "testsrc2=size=320x180:rate=12", "-t", "4", file]);
    videos[name] = "data:video/" + ext + ";base64," + readFileSync(file).toString("base64");
  }
}
const out = await build({
  entryPoints: ["trial/page.jsx"],
  alias,
  bundle: true,
  write: false,
  minify: true,
  jsx: "automatic",
  nodePaths: [resolve("node_modules")],
  tsconfigRaw: { compilerOptions: { jsx: "react-jsx" } },
  plugins: [
    {
      name: "fixture",
      setup(b) {
        if (hosted) {
          b.onResolve({ filter: /^product\/index\.client\.tsx$/ }, () => ({
            path: "client",
            namespace: "factory",
          }));
          b.onLoad({ filter: /.*/, namespace: "factory" }, () => ({
            contents: hosted.contents,
            resolveDir: resolve("."),
          }));
        }
        b.onResolve({ filter: /^@getpaseo\/plugin\/client\// }, () => ({ path: resolve("trial/host.jsx") }));
      },
    },
  ],
  define: {
    ...await scripts(),
    TRIAL_VIDEO: JSON.stringify(videos),
    WAYFINDER_PACKAGE: JSON.stringify(!!process.env.CANVAS_TRIAL),
    WAYFINDER_STAR:JSON.stringify("data:image/svg+xml;base64,"+readFileSync(source+"/wayfinder/logo.svg","base64")),
    "process.env.NODE_ENV": '"production"',
    USE_PROJECTION: JSON.stringify(Boolean(host)),
    CHECKED_ROWS: JSON.stringify(hosted?.rows ?? []),
    EXAMPLES: JSON.stringify(files),
    FIXTURES: JSON.stringify(data),
    PHRASE_BUILD: JSON.stringify(
      process.env.PHRASE_BUILD ? JSON.parse(readFileSync(process.env.PHRASE_BUILD, "utf8")) : null,
    ),
    ORIGINAL: JSON.stringify(process.env.SKETCH ? readFileSync(process.env.SKETCH, "utf8") : ""),
  },
  loader: { ".html": "text", ".svg": "text" },
});
mkdirSync("dist", { recursive: true });
const name = process.env.TRIAL_OUT || "dist/trial.html";
writeFileSync(
  name,
  readFileSync("trial/shell.html", "utf8").replace("/*bundle*/", () =>
    out.outputFiles[0].text.replace(/<\/script/gi, "<\\/script"),
  ),
);
console.log("Open " + resolve(name));
