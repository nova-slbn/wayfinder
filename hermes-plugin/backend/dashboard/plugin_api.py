"""Authenticated Hermes gateway proxy for Traverse Wayfinder Core."""
import json
import os
import urllib.error
import urllib.request
from pathlib import Path

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse, Response
from hermes_cli.web_deps import late

router = APIRouter()
_require_token = late("_require_token")

_URL_FILE = os.environ.get("WAYFINDER_CORE_URL_FILE", "/opt/data/plugins/wayfinder-v2/core-url")
_TOKEN_FILE = os.environ.get("WAYFINDER_CORE_TOKEN_FILE", "/opt/data/plugins/wayfinder-v2/core-token")


def _load_core_url() -> str:
    env_url = os.environ.get("WAYFINDER_CORE_URL", "").strip()
    if env_url:
        return env_url.rstrip("/")
    try:
        file_url = Path(_URL_FILE).read_text(encoding="utf-8").strip()
        if file_url:
            return file_url.rstrip("/")
    except OSError:
        pass
    return "http://127.0.0.1:47390"


def _load_core_token() -> str:
    env_tok = os.environ.get("WAYFINDER_CORE_TOKEN", "").strip()
    if env_tok:
        return env_tok
    try:
        return Path(_TOKEN_FILE).read_text(encoding="utf-8").strip()
    except OSError:
        return ""


_DIRECT_OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def _forward(method: str, core_path: str, body: bytes = b"", timeout: float = 15.0):
    token = _load_core_token()
    if not token:
        return 503, {"content-type": "application/json"}, json.dumps(
            {"ok": False, "code": "wayfinder-core-unconfigured"}
        ).encode("utf-8")

    url = f"{_load_core_url()}{core_path}"
    headers = {"Authorization": f"Bearer {token}"}
    if method != "GET":
        headers["Content-Type"] = "application/json"

    req = urllib.request.Request(url, data=body if method != "GET" else None, headers=headers, method=method)
    try:
        with _DIRECT_OPENER.open(req, timeout=timeout) as resp:
            ctype = resp.headers.get("Content-Type", "application/json")
            return resp.status, {"content-type": ctype}, resp.read()
    except urllib.error.HTTPError as err:
        ctype = err.headers.get("Content-Type", "application/json") if err.headers else "application/json"
        try:
            raw = err.read()
        finally:
            err.close()
        return err.code, {"content-type": ctype}, raw
    except Exception:
        return 502, {"content-type": "application/json"}, json.dumps(
            {"ok": False, "code": "wayfinder-core-unreachable"}
        ).encode("utf-8")


async def _proxy(request: Request, core_path: str, method: str = "GET", timeout: float = 15.0):
    try:
        _require_token(request)
    except HTTPException:
        return JSONResponse({"ok": False, "code": "unauthorized"}, status_code=401)

    body = await request.body() if method != "GET" else b""
    status, headers, raw = _forward(method, core_path, body=body, timeout=timeout)
    return Response(content=raw, status_code=status, media_type=headers["content-type"].split(";")[0])


@router.get("/health", include_in_schema=False)
async def health(request: Request):
    return await _proxy(request, "/health")


@router.get("/sketches", include_in_schema=False)
async def list_sketches(request: Request):
    return await _proxy(request, "/api/sketches")


@router.get("/sketches/{sketch_id}", include_in_schema=False)
async def get_sketch(sketch_id: str, request: Request):
    return await _proxy(request, f"/api/sketches/{sketch_id}")


@router.get("/sketches/{sketch_id}/image", include_in_schema=False)
async def get_sketch_image(sketch_id: str, request: Request):
    return await _proxy(request, f"/api/sketches/{sketch_id}/image")


@router.post("/sketches", include_in_schema=False)
async def create_sketch(request: Request):
    return await _proxy(request, "/api/sketches", method="POST", timeout=25.0)


@router.patch("/sketches/{sketch_id}", include_in_schema=False)
async def patch_sketch(sketch_id: str, request: Request):
    return await _proxy(request, f"/api/sketches/{sketch_id}", method="PATCH", timeout=25.0)


@router.get("/boards", include_in_schema=False)
async def list_boards(request: Request):
    qs = f"?{request.url.query}" if request.url.query else ""
    return await _proxy(request, f"/api/boards{qs}")


@router.post("/boards", include_in_schema=False)
async def post_board(request: Request):
    return await _proxy(request, "/api/boards", method="POST", timeout=45.0)


@router.get("/boards/{board_id}", include_in_schema=False)
async def get_board(board_id: str, request: Request):
    return await _proxy(request, f"/api/boards/{board_id}")


@router.patch("/boards/{board_id}", include_in_schema=False)
async def patch_board(board_id: str, request: Request):
    return await _proxy(request, f"/api/boards/{board_id}", method="PATCH")


@router.post("/capture", include_in_schema=False)
async def capture_route(request: Request):
    return await _proxy(request, "/api/capture", method="POST", timeout=45.0)


@router.post("/design-system", include_in_schema=False)
async def design_system(request: Request):
    return await _proxy(request, "/api/design-system", method="POST", timeout=25.0)


@router.post("/check", include_in_schema=False)
async def check_sketch(request: Request):
    return await _proxy(request, "/api/check", method="POST", timeout=25.0)


@router.get("/trials", include_in_schema=False)
async def list_trials(request: Request):
    return await _proxy(request, "/api/trials")


@router.get("/trials/{trial_id}", include_in_schema=False)
async def get_trial(trial_id: str, request: Request):
    return await _proxy(request, f"/api/trials/{trial_id}")


@router.get("/marks", include_in_schema=False)
async def list_marks(request: Request):
    qs = f"?{request.url.query}" if request.url.query else ""
    return await _proxy(request, f"/api/marks{qs}")


@router.post("/marks", include_in_schema=False)
async def create_mark(request: Request):
    return await _proxy(request, "/api/marks", method="POST")


@router.patch("/marks/{mark_id}", include_in_schema=False)
async def patch_mark(mark_id: str, request: Request):
    return await _proxy(request, f"/api/marks/{mark_id}", method="PATCH")


@router.get("/marks/{mark_id}", include_in_schema=False)
async def get_mark(mark_id: str, request: Request):
    return await _proxy(request, f"/api/marks/{mark_id}")


@router.get("/marks/{mark_id}/image", include_in_schema=False)
async def get_mark_image(mark_id: str, request: Request):
    return await _proxy(request, f"/api/marks/{mark_id}/image")


@router.get("/telemetry/summary", include_in_schema=False)
async def telemetry_summary(request: Request):
    return await _proxy(request, "/api/telemetry/summary")


@router.get("/state", include_in_schema=False)
async def state_delta(request: Request):
    qs = f"?{request.url.query}" if request.url.query else ""
    return await _proxy(request, f"/api/state{qs}")
