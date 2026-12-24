"""Wayfinder v2 Hermes gateway plugin (`wayfinder-v2`).

Bridges Desktop and the official Hermes Android app cleanly:
1. Desktop (`~/.hermes/desktop-plugins/wayfinder-v2/plugin.js`) renders `::wayfinder{...}`
   directives as interactive `SandboxedFrame` boards/sketches via `dashboard/plugin_api.py`.
2. Official Hermes Android app (which does not run Electron `desktop-plugins`):
   - `transform_llm_output` (0 prompt/cache tokens) detects `::wayfinder{board="bd-..."}` or
     `::wayfinder{id="sk-..."}` on mobile/non-Desktop turns (`kind == "mobile"` or mobile viewer
     attached), stages the rendered PNG(s) from Wayfinder Core into
     `/opt/data/workspace/wayfinder-previews/`, and appends native `MEDIA:<path>.png` attachments.
     Desktop-only turns return `None` so Desktop never sees duplicate static images.
   - `/wayfinder` gateway slash command (`busy_policy="dispatch"`, 0 LLM tokens) lets Android and
     Desktop list boards/sketches, render any `bd-...` / `sk-...` / `m-...` as inline `MEDIA:` PNGs
     on demand, and file `[observe | refine | understand | experiment]` pins via native `ask_choice`
     tap-buttons.
"""
from __future__ import annotations

import base64
import json
import os
import re
import shlex
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

DIRECTIVE_RE = re.compile(
    r'::wayfinder\{[^}\n]*?\b(?P<kind>board|id)\s*=\s*["\'](?P<target>(?:bd|sk)-[a-f0-9]{6,64})["\'][^}\n]*?\}'
)
ID_TOKEN_RE = re.compile(r"^(?:bd|sk|m)-[a-f0-9]{6,64}$")

PIN_INTENT_CHOICES = [
    {"value": "refine", "label": "refine", "description": "Request a concrete visual or layout adjustment"},
    {"value": "observe", "label": "observe", "description": "Note a visual observation or bug"},
    {"value": "understand", "label": "understand", "description": "Ask how or why a frame behaves this way"},
    {"value": "experiment", "label": "experiment", "description": "Propose an alternate take to explore"},
]


def _core_url() -> str:
    env_url = os.environ.get("WAYFINDER_CORE_URL", "").strip()
    if env_url:
        return env_url.rstrip("/")
    url_file = os.environ.get("WAYFINDER_CORE_URL_FILE", "/opt/data/plugins/wayfinder-v2/core-url")
    try:
        raw = Path(url_file).read_text(encoding="utf-8").strip()
        if raw:
            return raw.rstrip("/")
    except OSError:
        pass
    return "http://127.0.0.1:47390"


def _core_token() -> str:
    env_tok = os.environ.get("WAYFINDER_CORE_TOKEN", "").strip()
    if env_tok:
        return env_tok
    tok_file = os.environ.get("WAYFINDER_CORE_TOKEN_FILE", "/opt/data/plugins/wayfinder-v2/core-token")
    try:
        return Path(tok_file).read_text(encoding="utf-8").strip()
    except OSError:
        return ""


def _preview_dir() -> Path:
    override = os.environ.get("WAYFINDER_PREVIEW_DIR", "").strip()
    if override:
        p = Path(override)
    else:
        home = Path(os.environ.get("HERMES_HOME", "/opt/data"))
        p = home / "workspace" / "wayfinder-previews"
    p.mkdir(parents=True, exist_ok=True)
    return p


_DIRECT_OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def _core_request(method: str, path: str, payload: dict[str, Any] | None = None, timeout: float = 12.0) -> tuple[int, Any]:
    tok = _core_token()
    if not tok:
        return 503, {"ok": False, "code": "wayfinder-core-unconfigured"}
    url = f"{_core_url()}{path}"
    headers = {"Authorization": f"Bearer {tok}"}
    data = None
    if payload is not None:
        headers["Content-Type"] = "application/json"
        data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with _DIRECT_OPENER.open(req, timeout=timeout) as resp:
            ctype = resp.headers.get("Content-Type", "")
            raw = resp.read()
            if "image/png" in ctype:
                return resp.status, raw
            return resp.status, json.loads(raw.decode("utf-8")) if raw else {}
    except urllib.error.HTTPError as err:
        try:
            raw = err.read()
        finally:
            err.close()
        try:
            return err.code, json.loads(raw.decode("utf-8"))
        except Exception:
            return err.code, {"ok": False, "code": f"http-{err.code}"}
    except Exception:
        return 502, {"ok": False, "code": "wayfinder-core-unreachable"}


def _save_png_b64(file_stem: str, b64_data: str) -> Path | None:
    clean_stem = re.sub(r"[^A-Za-z0-9_.-]", "_", file_stem)
    try:
        raw = base64.b64decode(b64_data)
    except Exception:
        return None
    if not raw.startswith(b"\x89PNG"):
        return None
    out = _preview_dir() / f"{clean_stem}.png"
    tmp = out.with_suffix(".png.tmp")
    tmp.write_bytes(raw)
    os.replace(tmp, out)
    return out


