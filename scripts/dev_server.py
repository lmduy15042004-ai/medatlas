"""Portable local development static server for Med Atlas Hub.
- Auto-detects PROJECT_ROOT relative to this script (portable across drives).
- Validates index.html and assets/ before starting.
- Binds strictly to localhost loopback (127.0.0.1 and ::1 when supported),
  never exposing all network interfaces by default.
- Sends Cache-Control: no-cache, must-revalidate so browsers never suffer
  mixed-version heuristic caching.
"""
import functools
import http.server
import socket
import sys
import threading
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[1]


class NoMixedCacheHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache, must-revalidate')
        self.send_header('Pragma', 'no-cache')
        super().end_headers()

    def log_message(self, format, *args):
        pass


class IPv6LoopbackServer(http.server.ThreadingHTTPServer):
    address_family = socket.AF_INET6
    allow_reuse_address = True


class IPv4LoopbackServer(http.server.ThreadingHTTPServer):
    address_family = socket.AF_INET
    allow_reuse_address = True


def main():
    if not (PROJECT_ROOT / 'index.html').is_file() or not (PROJECT_ROOT / 'assets').is_dir():
        print(f'ERROR: Invalid project root (missing index.html or assets/): {PROJECT_ROOT}', file=sys.stderr)
        sys.exit(1)

    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    handler = functools.partial(NoMixedCacheHandler, directory=str(PROJECT_ROOT))

    servers = []
    try:
        servers.append(('127.0.0.1', IPv4LoopbackServer(('127.0.0.1', port), handler)))
    except OSError as e:
        print(f'WARN: Could not bind 127.0.0.1:{port}: {e}', file=sys.stderr)

    try:
        servers.append(('::1', IPv6LoopbackServer(('::1', port), handler)))
    except OSError:
        pass

    if not servers:
        print(f'ERROR: Could not bind localhost:{port} on IPv4 or IPv6.', file=sys.stderr)
        sys.exit(1)

    addrs = ', '.join(f'{h}:{port}' for h, _ in servers)
    print(f'Med Atlas Hub dev server running on [{addrs}] -> {PROJECT_ROOT}', flush=True)

    threads = []
    for _, srv in servers[1:]:
        t = threading.Thread(target=srv.serve_forever, daemon=True)
        t.start()
        threads.append(t)

    try:
        servers[0][1].serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        for _, srv in servers:
            srv.shutdown()
            srv.server_close()


if __name__ == '__main__':
    main()
