// Optional isolated Electron rehearsal. Run with a disposable --user-data-dir.
const { app, BrowserWindow, session } = require("electron");
const path = require("node:path");
app.disableHardwareAcceleration();
app
  .whenReady()
  .then(async () => {
    session.defaultSession.webRequest.onBeforeRequest({ urls: ["http://*/*", "https://*/*"] }, (_, done) =>
      done({ cancel: true }),
    );
    const win = new BrowserWindow({
      show: false,
      width: 1130,
      height: 800,
      webPreferences: {
        backgroundThrottling: false,
        sandbox: true,
        nodeIntegration: false,
        contextIsolation: true,
      },
    });
    await win.loadFile(path.resolve("dist/trial.html"), { hash: "sketch" });
    win.webContents.enableDeviceEmulation({
      screenPosition: "desktop",
      screenSize: { width: 1130, height: 800 },
      viewSize: { width: 1130, height: 800 },
      deviceScaleFactor: 1,
      scale: 1,
    });
    const run = (js) => win.webContents.executeJavaScript(js);
    const wait = () => new Promise((r) => setTimeout(r, 340));
    const click = async (label) => {
      await wait();
      await run(
        `Array.from(document.querySelectorAll('[role=button]')).find(el=>el.innerText===${JSON.stringify(label)}).click()`,
      );
    };
    await click("expand");
    await click("compare");
    await click("1 · wide fan");
    await wait();
    if ((await run('document.querySelectorAll("iframe").length')) !== 2) throw Error("pair");
    await click("continue in draft");
    await wait();
    if (!(await run('document.querySelector("#draft").value.includes("wide fan")'))) throw Error("draft");
    console.log("desktop fixture passed", process.versions.electron);
    app.exit(0);
  })
  .catch((e) => {
    console.error(e);
    app.exit(1);
  });
