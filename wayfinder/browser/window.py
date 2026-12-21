"""A Qt host for wayfinder's own star and its printed controls."""

import json
import secrets
import sys
from pathlib import Path
from PySide6.QtCore import Qt, QUrl, QTimer
from PySide6.QtGui import (
    QIcon,
    QColor,
    QDesktopServices,
    QShortcut,
    QKeySequence,
)
from PySide6.QtWidgets import QApplication, QToolButton, QWidget
from PySide6.QtWebEngineCore import QWebEnginePage, QWebEngineSettings
from PySide6.QtWebEngineWidgets import QWebEngineView

# Only the top document reports the painted canvas. The proof iframe never
# receives the private prefix or a channel to native window operations.
OBSERVER = """
(prefix => {
  let prior;
  const update = () => {
    const paper=document.querySelector('canvas[data-phase]');
    if(!paper || !paper.width || !paper.height)return;
    const clasp=document.querySelector('[data-face="control"]');
    const low=clasp && clasp.getBoundingClientRect().top>paper.clientHeight*.75;
    const record=JSON.stringify([paper.clientWidth,low?paper.clientHeight-32:0]);
    if(record!==prior){prior=record;console.info(prefix+record)}
  };
  new MutationObserver(update).observe(document.body,{subtree:true,attributes:true,childList:true});
  update();
})
"""


class Page(QWebEnginePage):
    def __init__(self, view, address):
        super().__init__(view)
        self.key = secrets.token_hex(24)
        self.address = address
        self.setBackgroundColor(QColor(Qt.transparent))
        self.settings().setAttribute(
            QWebEngineSettings.LocalContentCanAccessFileUrls, False
        )
        self.newWindowRequested.connect(self.external)
        self.loadFinished.connect(self.observe)

    def external(self, request):
        url = request.requestedUrl()
        if request.isUserInitiated() and url.scheme() in ("https", "http"):
            QDesktopServices.openUrl(url)

    def acceptNavigationRequest(self, url, kind, main):
        if not main:
            return url.scheme() in ("about", "data", "blob")
        return url == self.address

    def observe(self, ok):
        if ok:
            self.runJavaScript(OBSERVER + "(" + json.dumps(self.key) + ")")

    def javaScriptConsoleMessage(self, level, text, line, source):
        if text.startswith(self.key):
            self.parent().outline(*json.loads(text[len(self.key) :]))
        elif level == QWebEnginePage.ErrorMessageLevel:
            print("wayfinder renderer", line, text[:160], file=sys.stderr)


class Grip(QWidget):
    def mousePressEvent(self, e):
        if e.button() == Qt.LeftButton:
            self.window().windowHandle().startSystemMove()

    def mouseDoubleClickEvent(self, e):
        self.window().fit()


class Star(QWebEngineView):
    def __init__(self, address):
        super().__init__()
        self.setWindowTitle("wayfinder")
        self.setWindowIcon(
            QIcon(str(Path(__file__).resolve().parents[1] / "assets/icon.png"))
        )
        self.setWindowFlags(
            Qt.Window | Qt.FramelessWindowHint | Qt.NoDropShadowWindowHint
        )
        self.setAttribute(Qt.WA_TranslucentBackground)
        self.setStyleSheet("background:transparent")
        self.setPage(Page(self, address))
        self.grip = Grip(self)
        self.grip.setCursor(Qt.SizeAllCursor)
        self.grip.setToolTip("Move · double-click to fit")
        self.buttons = []
        for text, name, fn in [
            ("−", "Minimize", self.showMinimized),
            ("×", "Close", self.close),
        ]:
            b = QToolButton(self)
            b.setText(text)
            b.setAccessibleName(name)
            b.setToolTip(name)
            b.setStyleSheet(
                "QToolButton{color:#c5cfe1;font-size:17px;border:0}QToolButton:hover,QToolButton:focus{color:#f0a184;font-weight:bold}"
            )
            b.clicked.connect(fn)
            self.buttons.append(b)
        QShortcut(QKeySequence("Ctrl+W"), self, activated=self.close)
        QShortcut(QKeySequence("F11"), self, activated=self.fit)
        bounds = self.screen().availableGeometry()
        self.resize(min(1320, bounds.width()), min(890, bounds.height()))
        self.move(bounds.center() - self.rect().center())
        self.started = False
        self.setWindowOpacity(0)
        self.show()
        self.setUrl(address)

    def fit(self):
        if self.isMaximized():
            self.showNormal()
        else:
            self.showMaximized()

    def outline(self, width, top):
        # The canvas paints the whole desk. A polygon mask cuts off the
        # opening and the clasp. Keep native controls clear of the clasp.
        self.grip.setGeometry(0, top, 36, 32)
        self.grip.raise_()
        for i, b in enumerate(self.buttons):
            b.setGeometry(width - 38 + 19 * i, top + 2, 19, 28)
            b.raise_()
        if not self.started:
            self.started = True
            self.setWindowOpacity(1)
            self.show()
            self.raise_()
            self.activateWindow()
            print("ready", flush=True)


if __name__ == "__main__":
    app = QApplication(["wayfinder"])
    address = QUrl(sys.stdin.readline().strip())
    if address.host() != "127.0.0.1" or address.scheme() != "http":
        sys.exit(1)
    window = Star(address)
    QTimer.singleShot(11000, lambda: None if window.started else app.quit())
    sys.exit(app.exec())
