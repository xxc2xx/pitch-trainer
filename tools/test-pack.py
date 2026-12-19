#!/usr/bin/env python3
"""Test the kid page on her iPad with every class song and book page loaded —
without publishing course material (GitHub Pages is public; this never is).

  python3 tools/test-pack.py [port] [pack-dir …]

Serves this checkout to the home Wi-Fi and, under /_pack/, the files in the
pack folders (default: ~/nueava-data/yamaha/ipad-pack and course-pack —
song.json + video pairs and MusicXML pages). Open the printed address on the
iPad with ?pack=1: the app imports each pack file once (Add a song's own
paths) and lists every pack song on her home screen. Ctrl-C stops it.
Only files inside the given folders are served under /_pack/; nothing is
written anywhere.
"""
import http.server, json, os, socket, sys, urllib.parse

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
args = sys.argv[1:]
PORT = int(args.pop(0)) if args and args[0].isdigit() else 8765
PACKS = [os.path.expanduser(p) for p in (args or ['~/nueava-data/yamaha/ipad-pack', '~/nueava-data/yamaha/course-pack'])]
FILES = {}                                   # served name → absolute path
for d in PACKS:
    for f in sorted(os.listdir(d)):
        if f.lower().endswith(('.json', '.mp4', '.mov', '.m4a', '.mp3', '.musicxml', '.xml', '.mxl')):
            FILES[f] = os.path.join(d, f)


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=ROOT, **k)

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def do_GET(self):
        path = urllib.parse.unquote(urllib.parse.urlparse(self.path).path)
        if '/.' in path or path.startswith(('/reports', '/tools')):
            self.send_error(404); return              # no .git, reports or tools over Wi-Fi: the app files only
        if path == '/_pack/index.json':
            body = json.dumps(sorted(FILES)).encode()
            self.send_response(200); self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(body))); self.end_headers(); self.wfile.write(body)
            return
        if path.startswith('/_pack/'):
            name = path[len('/_pack/'):]
            if name not in FILES:
                self.send_error(404); return
            self.path = '/__pack__'                      # served below from the pack folder, never from ROOT
            self._pack = FILES[name]
        return super().do_GET()

    def translate_path(self, path):
        return getattr(self, '_pack', None) or super().translate_path(path)


def lan_ip():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(('10.255.255.255', 1)); return s.getsockname()[0]
    except OSError:
        return '127.0.0.1'
    finally:
        s.close()


if __name__ == '__main__':
    print(f'{len(FILES)} pack files from {", ".join(PACKS)}')
    print(f'On her iPad (same Wi-Fi):  http://{lan_ip()}:{PORT}/?pack=1')
    http.server.ThreadingHTTPServer(('0.0.0.0', PORT), Handler).serve_forever()
