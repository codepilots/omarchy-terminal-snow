#!/usr/bin/env python3
# Run: python3 -B tests/test_get_album.py
# album/get-album.sh against a local HTTPS mock (nothing leaves 127.0.0.1):
# a good download installs, while an oversized stream with no length, a
# tampered file, an http:// redirect and a wrong-sized --from copy are all
# refused, leaving no .part file and no album.json behind.
import hashlib, http.server, json, os, shutil, signal, socketserver, ssl, subprocess, sys, tempfile, threading, time

here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
tmp = tempfile.mkdtemp()
cert, key = os.path.join(tmp, "c.pem"), os.path.join(tmp, "k.pem")
subprocess.run(["openssl", "req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-days", "1",
                "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1", "-keyout", key, "-out", cert],
               capture_output=True, check=True)

song, cover = os.urandom(300_000), os.urandom(20_000)
files = {"01-a-song.mp3": song, "cover.jpg": cover}
mode = {"v": "good"}


class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, format, *args): pass

    def do_GET(self):
        name = self.path.rsplit("/", 1)[-1]
        body = files.get(name)
        if body is None:
            self.send_error(404); return
        m = mode["v"]
        if m == "redirect-http":
            self.send_response(302); self.send_header("Location", "http://127.0.0.1:1/" + name); self.end_headers(); return
        if m == "endless" and name.endswith(".mp3"):
            # no Content-Length: stream far more than album.json allows
            self.send_response(200); self.send_header("Connection", "close"); self.end_headers()
            try:
                while True:  # until the client gives up
                    self.wfile.write(b"\0" * 65536)
            except OSError:
                pass
            return
        if m == "slow" and name.endswith(".mp3"):
            self.send_response(200); self.send_header("Content-Length", str(len(body))); self.end_headers()
            try:
                for k in range(0, len(body), 4096):
                    self.wfile.write(body[k:k + 4096]); self.wfile.flush(); time.sleep(0.5)
            except OSError:
                pass
            return
        if m == "tampered" and name.endswith(".mp3"):
            body = bytes(len(body))
        self.send_response(200); self.send_header("Content-Length", str(len(body))); self.end_headers()
        self.wfile.write(body)


class S(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True


srv = S(("127.0.0.1", 0), H)
ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER); ctx.load_cert_chain(cert, key)
srv.socket = ctx.wrap_socket(srv.socket, server_side=True)
threading.Thread(target=srv.serve_forever, daemon=True).start()
base = f"https://127.0.0.1:{srv.server_address[1]}/album-1"

# A copy of the script whose base check also allows the mock.
work = os.path.join(tmp, "album"); os.makedirs(work)
src = open(os.path.join(here, "album", "get-album.sh")).read()
assert "https://github.com/*) ;;" in src
open(os.path.join(work, "get-album.sh"), "w").write(src.replace("https://github.com/*) ;;", "https://github.com/*|https://127.0.0.1:*) ;;"))
entry = lambda n: {"file": n, "bytes": len(files[n]), "sha256": hashlib.sha256(files[n]).hexdigest()}
json.dump({"base": base, "tracks": [entry("01-a-song.mp3")], "extras": [entry("cover.jpg")]}, open(os.path.join(work, "album.json"), "w"))

data = os.path.join(tmp, "data")
dest = os.path.join(data, "terminal-snow", "album")
env = dict(os.environ, XDG_DATA_HOME=data, CURL_CA_BUNDLE=cert)
fails = 0


def run(*args, timeout=30):
    t = time.monotonic()
    p = subprocess.Popen(["sh", os.path.join(work, "get-album.sh"), *args], env=env, stdout=subprocess.PIPE,
                         stderr=subprocess.PIPE, text=True, start_new_session=True)
    try:
        out, err = p.communicate(timeout=timeout)
        r = subprocess.CompletedProcess(p.args, p.returncode, out, err)
    except subprocess.TimeoutExpired:
        os.killpg(p.pid, signal.SIGKILL); p.communicate()
        r = subprocess.CompletedProcess(p.args, 124, "", "timed out")
    return r, time.monotonic() - t


def check(cond, what):
    global fails
    if not cond:
        fails += 1; print("FAIL:", what)


def clean():
    shutil.rmtree(data, ignore_errors=True)


def no_leftovers(what):
    left = os.listdir(dest) if os.path.isdir(dest) else []
    check(not [f for f in left if f.endswith(".part")], f"{what}: a .part file was left behind ({left})")
    check("album.json" not in left, f"{what}: album.json was installed")


for m in ("endless", "tampered", "redirect-http"):
    clean(); mode["v"] = m
    r, dt = run()
    check(r.returncode != 0, f"{m}: accepted")
    no_leftovers(m)
    if m == "endless":
        check(r.returncode != 124 and dt < 20, f"endless: still downloading after {dt:.1f} s")

# stopping the script (the panel's cancel sends SIGTERM to it alone) must stop
# curl too and leave no partial file
clean(); mode["v"] = "slow"
p = subprocess.Popen(["sh", os.path.join(work, "get-album.sh")], env=env, stdout=subprocess.DEVNULL,
                     stderr=subprocess.DEVNULL, start_new_session=True)
time.sleep(1.5)
os.kill(p.pid, signal.SIGTERM)
try:
    p.wait(timeout=5)
    stopped = True
except subprocess.TimeoutExpired:
    stopped = False
time.sleep(0.5)
pg = subprocess.run(["pgrep", "-g", str(p.pid)], capture_output=True, text=True).stdout.split()
check(stopped and not pg, f"cancel: still running (script stopped={stopped}, left in group: {pg})")
no_leftovers("cancel")
try: os.killpg(p.pid, signal.SIGKILL)
except ProcessLookupError: pass

clean(); mode["v"] = "good"
r, _ = run()
check(r.returncode == 0, f"good: failed: {r.stderr.strip()[-300:]}")
check(os.path.exists(os.path.join(dest, "album.json")) and open(os.path.join(dest, "01-a-song.mp3"), "rb").read() == song, "good: album not installed")

clean()
local = os.path.join(tmp, "local"); os.makedirs(local)
open(os.path.join(local, "01-a-song.mp3"), "wb").write(song + b"x")
open(os.path.join(local, "cover.jpg"), "wb").write(cover)
r, _ = run("--from", local)
check(r.returncode != 0, "--from: a wrong-sized file was accepted")
no_leftovers("--from")

srv.shutdown()
shutil.rmtree(tmp, ignore_errors=True)
print("get-album: ok" if not fails else f"get-album: {fails} failed")
sys.exit(1 if fails else 0)
