"""Attach native marking to a trial’s existing QApplication."""
import json
import mimetypes
import os
from pathlib import Path
from uuid import uuid4

from PySide6 import QtCore, QtGui, QtWidgets

Qt = QtCore.Qt
W = QtWidgets


class PinDialog(W.QDialog):
    """Keep the selected bytes with the pin, even if an original file later moves."""
    def __init__(self, parent):
        super().__init__(parent)
        self.setWindowTitle("Pin feedback")
        layout = W.QVBoxLayout(self)
        self.note = W.QPlainTextEdit()
        self.note.setPlaceholderText("What should change here?")
        layout.addWidget(self.note)
        self.files = []
        self.listing = W.QListWidget()
        layout.addWidget(self.listing)
        actions = W.QHBoxLayout()
        layout.addLayout(actions)
        for label, callback in (("Attach files", self.pick), ("Remove", self.remove)):
            button = W.QPushButton(label)
            button.clicked.connect(callback)
            actions.addWidget(button)
        self.record = W.QPushButton("Record audio")
        actions.addWidget(self.record)
        self.record.clicked.connect(self.toggle_record)
        self.status = W.QLabel()
        self.status.setWordWrap(True)
        layout.addWidget(self.status)
        self.buttons = W.QDialogButtonBox(W.QDialogButtonBox.StandardButton.Save | W.QDialogButtonBox.StandardButton.Cancel)
        self.buttons.accepted.connect(self.accept)
        self.buttons.rejected.connect(self.reject)
        layout.addWidget(self.buttons)
        self.temp = QtCore.QTemporaryDir()
        self.audio_path = Path(self.temp.path()) / "voice-note.ogg"
        self.recorder = QtCore.QProcess(self)
        self.recorder.finished.connect(self.finished_record)
        self.recorder.errorOccurred.connect(self.record_error)

    def problem(self, cause, action, code):
        self.status.setText(f"{cause} Your pin is still open.\n{action}\n{code}")

    def add_file(self, path):
        remaining = 8 * 1024 * 1024 - sum(len(data) for _, data in self.files)
        try:
            if len(self.files) >= 8 or not path.is_file() or path.stat().st_size > remaining:
                raise ValueError()
            with path.open("rb") as source:
                data = source.read(remaining + 1)
            if len(data) > remaining:
                raise ValueError()
        except (OSError, ValueError):
            self.problem("This file could not be attached within the eight-file, 8 MiB limit.",
                         "Choose a smaller readable file.", "native-mark-file")
            return False
        self.files.append((path.name, data))
        self.listing.addItem(path.name)
        self.status.clear()
        return True

    def pick(self):
        paths, _ = W.QFileDialog.getOpenFileNames(self, "Attach files")
        for path in paths:
            if not self.add_file(Path(path)):
                break

    def remove(self):
        index = self.listing.currentRow()
        if index >= 0:
            del self.files[index]
            self.listing.takeItem(index)

    def toggle_record(self):
        if self.recorder.state() != QtCore.QProcess.ProcessState.NotRunning:
            self.recorder.write(b"q\n")
            self.record.setEnabled(False)
            return
        env = QtCore.QProcessEnvironment.systemEnvironment()
        # The trial has a private XDG runtime. Pulse on Linux also accepts the host's Unix socket.
        socket = Path(f"/run/user/{os.getuid()}/pulse/native")
        if not env.contains("PULSE_SERVER") and socket.is_socket():
            env.insert("PULSE_SERVER", "unix:" + str(socket))
        self.recorder.setProcessEnvironment(env)
        self.buttons.button(W.QDialogButtonBox.StandardButton.Save).setEnabled(False)
        self.record.setText("Stop recording")
        self.status.setText("Recording…")
        self.recorder.start("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "pulse",
            "-i", "default", "-t", "300", "-ac", "1", "-c:a", "libopus", "-b:a", "32k", str(self.audio_path)])

    def record_idle(self):
        self.record.setText("Record audio")
        self.record.setEnabled(True)
        self.buttons.button(W.QDialogButtonBox.StandardButton.Save).setEnabled(True)

    def record_error(self, _):
        self.record_idle()
        self.problem("The recorder could not start or stopped early.", "Select a recording using Attach files.", "native-mark-recorder")

    def finished_record(self, code, _):
        self.record_idle()
        if code == 0 and self.audio_path.is_file() and self.audio_path.stat().st_size:
            self.add_file(self.audio_path)
        else:
            self.record_error(None)

    def done(self, result):
        if self.recorder.state() != QtCore.QProcess.ProcessState.NotRunning:
            self.recorder.kill()
            self.recorder.waitForFinished(2000)
        super().done(result)