def _save_png_bytes(file_stem: str, raw: bytes) -> Path | None:
    if not isinstance(raw, (bytes, bytearray)) or not bytes(raw).startswith(b"\x89PNG"):
        return None
    clean_stem = re.sub(r"[^A-Za-z0-9_.-]", "_", file_stem)
    out = _preview_dir() / f"{clean_stem}.png"
    tmp = out.with_suffix(".png.tmp")
    tmp.write_bytes(bytes(raw))
    os.replace(tmp, out)
    return out


def _stage_target_previews(target_id: str) -> tuple[list[str], list[Path]]:
    """Fetch board, sketch, or mark from Wayfinder Core and stage PNG file(s). Returns `(caption_lines, png_paths)`."""
    captions: list[str] = []
    pngs: list[Path] = []

    if target_id.startswith("bd-"):
        st, data = _core_request("GET", f"/api/boards/{target_id}")
        if st != 200 or not isinstance(data, dict) or "board" not in data:
            return [f"Board `{target_id}` could not be loaded (`{data.get('code', st) if isinstance(data, dict) else st}`)."], []
        board = data["board"]
        sketches = data.get("sketches") or {}
        marks = [m for m in (data.get("marks") or []) if m.get("status") != "resolved"]
        nodes = board.get("nodes") or []
        captions.append(f"**{board.get('title') or target_id}** (`{target_id}` · {len(nodes)} frame(s) · open pins: {len(marks)})")
        for idx, node in enumerate(nodes, 1):
            sid = str(node.get("sketchId") or "")
            ntitle = str(node.get("title") or sid)
            sk = sketches.get(sid) or {}
            b64 = sk.get("pngBase64")
            p = _save_png_b64(f"{target_id}_{idx:02d}_{sid}", b64) if isinstance(b64, str) and b64 else None
            if p is not None:
                pngs.append(p)
            captions.append(f"- `{idx}.` **{ntitle}** (`{sid}`)")
        for m in marks[:6]:
            captions.append(f"  - pin `{m.get('id')}` [{m.get('intent')}]: {m.get('note') or '(visual pin)'}")
        return captions, pngs

    if target_id.startswith("sk-"):
        st, data = _core_request("GET", f"/api/sketches/{target_id}")
        if st != 200 or not isinstance(data, dict):
            return [f"Sketch `{target_id}` could not be loaded (`{data.get('code', st) if isinstance(data, dict) else st}`)."], []
        title = str(data.get("title") or target_id)
        b64 = data.get("pngBase64")
        p = _save_png_b64(target_id, b64) if isinstance(b64, str) and b64 else None
        if p is not None:
            pngs.append(p)
        captions.append(f"**{title}** (`{target_id}`)")
        return captions, pngs

    if target_id.startswith("m-"):
        st_m, m_data = _core_request("GET", f"/api/marks/{target_id}")
        if st_m != 200 or not isinstance(m_data, dict):
            return [f"Pin `{target_id}` not found."], []
        mark = m_data.get("mark") or {}
        captions.append(f"**pin `{target_id}`** [{mark.get('intent')}] ({mark.get('status')}): {mark.get('note') or '(no note)'}")
        st_img, raw_img = _core_request("GET", f"/api/marks/{target_id}/image")
        if st_img == 200 and isinstance(raw_img, (bytes, bytearray)):
            p = _save_png_bytes(target_id, bytes(raw_img))
            if p is not None:
                pngs.append(p)
        return captions, pngs

    return [f"Unrecognized Wayfinder ID `{target_id}` (expected `bd-...`, `sk-...`, or `m-...`)."], []


def _is_non_directive_client(client_dict: dict[str, Any] | None) -> bool:
    if not isinstance(client_dict, dict):
        return False
    kind = str(client_dict.get("kind") or "").strip().lower()
    name = str(client_dict.get("name") or "").strip().lower()
    if kind in {"mobile", "tui"}:
        return True
    return any(tok in name for tok in ("mobile", "android", "ios", "phone"))


def _needs_mobile_png_fallback(ctx: Any, platform: str = "") -> bool:
    """True when the turn was submitted from or is being viewed by Hermes Android / mobile / non-Desktop client."""
    plat = (platform or "").strip().lower()
    if plat and plat not in {"local", "desktop", "webapp"}:
        return True
    try:
        if _is_non_directive_client(ctx.turn_client()):
            return True
    except Exception:
        pass
    try:
        for viewer in ctx.session_viewers() or []:
            if _is_non_directive_client(viewer):
                return True
    except Exception:
        pass
    return False


