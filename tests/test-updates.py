#!/usr/bin/env python3
import http.server
import hashlib
import json
import os
import subprocess
import tempfile
import threading


class Handler(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path in ('/package', '/package-nolength', '/checksums', '/bad-checksums'):
            package = b'test package'
            checksum = hashlib.sha256(package).hexdigest() if self.path != '/bad-checksums' else '0' * 64
            contents = package if self.path.startswith('/package') else f'{checksum}  ./sysbar_0.3.0_amd64.deb\n'.encode()
            self.send_response(200)
            if self.path != '/package-nolength':
                self.send_header('Content-Length', str(len(contents)))
            self.end_headers()
            self.wfile.write(contents)
            return
        if self.path == '/oversized':
            self.send_response(200)
            self.end_headers()
            self.wfile.write(b' ' * (2 * 1024 * 1024 + 1))
            # Keep the response open until the client rejects it without EOF.
            self.connection.settimeout(4)
            try:
                if not self.connection.recv(1):
                    self.server.rejected_early.set()
            except ConnectionResetError:
                self.server.rejected_early.set()
            except TimeoutError:
                pass
            return
        releases = {
            '/incomplete': {'tag_name': 'v0.3.0', 'assets': []},
            '/new': {'tag_name': 'v0.3.0', 'assets': [{'name': 'sysbar_0.3.0_amd64.deb'}, {'name': 'sysbar_0.3.0_arm64.deb'}, {'name': 'SHA256SUMS'}]},
            '/same': {'tag_name': 'v0.2.0'},
            '/old': {'tag_name': 'v0.1.9'},
            '/bad': {'tag_name': 'invalid'},
            '/prerelease': {'tag_name': 'v0.4.0', 'prerelease': True},
        }
        value = releases.get(self.path)
        self.send_response(200 if value else 404)
        self.send_header('Content-Type', 'application/json')
        self.end_headers()
        self.wfile.write(json.dumps(value or {}).encode())

    def log_message(self, *_args):
        pass


with http.server.ThreadingHTTPServer(('127.0.0.1', 0), Handler) as server:
    server.rejected_early = threading.Event()
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        with tempfile.TemporaryDirectory() as cache:
            subprocess.run(['gjs', '-m', 'tests/update-client.js', f'http://127.0.0.1:{server.server_port}'],
                           env={**os.environ, 'XDG_CACHE_HOME': cache}, check=True)
            assert server.rejected_early.wait(1), 'metadata reader waited for EOF beyond the size limit'
    finally:
        server.shutdown()
        thread.join()