class FrozenView(W.QWidget):
    def __init__(self, window, image, save):
        super().__init__(window)
        self.image = image
        self.save_mark = save
        self.setGeometry(window.rect())
        self.setCursor(Qt.CursorShape.CrossCursor)
        self.setFocusPolicy(Qt.FocusPolicy.StrongFocus)
        self.setAttribute(Qt.WidgetAttribute.WA_DeleteOnClose)
        self.show()
        self.raise_()
        self.setFocus()

    def paintEvent(self, _):
        painter = QtGui.QPainter(self)
        painter.drawPixmap(self.rect(), self.image)

    def keyPressEvent(self, event):
        if event.key() == Qt.Key.Key_Escape:
            self.close()
        else:
            event.accept()

    def mousePressEvent(self, event):
        if event.button() != Qt.MouseButton.LeftButton:
            return
        pos = event.position()
        x, y = pos.x() / self.width(), pos.y() / self.height()
        dialog = PinDialog(self)
        if dialog.exec() == W.QDialog.DialogCode.Accepted:
            self.save_mark(self.image, x, y, dialog.note.toPlainText(), dialog.files)
        dialog.deleteLater()
        self.close()


class Marks(QtCore.QObject):
    def __init__(self, app, path, identity):
        super().__init__(app)
        self.path, self.identity = path, identity
        self.path.mkdir(parents=True, exist_ok=True, mode=0o700)
        self.attempt = os.environ.get("WORKSHOP_MARKS_ATTEMPT")
        self.frozen = None
        self.history = None
        # attach(app) may run before the app constructs its first window. Observe
        # only public Python window objects. An application-wide Python filter
        # forces Shiboken to wrap private objects during WebEngine construction.
        for widget in app.topLevelWidgets():
            if isinstance(widget, (W.QMainWindow, W.QDialog)):
                self.watch_window(widget)
        for window_type in (W.QMainWindow, W.QDialog):
            self.watch_construction(window_type)

    def watch_construction(self, window_type):
        original_init = window_type.__init__

        def initialize(window, *args, **kwargs):
            original_init(window, *args, **kwargs)
            self.watch_window(window)

        def restore():
            if window_type.__init__ is initialize:
                window_type.__init__ = original_init

        self.parent().destroyed.connect(restore)
        window_type.__init__ = initialize

    def watch_window(self, window):
        window.installEventFilter(self)
        for sequence, action in (("Ctrl+Alt+M", self.capture), ("Ctrl+Alt+Shift+M", self.show_history)):
            shortcut = QtGui.QShortcut(QtGui.QKeySequence(sequence), window)
            shortcut.setAutoRepeat(False)
            shortcut.activated.connect(action)

    def records(self):
        return [json.loads(p.read_text()) for p in sorted(self.path.glob("*.json"))]

    def save(self, image, x, y, note, files=()):
        key = QtCore.QDateTime.currentDateTimeUtc().toString("yyyyMMdd-hhmmss-zzz") + "-" + uuid4().hex[:8]
        # Store the original and mark separately. Export an annotated copy for feedback.
        if not image.save(str(self.path / (key + ".png"))):
            raise OSError("Could not save the captured window")
        record = dict(self.identity, key=key, x=x, y=y, note=note)
        if files:
            record["attachments"] = []
            for index, (name, data) in enumerate(files):
                (self.path / f"{key}-file-{index}").write_bytes(data)
                record["attachments"].append({"name": name, "mime": mimetypes.guess_type(name)[0] or "application/octet-stream"})
        self.annotated(record).save(str(self.path / (key + "-marked.png")))
        file = self.path / (key + ".json")
        tmp = file.with_suffix(".tmp")
        tmp.write_text(json.dumps(record, ensure_ascii=False))
        os.replace(tmp, file)
        self.app_status()

    def app_status(self):
        for window in W.QApplication.topLevelWidgets():
            if isinstance(window, W.QMainWindow):
                window.statusBar().showMessage(f"Mark saved · {len(self.records())} marks · Open Trial marks on the workshop card to draw or record", 8000)

    def capture(self, target=None):
        if self.frozen and self.frozen.isVisible():
            return
        app = W.QApplication.instance()
        popup = app.activePopupWidget()
        window = target or app.activeModalWidget() or app.activeWindow()
        if isinstance(window, W.QMenu):
            window = window.parentWidget().window() if window.parentWidget() else None
        if not window or window is self.history or isinstance(window, (W.QInputDialog, PinDialog)):
            return
        image = window.grab()
        if popup and popup is not window:
            painter = QtGui.QPainter(image)
            painter.drawPixmap(window.mapFromGlobal(popup.mapToGlobal(QtCore.QPoint())), popup.grab())
            painter.end()
            popup.close()
        self.frozen = FrozenView(window, image, self.save)
        self.frozen.destroyed.connect(self.clear_overlay)

    def clear_overlay(self):
        self.frozen = None

    def annotated(self, record):
        image = QtGui.QPixmap(str(self.path / (record["key"] + ".png")))
        image.setDevicePixelRatio(1)
        painter = QtGui.QPainter(image)
        painter.setRenderHint(QtGui.QPainter.RenderHint.Antialiasing)
        center = QtCore.QPointF(record["x"] * image.width(), record["y"] * image.height())
        painter.setBrush(QtGui.QColor("#ffd57d"))
        painter.setPen(QtGui.QPen(QtGui.QColor("#201b16"), 2))
        painter.drawEllipse(center, 10, 10)
        painter.drawPoint(center)
        painter.end()
        return image

    def show_history(self):
        if self.history is not None:
            return
        history = W.QDialog(W.QApplication.activeModalWidget() or W.QApplication.activeWindow())
        self.history = history
        history.setWindowTitle("Trial marks")
        history.resize(760, 620)
        layout = W.QVBoxLayout(history)
        records = self.records()
        choices = W.QComboBox()
        for i, rec in enumerate(records, 1):
            choices.addItem(f"{i} · {rec['note'] or 'Pin'}")
        layout.addWidget(choices)
        view = W.QLabel("No marks yet. Choose Mark screen or press Ctrl+Alt+M to mark a moment.")
        view.setAlignment(Qt.AlignmentFlag.AlignCenter)
        layout.addWidget(view, 1)
        note = W.QLabel()
        note.setWordWrap(True)
        note.setTextInteractionFlags(Qt.TextInteractionFlag.TextSelectableByMouse)
        layout.addWidget(note)
        def show(index):
            if index >= 0:
                rec = records[index]
                view.setPixmap(self.annotated(rec).scaled(700, 420, Qt.AspectRatioMode.KeepAspectRatio, Qt.TransformationMode.SmoothTransformation))
                note.setText(rec["note"])
        choices.currentIndexChanged.connect(show)
        show(choices.currentIndex())
        guidance = W.QLabel("Open Trial marks on this build’s workshop card to draw on a frame, record a comment or send it.")
        guidance.setWordWrap(True)
        layout.addWidget(guidance)
        export = W.QPushButton("Export a copy…")
        export.setEnabled(bool(records))
        def write_export():
            where = W.QFileDialog.getExistingDirectory(history, "Save marks")
            if not where:
                return
            dest = Path(where)
            # A distinct directory preserves previous exports.
            folder = dest / ("trial-marks-" + uuid4().hex[:8])
            folder.mkdir(mode=0o700)
            lines = [f"{self.identity['project']} · {self.identity['revision']} · round {self.identity['round']}", ""]
            for i, rec in enumerate(records, 1):
                filename = f"mark-{i}.png"
                if not self.annotated(rec).save(str(folder / filename)):
                    raise OSError("Could not export " + filename)
                lines.append(f"{filename} — {rec['note']}")
            (folder / "notes.txt").write_text("\n".join(lines))
            QtGui.QDesktopServices.openUrl(QtCore.QUrl.fromLocalFile(str(folder)))
        export.clicked.connect(write_export)
        layout.addWidget(export)
        history.exec()
        self.history = None
        history.deleteLater()

    def install_controls(self, window, verify=True):
        bar = window.statusBar()
        for name, label, shortcut, action in (
            ("workshopMarkScreen", "Mark screen", "Ctrl+Alt+M", lambda: self.capture(window)),
            ("workshopMarks", "Marks", "Ctrl+Alt+Shift+M", self.show_history),
        ):
            button = bar.findChild(W.QPushButton, name)
            if button is None:
                button = W.QPushButton(label)
                button.setObjectName(name)
                button.setToolTip(f"{label} ({shortcut})")
                button.clicked.connect(action)
                bar.addPermanentWidget(button)
            button.show()
            if verify and (not button.isEnabled() or not button.isVisibleTo(window)):
                raise RuntimeError("native-marks-required")

    def eventFilter(self, obj, event):
        if event.type() in (QtCore.QEvent.Type.Polish, QtCore.QEvent.Type.Show) and isinstance(obj, W.QMainWindow):
            # Qt sends Show before mapping the native window. An exception escaping a
            # Python event filter does not cancel the show, so fail closed explicitly.
            try:
                showing = event.type() == QtCore.QEvent.Type.Show
                self.install_controls(obj, verify=showing)
                if showing and self.attempt:
                    (Path(self.attempt) / "ready").touch(exist_ok=False)
                    self.attempt = None
            except Exception:
                if os.environ.get("WORKSHOP_MARKS_ATTEMPT"):
                    os.write(2, b"native-marks-required\n")
                    os._exit(1)
                raise
        elif self.attempt and event.type() == QtCore.QEvent.Type.Show and isinstance(obj, W.QDialog):
            os.write(2, b"native-marks-required\n")
            os._exit(1)
        return False


def attach(app):
    """Called once by a participating Qt entry before its event loop starts."""
    if not hasattr(app, "workshop_marks"):
        identity = dict(
            project=os.environ["WORKSHOP_MARKS_PROJECT"],
            revision=os.environ["WORKSHOP_MARKS_REVISION"],
            round=int(os.environ["WORKSHOP_MARKS_ROUND"]),
        )
        app.workshop_marks = Marks(app, Path(os.environ["WORKSHOP_QT_MARKS_DIR"]), identity)

    if os.environ.get("WORKSHOP_MARKS_ATTEMPT"):
        windows = [w for w in app.topLevelWidgets() if isinstance(w, W.QMainWindow)]
        if any(w.isVisible() for w in app.topLevelWidgets()):
            raise RuntimeError("native-marks-required")
        for window in windows:
            app.workshop_marks.install_controls(window, verify=False)