def _fmt_list() -> str:
    st_b, b_data = _core_request("GET", "/api/boards")
    st_s, s_data = _core_request("GET", "/api/sketches")
    st_m, m_data = _core_request("GET", "/api/marks?status=open")
    if st_b != 200 and st_s != 200:
        code = b_data.get("code", st_b) if isinstance(b_data, dict) else st_b
        return f"Wayfinder Core did not answer (`{code}`)."

    boards = (b_data.get("boards") if isinstance(b_data, dict) else None) or []
    sketches = (s_data.get("sketches") if isinstance(s_data, dict) else None) or []
    marks = (m_data.get("marks") if isinstance(m_data, dict) else None) or []

    lines = ["### wayfinder v2 · boards & sketches (0-token read)"]
    if boards:
        lines.append("- **recent boards:**")
        for b in boards[:6]:
            n_cnt = len(b.get("nodes") or [])
            lines.append(f"  - `{b.get('id')}` — **{b.get('title') or 'Untitled'}** ({n_cnt} frame(s))")
    else:
        lines.append("- **recent boards:** none")

    if sketches:
        lines.append("- **recent standalone sketches:**")
        for s in sketches[:5]:
            lines.append(f"  - `{s.get('id')}` — **{s.get('title') or 'Sketch'}**")

    lines.append(f"- **open visual pins:** `{len(marks)}`")
    lines.append(
        "\n**mobile & chat commands:** `/wayfinder <bd-id | sk-id | m-id>` (inline PNG preview) · "
        "`/wayfinder pin <bd-id | sk-id> <note>` (tap-to-file pin)"
    )
    return "\n".join(lines)


def _handle_pin(ctx: Any, target_id: str, note_parts: list[str]) -> str:
    if not (target_id.startswith("bd-") or target_id.startswith("sk-")):
        return "Usage: `/wayfinder pin <bd-... | sk-...> <note>`"
    intent = ctx.ask_choice(
        f"Choose pin intent for `{target_id}`:",
        PIN_INTENT_CHOICES,
    ) or "refine"
    note = " ".join(note_parts).strip() or "(filed from /wayfinder)"
    payload: dict[str, Any] = {
        "intent": intent if intent in {"observe", "understand", "experiment", "refine"} else "refine",
        "authorType": "human",
        "caller": "hermes-slash",
        "note": note,
    }
    if target_id.startswith("bd-"):
        payload["boardId"] = target_id
    else:
        payload["sketchId"] = target_id

    st, res = _core_request("POST", "/api/marks", payload=payload)
    if st not in (200, 201) or not isinstance(res, dict) or not res.get("ok"):
        code = res.get("code", st) if isinstance(res, dict) else st
        return f"Could not save pin on `{target_id}` (`{code}`)."
    mark = res.get("mark") or {}
    return f"Saved pin `{mark.get('id')}` [`{mark.get('intent')}`] on `{target_id}`: {note}"


def register(ctx: Any) -> None:
    def on_transform_llm_output(response_text: str = "", platform: str = "", **_kwargs: Any) -> str | None:
        if not response_text or "::wayfinder{" not in response_text:
            return None
        if not _needs_mobile_png_fallback(ctx, platform=platform):
            return None

        matches = list(DIRECTIVE_RE.finditer(response_text))
        if not matches:
            return None

        seen_targets: set[str] = set()
        appended_lines: list[str] = []
        media_lines: list[str] = []

        for m in matches:
            tid = m.group("target")
            if tid in seen_targets:
                continue
            seen_targets.add(tid)
            captions, pngs = _stage_target_previews(tid)
            appended_lines.extend(captions)
            for p in pngs:
                tag = f"MEDIA:{p}"
                if tag not in response_text and tag not in media_lines:
                    media_lines.append(tag)

        if not media_lines and not appended_lines:
            return None
        tail = "\n".join([*appended_lines, *media_lines])
        return f"{response_text.rstrip()}\n\n{tail}"

    def handle_wayfinder(raw_args: str = "") -> str:
        try:
            tokens = shlex.split(raw_args) if raw_args.strip() else []
        except ValueError as exc:
            return f"Unclosed quote in `/wayfinder` arguments: {exc}"

        if not tokens or tokens[0].lower() in ("list", "ls", "status"):
            return _fmt_list()

        head = tokens[0].lower()
        if head == "pin":
            if len(tokens) < 2:
                return "Usage: `/wayfinder pin <bd-... | sk-...> <note>`"
            return _handle_pin(ctx, tokens[1].strip(), tokens[2:])

        target = tokens[1].strip() if head in ("show", "view", "open") and len(tokens) >= 2 else tokens[0].strip()
        if ID_TOKEN_RE.match(target):
            captions, pngs = _stage_target_previews(target)
            media = [f"MEDIA:{p}" for p in pngs]
            return "\n".join([*captions, *media])

        return (
            "Usage: `/wayfinder [list | <bd-id | sk-id | m-id> | pin <bd-id | sk-id> <note>]`"
        )

    ctx.register_hook("transform_llm_output", on_transform_llm_output)
    ctx.register_command(
        "wayfinder",
        handle_wayfinder,
        description="List Wayfinder boards/sketches, render inline PNG previews on Android, or file pins (0 LLM tokens)",
        args_hint="[list | bd-... | sk-... | pin <id> <note>]",
        argument_mode="text",
        busy_policy="dispatch",
    )
