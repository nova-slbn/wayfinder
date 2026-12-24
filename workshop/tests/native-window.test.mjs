import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const python = "python3";
const qt = spawnSync(python, ["-c", "import PySide6"]).status === 0;
const hook = fileURLToPath(new URL("../tools/native/qt_marks.py", import.meta.url));
for (const mode of ["ordinary", "hidden-status-bar"]) {
  test("required Qt controls at first paint: " + mode, {skip: !qt}, t => {
    const dir = mkdtempSync(join(tmpdir(), "workshop-first-paint-"));
    t.after(() => rmSync(dir, {recursive:true, force:true}));
    const result = spawnSync(python, ["-B", "-c", `
import os, runpy, sys
from pathlib import Path
from PySide6.QtWidgets import QApplication, QMainWindow, QPushButton
from PySide6.QtCore import QTimer
app = QApplication([])
folder = Path(os.environ["WORKSHOP_MARKS_ATTEMPT"])
runpy.run_path(sys.argv[1])["attach"](app)
class Window(QMainWindow):
    def paintEvent(self, event):
        names = ("workshopMarkScreen", "workshopMarks")
        buttons = [self.findChild(QPushButton, name) for name in names]
        (folder / "painted").write_text(str(all(b and b.isVisible() and b.isEnabled() for b in buttons)))
        super().paintEvent(event)
window = Window()
if sys.argv[2] == "hidden-status-bar":
    window.statusBar().hide()
window.show()
QTimer.singleShot(80, app.quit)
app.exec()
if (folder / "painted").read_text() != "True":
    sys.exit(2)
`, hook, mode], {timeout:10000, env:{...process.env, QT_QPA_PLATFORM:"offscreen", WORKSHOP_MARKS_ATTEMPT:dir,
      WORKSHOP_QT_MARKS_DIR:dir, WORKSHOP_MARKS_PROJECT:"test", WORKSHOP_MARKS_ROUND:"1", WORKSHOP_MARKS_REVISION:"a".repeat(40)}});
    const allowed = mode === "ordinary";
    assert.equal(result.status, allowed ? 0 : 1, result.stderr.toString());
    assert.equal(existsSync(join(dir, "ready")), allowed);
    assert.equal(existsSync(join(dir, "painted")), allowed);
  });
}

const webEngine = spawnSync(python, ["-c", "from PySide6.QtWebEngineWidgets import QWebEngineView"]).status === 0;
test("marked WebEngine window remains interactive after the ready receipt", {skip: !webEngine}, t => {
  const dir = mkdtempSync(join(tmpdir(), "workshop-webengine-"));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  const result = spawnSync(python, ["-B", "-c", `
import os, runpy, sys
from pathlib import Path
from PySide6.QtCore import Qt
from PySide6.QtTest import QTest
from PySide6.QtWidgets import QApplication, QMainWindow, QPushButton
app = QApplication([])
runpy.run_path(sys.argv[1])["attach"](app)
from PySide6.QtWebEngineWidgets import QWebEngineView
window = QMainWindow()
web = QWebEngineView()
window.setCentralWidget(web)
loaded = []
web.loadFinished.connect(loaded.append)
web.setHtml("<title>Trial page</title><input autofocus>")
window.show()
window.activateWindow()
for _ in range(200):
    if loaded:
        break
    QTest.qWait(50)
assert loaded == [True]
assert (Path(os.environ["WORKSHOP_MARKS_ATTEMPT"]) / "ready").is_file()
QTest.qWait(1200)
web.setFocus()
QTest.keyClick(app.focusWidget(), Qt.Key.Key_M, Qt.ControlModifier | Qt.AltModifier)
marks = app.workshop_marks
assert marks.frozen and marks.frozen.isVisible()
marks.frozen.close()
QTest.qWait(50)
window.findChild(QPushButton, "workshopMarkScreen").click()
assert marks.frozen and marks.frozen.isVisible()
marks.frozen.close()
values = []
web.page().runJavaScript("document.title", 0, values.append)
for _ in range(100):
    if values:
        break
    QTest.qWait(50)
assert values == ["Trial page"]
`, hook], {timeout:25000, env:{...process.env, QT_QPA_PLATFORM:"offscreen", QTWEBENGINE_CHROMIUM_FLAGS:"--disable-gpu",
      WORKSHOP_MARKS_ATTEMPT:dir, WORKSHOP_QT_MARKS_DIR:dir, WORKSHOP_MARKS_PROJECT:"test",
      WORKSHOP_MARKS_ROUND:"1", WORKSHOP_MARKS_REVISION:"a".repeat(40)}});
  assert.equal(result.status, 0, result.error?.message ?? result.stderr.toString());
});
