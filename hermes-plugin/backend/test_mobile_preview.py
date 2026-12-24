import base64
import importlib.util
import json
import os
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

TINY_PNG_B64 = base64.b64encode(
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06\x00\x00\x00\x1f\x15\xc4\x89"
    b"\x00\x00\x00\nIDATx\x9cc\x00\x01\x00\x00\x05\x00\x01\r\n-\xb4\x00\x00\x00\x00IEND\xaeB`\x82"
).decode("ascii")


class FakeCoreHandler(BaseHTTPRequestHandler):
    created_marks: list[dict] = []

    def log_message(self, format: str, *args) -> None:
        return

    def do_GET(self) -> None:
        if self.headers.get("Authorization") != "Bearer test-secret":
            self.send_response(401)
            self.end_headers()
            return
        if self.path == "/api/boards":
            self._json(200, {"boards": [{"id": "bd-123456", "title": "Mobile Layout Takes", "nodes": [{"sketchId": "sk-abcdef"}]}]})
        elif self.path == "/api/sketches":
            self._json(200, {"sketches": [{"id": "sk-abcdef", "title": "Take A"}]})
        elif self.path.startswith("/api/marks"):
            self._json(200, {"marks": self.created_marks})
        elif self.path == "/api/boards/bd-123456":
            self._json(
                200,
                {
                    "board": {
                        "id": "bd-123456",
                        "title": "Mobile Layout Takes",
                        "nodes": [{"sketchId": "sk-abcdef", "title": "Compact Header"}],
                    },
                    "sketches": {"sk-abcdef": {"id": "sk-abcdef", "title": "Compact Header", "pngBase64": TINY_PNG_B64}},
                    "marks": [],
                },
            )
        elif self.path == "/api/sketches/sk-abcdef":
            self._json(200, {"id": "sk-abcdef", "title": "Compact Header", "pngBase64": TINY_PNG_B64})
        else:
            self._json(404, {"ok": False, "code": "not-found"})

    def do_POST(self) -> None:
        if self.path == "/api/marks":
            length = int(self.headers.get("Content-Length", "0"))
            body = json.loads(self.rfile.read(length).decode("utf-8"))
            mark = {"id": "m-998877", "intent": body["intent"], "note": body["note"], "status": "open"}
            self.created_marks.append(mark)
            self._json(201, {"ok": True, "mark": mark})
            return
        self._json(404, {"ok": False})

    def _json(self, code: int, data: dict) -> None:
        raw = json.dumps(data).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)


class FakeCtx:
    def __init__(self, client: dict | None = None, viewers: list[dict] | None = None, choice: str = "refine") -> None:
        self._client = client
        self._viewers = viewers or []
        self._choice = choice
        self.hooks: dict[str, object] = {}
        self.commands: dict[str, dict] = {}

    def turn_client(self) -> dict | None:
        return self._client

    def session_viewers(self) -> list[dict]:
        return self._viewers

    def ask_choice(self, question: str, choices: list) -> str | None:
        return self._choice

    def register_hook(self, name: str, fn) -> None:
        self.hooks[name] = fn

    def register_command(self, name: str, handler, **kwargs) -> None:
        self.commands[name] = {"handler": handler, **kwargs}


class WayfinderMobileBridgeTests(unittest.TestCase):
    def setUp(self) -> None:
        FakeCoreHandler.created_marks = []
        self.server = HTTPServer(("127.0.0.1", 0), FakeCoreHandler)
        self.port = self.server.server_port
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

        self.tmp = tempfile.TemporaryDirectory()
        self.prev_env = {k: os.environ.get(k) for k in ("WAYFINDER_CORE_URL", "WAYFINDER_CORE_TOKEN", "WAYFINDER_PREVIEW_DIR")}
        os.environ["WAYFINDER_CORE_URL"] = f"http://127.0.0.1:{self.port}"
        os.environ["WAYFINDER_CORE_TOKEN"] = "test-secret"
        os.environ["WAYFINDER_PREVIEW_DIR"] = self.tmp.name

        mod_path = Path(__file__).resolve().parent / "__init__.py"
        spec = importlib.util.spec_from_file_location("wf_backend_test", mod_path)
        assert spec and spec.loader
        self.mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.mod)

    def tearDown(self) -> None:
        self.server.shutdown()
        self.server.server_close()
        for k, v in self.prev_env.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        self.tmp.cleanup()

    def test_desktop_turn_untouched_while_mobile_turn_gets_inline_media_png(self) -> None:
        reply = 'Here are the options:\n\n::wayfinder{board="bd-123456"}'

        # 1. Desktop turn -> None (interactive SandboxedFrame handles ::wayfinder on Desktop)
        desk_ctx = FakeCtx(client={"name": "hermes-desktop", "kind": "desktop"})
        self.mod.register(desk_ctx)
        hook_desk = desk_ctx.hooks["transform_llm_output"]
        self.assertIsNone(hook_desk(response_text=reply, platform="local"))

        # 2. Official Android turn (`kind: "mobile"`) -> stages PNG and appends MEDIA:<path>.png
        mob_ctx = FakeCtx(client={"name": "hermes-android", "kind": "mobile"})
        self.mod.register(mob_ctx)
        hook_mob = mob_ctx.hooks["transform_llm_output"]
        rewritten = hook_mob(response_text=reply, platform="local")
        self.assertIsNotNone(rewritten)
        self.assertIn("Compact Header", rewritten)
        self.assertIn("MEDIA:", rewritten)
        png_files = list(Path(self.tmp.name).glob("*.png"))
        self.assertEqual(len(png_files), 1)
        self.assertTrue(png_files[0].read_bytes().startswith(b"\x89PNG"))

        # 3. `/wayfinder` slash command lists, previews on demand, and files tap-choice pins
        slash = mob_ctx.commands["wayfinder"]["handler"]
        self.assertIn("bd-123456", slash("list"))
        self.assertIn("MEDIA:", slash("bd-123456"))
        pin_out = slash("pin bd-123456 Tighten top margin")
        self.assertIn("m-998877", pin_out)
        self.assertEqual(len(FakeCoreHandler.created_marks), 1)


if __name__ == "__main__":
    unittest.main()
