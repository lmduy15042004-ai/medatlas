#!/usr/bin/env python3
"""
MedAtlas Local Bridge Server (A03-G.4)
--------------------------------------
Secure localhost-only bridge that watches an authorized local export folder
(default: exports/inbox) for Gemini + NotebookLM lesson bundles
([slug].md + [slug].sources.json), verifies file stability and SHA-256 integrity,
and serves them to the MedAtlas Hub Lesson Inbox over authenticated HTTP.

Security & Safety Guarantees:
- Binds strictly to 127.0.0.1 (never 0.0.0.0)
- Requires X-Bridge-Token authentication on all /api/* endpoints
- Strict path traversal & symlink escape prevention
- File extension whitelist & max file size limit
- Never modifies or auto-commits into the Hub; Hub always stages via prepareImport()
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import secrets
import shutil
import signal
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import urlparse

BRIDGE_VERSION = "1.0.0"
DEFAULT_HOST = "127.0.0.1"
DEFAULT_PORT = 47821
DEFAULT_WATCH_DIR = "exports/inbox"
DEFAULT_MAX_FILE_BYTES = 5 * 1024 * 1024  # 5 MB
DEFAULT_STABILITY_MS = 600
DEFAULT_PAIR_GRACE_MS = 1500  # Wait briefly for companion .sources.json before marking standalone ready

ALLOWED_ORIGIN_HOSTS = {
    "lmduy15042004-ai.github.io",
    "localhost",
    "127.0.0.1",
}

VALID_SLUG_RE = re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9._-]{0,120}$")


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def is_origin_allowed(origin: Optional[str], extra_origins: List[str]) -> bool:
    if not origin:
        return False
    if origin in extra_origins:
        return True
    try:
        parsed = urlparse(origin)
        if parsed.scheme not in ("http", "https"):
            return False
        return (parsed.hostname or "").lower() in ALLOWED_ORIGIN_HOSTS
    except Exception:
        return False


def parse_frontmatter(md_text: str) -> Dict[str, Any]:
    """Lightweight, safe YAML-like frontmatter parser (no eval, no external deps)."""
    clean = md_text.lstrip("\ufeff")
    m = re.match(r"^---\r?\n([\s\S]*?)\r?\n---\r?\n?", clean)
    if not m:
        return {}
    meta: Dict[str, Any] = {}
    for line in m.group(1).splitlines():
        line = line.strip()
        if not line or line.startswith("#") or ":" not in line:
            continue
        k, v = line.split(":", 1)
        k = k.strip()
        v = v.strip().strip('"').strip("'")
        if k:
            meta[k] = v
    return meta


def safe_resolve_inside(root: Path, rel_name: str) -> Optional[Path]:
    """Ensure path resolves strictly inside root, blocking traversal and symlink escapes."""
    if not rel_name or "/" in rel_name or "\\" in rel_name or ".." in rel_name:
        return None
    if rel_name.startswith("."):
        return None
    candidate = root / rel_name
    try:
        if candidate.is_symlink():
            return None
        resolved_root = root.resolve()
        resolved_cand = candidate.resolve()
        resolved_cand.relative_to(resolved_root)
        return resolved_cand
    except Exception:
        return None


class InboxWatcher:
    """Thread-safe folder scanner with file stability check and .md/.sources.json pairing."""

    def __init__(
        self,
        watch_dir: Path,
        max_file_bytes: int = DEFAULT_MAX_FILE_BYTES,
        stability_ms: int = DEFAULT_STABILITY_MS,
        pair_grace_ms: int = DEFAULT_PAIR_GRACE_MS,
    ) -> None:
        self.watch_dir = watch_dir.resolve()
        self.watch_dir.mkdir(parents=True, exist_ok=True)
        self.processed_dir = self.watch_dir / "_processed"
        self.rejected_dir = self.watch_dir / "_rejected"
        self.max_file_bytes = max_file_bytes
        self.stability_ms = stability_ms
        self.pair_grace_ms = pair_grace_ms

        self._lock = threading.RLock()
        self._started_at = time.time()
        self._file_obs: Dict[str, Dict[str, Any]] = {}
        self._bundles: Dict[str, Dict[str, Any]] = {}
        self._ack_hashes: Dict[str, str] = {}
        self._rejected_hashes: Dict[str, str] = {}
        self._audit_log: List[Dict[str, Any]] = []

    def _log(self, event: str, detail: Dict[str, Any]) -> None:
        entry = {
            "ts": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "event": event,
            **detail,
        }
        self._audit_log.insert(0, entry)
        if len(self._audit_log) > 200:
            self._audit_log = self._audit_log[:200]

    def _classify_filename(self, name: str) -> Tuple[Optional[str], Optional[str]]:
        """Return (slug, kind) where kind in {'md', 'sources', 'marker'}."""
        lower = name.lower()
        if lower.endswith(".sources.json"):
            slug = name[: -len(".sources.json")]
            return (slug, "sources") if VALID_SLUG_RE.match(slug) else (None, None)
        if lower.endswith(".md"):
            slug = name[: -len(".md")]
            return (slug, "md") if VALID_SLUG_RE.match(slug) else (None, None)
        if lower.endswith(".ready") or lower.endswith(".done"):
            ext_len = len(".ready") if lower.endswith(".ready") else len(".done")
            slug = name[:-ext_len]
            return (slug, "marker") if VALID_SLUG_RE.match(slug) else (None, None)
        return (None, None)

    def scan(self) -> List[Dict[str, Any]]:
        now_ms = int(time.time() * 1000)
        with self._lock:
            seen_files = set()
            grouped: Dict[str, Dict[str, Path]] = {}

            try:
                entries = list(self.watch_dir.iterdir())
            except OSError as exc:
                self._log("SCAN_ERROR", {"error": str(exc)})
                return list(self._bundles.values())

            for entry in entries:
                name = entry.name
                if name.startswith(".") or name.startswith("_"):
                    continue
                if entry.is_dir():
                    continue
                safe_p = safe_resolve_inside(self.watch_dir, name)
                if safe_p is None:
                    continue

                slug, kind = self._classify_filename(name)
                if not slug or not kind:
                    continue

                seen_files.add(name)
                try:
                    st = safe_p.stat()
                except OSError:
                    continue

                obs = self._file_obs.get(name)
                if not obs:
                    file_mtime_ms = min(now_ms, int(st.st_mtime_ns // 1_000_000))
                    obs = {
                        "size": st.st_size,
                        "mtime_ns": st.st_mtime_ns,
                        "first_seen_ms": file_mtime_ms,
                        "last_change_ms": file_mtime_ms,
                    }
                    self._file_obs[name] = obs
                else:
                    if obs["size"] != st.st_size or obs["mtime_ns"] != st.st_mtime_ns:
                        obs["size"] = st.st_size
                        obs["mtime_ns"] = st.st_mtime_ns
                        obs["last_change_ms"] = now_ms

                grouped.setdefault(slug, {})[kind] = safe_p

            for old_name in list(self._file_obs.keys()):
                if old_name not in seen_files:
                    del self._file_obs[old_name]

            active_slugs = set(grouped.keys())
            for old_slug in list(self._bundles.keys()):
                if old_slug not in active_slugs:
                    del self._bundles[old_slug]

            for slug, files in grouped.items():
                md_path = files.get("md")
                src_path = files.get("sources")
                marker_path = files.get("marker")
                has_marker = marker_path is not None

                bundle: Dict[str, Any] = {
                    "id": slug,
                    "slug": slug,
                    "has_markdown": md_path is not None,
                    "has_sources": src_path is not None,
                    "has_marker": has_marker,
                    "md_filename": md_path.name if md_path else None,
                    "sources_filename": src_path.name if src_path else None,
                    "md_size": 0,
                    "sources_size": 0,
                    "sha256_md": None,
                    "sha256_sources": None,
                    "bundle_hash": None,
                    "metadata": {},
                    "status": "WRITING",
                    "warnings": [],
                    "errors": [],
                    "detected_at": self._bundles.get(slug, {}).get(
                        "detected_at", time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
                    ),
                    "updated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                }

                oversized = False
                if md_path:
                    md_obs = self._file_obs.get(md_path.name, {})
                    bundle["md_size"] = md_obs.get("size", 0)
                    if bundle["md_size"] > self.max_file_bytes:
                        oversized = True
                        bundle["errors"].append(
                            f"File {md_path.name} vượt giới hạn {self.max_file_bytes // (1024*1024)}MB."
                        )
                if src_path:
                    src_obs = self._file_obs.get(src_path.name, {})
                    bundle["sources_size"] = src_obs.get("size", 0)
                    if bundle["sources_size"] > self.max_file_bytes:
                        oversized = True
                        bundle["errors"].append(
                            f"File {src_path.name} vượt giới hạn {self.max_file_bytes // (1024*1024)}MB."
                        )

                if oversized:
                    bundle["status"] = "ERROR"
                    self._bundles[slug] = bundle
                    continue

                def is_file_stable(p: Optional[Path]) -> bool:
                    if p is None:
                        return True
                    if has_marker:
                        return True
                    o = self._file_obs.get(p.name)
                    if not o:
                        return False
                    return (now_ms - o["last_change_ms"]) >= self.stability_ms

                md_stable = is_file_stable(md_path)
                src_stable = is_file_stable(src_path)

                if not (md_stable and src_stable):
                    bundle["status"] = "WRITING"
                    self._bundles[slug] = bundle
                    continue

                if not md_path and src_path:
                    bundle["status"] = "WAITING_MD"
                    bundle["warnings"].append("Đã nhận .sources.json, đang chờ file .md tương ứng.")
                    try:
                        src_bytes = src_path.read_bytes()
                        bundle["sha256_sources"] = sha256_bytes(src_bytes)
                    except OSError:
                        pass
                    self._bundles[slug] = bundle
                    continue

                if md_path and not src_path and not has_marker:
                    md_obs = self._file_obs.get(md_path.name, {})
                    age_ms = now_ms - md_obs.get("first_seen_ms", now_ms)
                    if age_ms < self.pair_grace_ms:
                        bundle["status"] = "PAIRING"
                        self._bundles[slug] = bundle
                        continue
                    bundle["warnings"].append("Chưa thấy file .sources.json đi kèm (có thể nhập độc lập).")

                try:
                    md_bytes = md_path.read_bytes() if md_path else b""
                    md_text = md_bytes.decode("utf-8")
                    bundle["sha256_md"] = sha256_bytes(md_bytes)
                    bundle["metadata"] = parse_frontmatter(md_text)
                    if not md_text.strip():
                        bundle["errors"].append("File Markdown rỗng.")
                except UnicodeDecodeError:
                    bundle["errors"].append("File Markdown không phải UTF-8 hợp lệ.")
                except OSError as exc:
                    bundle["errors"].append(f"Không thể đọc file Markdown: {exc}")

                if src_path:
                    try:
                        src_bytes = src_path.read_bytes()
                        src_text = src_bytes.decode("utf-8")
                        bundle["sha256_sources"] = sha256_bytes(src_bytes)
                        try:
                            json.loads(src_text)
                        except json.JSONDecodeError as jerr:
                            bundle["errors"].append(f"File .sources.json lỗi cú pháp JSON: {jerr.msg}")
                    except UnicodeDecodeError:
                        bundle["errors"].append("File .sources.json không phải UTF-8 hợp lệ.")
                    except OSError as exc:
                        bundle["errors"].append(f"Không thể đọc .sources.json: {exc}")

                combined = f"{bundle['sha256_md'] or ''}:{bundle['sha256_sources'] or ''}".encode("utf-8")
                bundle["bundle_hash"] = sha256_bytes(combined)

                if bundle["errors"]:
                    bundle["status"] = "ERROR"
                elif self._ack_hashes.get(slug) == bundle["bundle_hash"]:
                    bundle["status"] = "ACKNOWLEDGED"
                elif self._rejected_hashes.get(slug) == bundle["bundle_hash"]:
                    bundle["status"] = "REJECTED"
                else:
                    bundle["status"] = "READY"

                self._bundles[slug] = bundle

            return self.list_bundles_locked()

    def list_bundles_locked(self) -> List[Dict[str, Any]]:
        items = list(self._bundles.values())
        items.sort(key=lambda x: x.get("updated_at", ""), reverse=True)
        return items

    def get_bundle_payload(self, bundle_id: str) -> Optional[Dict[str, Any]]:
        self.scan()
        with self._lock:
            b = self._bundles.get(bundle_id)
            if not b:
                return None
            out = dict(b)
            md_text = ""
            src_text = None
            if b.get("md_filename"):
                p = safe_resolve_inside(self.watch_dir, b["md_filename"])
                if p and p.exists():
                    raw = p.read_bytes()
                    out["sha256_md"] = sha256_bytes(raw)
                    md_text = raw.decode("utf-8", errors="replace")
            if b.get("sources_filename"):
                p = safe_resolve_inside(self.watch_dir, b["sources_filename"])
                if p and p.exists():
                    raw = p.read_bytes()
                    out["sha256_sources"] = sha256_bytes(raw)
                    src_text = raw.decode("utf-8", errors="replace")
            out["markdown"] = md_text
            out["sources_json_text"] = src_text
            return out

    def _archive_bundle_files(self, b: Dict[str, Any], target_dir: Path) -> List[str]:
        moved: List[str] = []
        target_dir.mkdir(parents=True, exist_ok=True)
        ts_suffix = time.strftime("%Y%m%d-%H%M%S", time.gmtime())
        slug = b["slug"]
        candidates = [
            b.get("md_filename"),
            b.get("sources_filename"),
            f"{slug}.ready",
            f"{slug}.done",
        ]
        for fname in candidates:
            if not fname:
                continue
            p = safe_resolve_inside(self.watch_dir, fname)
            if p and p.exists():
                dest = target_dir / f"{ts_suffix}__{fname}"
                try:
                    shutil.move(str(p), str(dest))
                    moved.append(fname)
                except OSError:
                    pass
        return moved

    def acknowledge_bundle(self, bundle_id: str, archive: bool = True) -> Optional[Dict[str, Any]]:
        with self._lock:
            b = self._bundles.get(bundle_id)
            if not b:
                return None
            if b.get("bundle_hash"):
                self._ack_hashes[bundle_id] = b["bundle_hash"]
            moved = self._archive_bundle_files(b, self.processed_dir) if archive else []
            b["status"] = "ACKNOWLEDGED"
            self._log("BUNDLE_ACK", {"bundle_id": bundle_id, "archived": moved})
            if archive and moved:
                self._bundles.pop(bundle_id, None)
            return {"ok": True, "bundle_id": bundle_id, "archived": moved}

    def reject_bundle(self, bundle_id: str, reason: str = "", archive: bool = True) -> Optional[Dict[str, Any]]:
        with self._lock:
            b = self._bundles.get(bundle_id)
            if not b:
                return None
            if b.get("bundle_hash"):
                self._rejected_hashes[bundle_id] = b["bundle_hash"]
            moved = self._archive_bundle_files(b, self.rejected_dir) if archive else []
            b["status"] = "REJECTED"
            self._log("BUNDLE_REJECT", {"bundle_id": bundle_id, "reason": reason, "archived": moved})
            if archive and moved:
                self._bundles.pop(bundle_id, None)
            return {"ok": True, "bundle_id": bundle_id, "archived": moved, "reason": reason}

    def get_status(self) -> Dict[str, Any]:
        bundles = self.scan()
        ready_count = sum(1 for b in bundles if b.get("status") == "READY")
        return {
            "ok": True,
            "version": BRIDGE_VERSION,
            "uptime_sec": int(time.time() - self._started_at),
            "watch_dir": str(self.watch_dir),
            "total_bundles": len(bundles),
            "ready_count": ready_count,
            "max_file_bytes": self.max_file_bytes,
            "stability_ms": self.stability_ms,
            "recent_audit": self._audit_log[:20],
        }


def make_handler(watcher: InboxWatcher, auth_token: str, extra_origins: List[str]):
    class BridgeHandler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, fmt: str, *args: Any) -> None:
            sys.stdout.write(f"[MedAtlas Bridge] {self.address_string()} - {fmt % args}\n")
            sys.stdout.flush()

        def _send_cors_headers(self) -> None:
            origin = self.headers.get("Origin")
            if is_origin_allowed(origin, extra_origins):
                self.send_header("Access-Control-Allow-Origin", origin)
                self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Bridge-Token")
            self.send_header("Access-Control-Max-Age", "600")

        def _send_json(self, status_code: int, payload: Dict[str, Any]) -> None:
            body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            self.send_response(status_code)
            self._send_cors_headers()
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def _is_authorized(self) -> bool:
            provided = self.headers.get("X-Bridge-Token", "")
            return bool(provided) and secrets.compare_digest(provided, auth_token)

        def _read_json_body(self) -> Dict[str, Any]:
            try:
                length = int(self.headers.get("Content-Length", "0"))
                if length <= 0 or length > 1024 * 1024:
                    return {}
                raw = self.rfile.read(length)
                return json.loads(raw.decode("utf-8"))
            except Exception:
                return {}

        def do_OPTIONS(self) -> None:
            self.send_response(204)
            self._send_cors_headers()
            self.send_header("Content-Length", "0")
            self.end_headers()

        def do_GET(self) -> None:
            parsed = urlparse(self.path)
            path = parsed.path.rstrip("/") or "/"

            if path == "/health":
                authed = self._is_authorized()
                resp: Dict[str, Any] = {
                    "ok": True,
                    "service": "medatlas-local-bridge",
                    "version": BRIDGE_VERSION,
                    "requires_auth": True,
                    "authenticated": authed,
                }
                if authed:
                    bundles = watcher.scan()
                    resp["ready_count"] = sum(1 for b in bundles if b.get("status") == "READY")
                    resp["watch_dir_name"] = watcher.watch_dir.name
                self._send_json(200, resp)
                return

            if not self._is_authorized():
                self._send_json(401, {"ok": False, "error": "UNAUTHORIZED", "message": "Thiếu hoặc sai X-Bridge-Token."})
                return

            if path == "/api/status":
                self._send_json(200, watcher.get_status())
                return

            if path == "/api/inbox":
                bundles = watcher.scan()
                self._send_json(200, {"ok": True, "items": bundles, "watch_dir": str(watcher.watch_dir)})
                return

            if path.startswith("/api/inbox/"):
                bundle_id = path[len("/api/inbox/") :]
                if not VALID_SLUG_RE.match(bundle_id):
                    self._send_json(400, {"ok": False, "error": "INVALID_BUNDLE_ID"})
                    return
                payload = watcher.get_bundle_payload(bundle_id)
                if not payload:
                    self._send_json(404, {"ok": False, "error": "NOT_FOUND"})
                    return
                self._send_json(200, {"ok": True, "bundle": payload})
                return

            self._send_json(404, {"ok": False, "error": "ROUTE_NOT_FOUND"})

        def do_POST(self) -> None:
            parsed = urlparse(self.path)
            path = parsed.path.rstrip("/") or "/"

            if not self._is_authorized():
                self._send_json(401, {"ok": False, "error": "UNAUTHORIZED", "message": "Thiếu hoặc sai X-Bridge-Token."})
                return

            if path == "/api/scan":
                bundles = watcher.scan()
                self._send_json(200, {"ok": True, "items": bundles})
                return

            if path.startswith("/api/inbox/") and path.endswith("/ack"):
                bundle_id = path[len("/api/inbox/") : -len("/ack")]
                if not VALID_SLUG_RE.match(bundle_id):
                    self._send_json(400, {"ok": False, "error": "INVALID_BUNDLE_ID"})
                    return
                body = self._read_json_body()
                res = watcher.acknowledge_bundle(bundle_id, archive=bool(body.get("archive", True)))
                if not res:
                    self._send_json(404, {"ok": False, "error": "NOT_FOUND"})
                    return
                self._send_json(200, res)
                return

            if path.startswith("/api/inbox/") and path.endswith("/reject"):
                bundle_id = path[len("/api/inbox/") : -len("/reject")]
                if not VALID_SLUG_RE.match(bundle_id):
                    self._send_json(400, {"ok": False, "error": "INVALID_BUNDLE_ID"})
                    return
                body = self._read_json_body()
                res = watcher.reject_bundle(
                    bundle_id,
                    reason=str(body.get("reason", "")),
                    archive=bool(body.get("archive", True)),
                )
                if not res:
                    self._send_json(404, {"ok": False, "error": "NOT_FOUND"})
                    return
                self._send_json(200, res)
                return

            self._send_json(404, {"ok": False, "error": "ROUTE_NOT_FOUND"})

    return BridgeHandler


def main() -> int:
    parser = argparse.ArgumentParser(description="MedAtlas Local Bridge Server (A03-G.4)")
    parser.add_argument("--port", type=int, default=DEFAULT_PORT, help="Localhost port (default: 47821)")
    parser.add_argument("--watch-dir", type=str, default=DEFAULT_WATCH_DIR, help="Directory to watch")
    parser.add_argument("--token", type=str, default="", help="Auth token (auto-generated if omitted)")
    parser.add_argument("--stability-ms", type=int, default=DEFAULT_STABILITY_MS, help="File stability window in ms")
    parser.add_argument("--pair-grace-ms", type=int, default=DEFAULT_PAIR_GRACE_MS, help="Grace window for .sources.json pairing in ms")
    parser.add_argument("--max-file-mb", type=int, default=5, help="Max file size in MB")
    parser.add_argument("--allow-origin", action="append", default=[], help="Extra allowed CORS origin")
    args = parser.parse_args()

    watch_dir = Path(args.watch_dir).resolve()
    watch_dir.mkdir(parents=True, exist_ok=True)

    token = args.token.strip()
    token_file = watch_dir / ".bridge-token"
    if not token:
        if token_file.exists():
            token = token_file.read_text(encoding="utf-8").strip()
        if not token:
            token = "mab_" + secrets.token_urlsafe(24)
            token_file.write_text(token, encoding="utf-8")

    watcher = InboxWatcher(
        watch_dir=watch_dir,
        max_file_bytes=args.max_file_mb * 1024 * 1024,
        stability_ms=args.stability_ms,
        pair_grace_ms=args.pair_grace_ms,
    )

    handler_cls = make_handler(watcher, token, args.allow_origin)
    server = ThreadingHTTPServer((DEFAULT_HOST, args.port), handler_cls)

    stop_evt = threading.Event()

    def _bg_scan() -> None:
        while not stop_evt.is_set():
            try:
                watcher.scan()
            except Exception:
                pass
            stop_evt.wait(0.4)

    t = threading.Thread(target=_bg_scan, daemon=True)
    t.start()

    def _shutdown(signum: int, _frame: Any) -> None:
        stop_evt.set()
        threading.Thread(target=server.shutdown, daemon=True).start()

    signal.signal(signal.SIGINT, _shutdown)
    signal.signal(signal.SIGTERM, _shutdown)

    scheme = "http"
    print("============================================================")
    print(f" MedAtlas Local Bridge v{BRIDGE_VERSION}")
    print(f" URL       : {scheme}://{DEFAULT_HOST}:{args.port}")
    print(f" Watch Dir : {watch_dir}")
    print(f" Token     : {token}")
    print("============================================================")
    sys.stdout.flush()

    try:
        server.serve_forever(poll_interval=0.25)
    finally:
        stop_evt.set()
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
