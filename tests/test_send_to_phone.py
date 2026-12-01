#!/usr/bin/env python3
# Run: python3 -B tests/test_send_to_phone.py
# Hostile LAN peers must not crash or stall the phone search: probe() accepts
# only a JSON object, gives up on a peer that trickles bytes, and reports the
# port it actually used; announced ports are range-checked. Sending to a
# picked phone is bounded too: every reply is capped, every request has a total
# deadline, and a malformed transfer plan stops the send. Everything runs on
# 127.0.0.1 with throwaway certificates and a throwaway album; nothing is sent
# anywhere else.
import importlib.util, ipaddress, json, os, socket, ssl, subprocess, sys, tempfile, threading, time

tmp = tempfile.mkdtemp()
os.environ["XDG_STATE_HOME"] = tmp
here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
spec = importlib.util.spec_from_file_location("stp", os.path.join(here, "album", "send-to-phone.py"))
stp = importlib.util.module_from_spec(spec)  # type: ignore[arg-type]
spec.loader.exec_module(stp)  # type: ignore[union-attr]
stp.identity()

cert, key = os.path.join(tmp, "srv.pem"), os.path.join(tmp, "srv.key")
subprocess.run(["openssl", "req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes",
                "-days", "1", "-subj", "/CN=mock", "-keyout", key, "-out", cert], capture_output=True, check=True)
sctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
sctx.load_cert_chain(cert, key)
sctx.verify_mode = ssl.CERT_OPTIONAL
sctx.load_verify_locations(stp.CERT)


def read_request(t):
    """Read the whole request (headers and body), so closing doesn't reset."""
    buf = b""
    while b"\r\n\r\n" not in buf:
        chunk = t.recv(65536)
        if not chunk: return
        buf += chunk
    head, body = buf.split(b"\r\n\r\n", 1)
    n = next((int(l.split(b":")[1]) for l in head.split(b"\r\n") if l.lower().startswith(b"content-length:")), 0)
    while len(body) < n:
        chunk = t.recv(65536)
        if not chunk: return
        body += chunk


def server(reply):
    """One-connection-at-a-time TLS server; reply(conn) writes the response."""
    ls = socket.socket()
    ls.bind(("127.0.0.1", 0))
    ls.listen(8)
    def run():
        while True:
            try: c, _ = ls.accept()
            except OSError: return
            try:
                t = sctx.wrap_socket(c, server_side=True)
                read_request(t)
                reply(t)
                t.close()
            except (OSError, ssl.SSLError):
                pass
    threading.Thread(target=run, daemon=True).start()
    return ls, ls.getsockname()[1]


def http(body):
    b = body.encode()
    return lambda t: t.sendall(b"HTTP/1.1 200 OK\r\nContent-Length: %d\r\n\r\n%s" % (len(b), b))


def trickle(t):
    for ch in b"HTTP/1.1 200 OK\r\nX-Slow: " + b"a" * 200:
        t.sendall(bytes([ch]))
        time.sleep(0.3)  # each byte inside the 0.8 s read timeout


fails = 0
def check(cond, what):
    global fails
    if not cond:
        fails += 1
        print("FAIL:", what)


ls, p = server(http(json.dumps({"alias": "Phone", "deviceType": "mobile", "fingerprint": "x"})))
r = stp.probe("127.0.0.1", p)
check(r is not None and r[0]["alias"] == "Phone" and r[2] == p and len(r[1]) == 64, "a normal peer is found, with its port")
ls.close()

for body in ("[]", "1", '"x"', "null", "{not json"):
    ls, p = server(http(body))
    check(stp.probe("127.0.0.1", p) is None, f"non-object reply {body!r} is ignored")
    ls.close()

ls, p = server(trickle)
t0 = time.monotonic()
r = stp.probe("127.0.0.1", p, timeout=0.8)
dt = time.monotonic() - t0
check(r is None and dt < 3 * 0.8 + 1.0, f"a trickling peer is cut off (took {dt:.1f} s)")
ls.close()

for info, want in (({"port": 4000}, 4000), ({"port": "x"}, stp.PORT), ({"port": None}, stp.PORT), ({}, stp.PORT),
                   ({"port": 0}, stp.PORT), ({"port": 70000}, stp.PORT), ({"port": [1]}, stp.PORT),
                   ({"port": float("inf")}, stp.PORT), ({"port": float("nan")}, stp.PORT), ({"port": 4000.5}, stp.PORT),
                   ({"port": True}, stp.PORT), ({"port": "4000"}, 4000), ({"port": "\u00b2"}, stp.PORT), ({"port": "9" * 5000}, stp.PORT)):
    check(stp.announced_port(info) == want, f"announced port {info!r} -> {want}")

# an announcement whose port is Infinity (json allows 1e999) must not crash anything
check(stp.announced_port(json.loads('{"port": 1e999}')) == stp.PORT, "port 1e999")
nets = {ipaddress.ip_network("192.168.4.0/22")}
check(stp.in_nets("192.168.5.9", nets) and not stp.in_nets("10.0.0.1", nets) and not stp.in_nets("junk", nets), "in_nets")


# ---- send: every exchange with the chosen phone is bounded --------------------
# A hostile peer that the user picked must not keep the helper alive or grow
# its memory: replies are capped at MAX_REPLY, each request has a total
# deadline, and a malformed plan stops the send with a message. Deadlines are
# shrunk here so each case takes seconds; the rules are the same.
import hashlib
album = os.path.join(tmp, "data", "terminal-snow", "album")
os.makedirs(album)
stp.ALBUM = album
tracks = []
for name, size in (("01-small.mp3", 2048), ("02-big.mp3", 6 << 20)):
    data = os.urandom(size)
    open(os.path.join(album, name), "wb").write(data)
    tracks.append({"file": name, "sha256": hashlib.sha256(data).hexdigest()})
json.dump({"tracks": tracks}, open(os.path.join(album, "album.json"), "w"))
cert_sha = hashlib.sha256(ssl.PEM_cert_to_DER_cert(open(cert).read())).hexdigest()
stp.PREPARE_DEADLINE, stp.UPLOAD_SLACK, stp.UPLOAD_FLOOR_BPS, stp.CANCEL_DEADLINE = 2.0, 1.5, 64 << 20, 1.5
stp.out = lambda **kw: None  # keep the progress lines out of the test output
PLAN = json.dumps({"sessionId": "s1", "files": {"f0": "t0", "f1": "t1"}})


def ok_reply(body=b""):
    return lambda t: t.sendall(b"HTTP/1.1 200 OK\r\nContent-Length: %d\r\n\r\n%s" % (len(body), body))

def endless(t):
    t.sendall(b"HTTP/1.1 200 OK\r\nContent-Length: 1000000000\r\n\r\n")
    while True: t.sendall(b"x" * 65536)

def endless_chunked(t):
    t.sendall(b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n")
    while True: t.sendall(b"10000\r\n" + b"x" * 65536 + b"\r\n")

def trickle_body(t):
    t.sendall(b"HTTP/1.1 200 OK\r\nContent-Length: 100000\r\n\r\n")
    while True: t.sendall(b"x"); time.sleep(0.3)  # inside every read timeout


def phone(routes, slow_reader=False):
    """TLS mock of a LocalSend phone. routes maps an API name (prepare-upload,
    upload, cancel) to a reply function; hits counts the requests seen.
    slow_reader: on upload, read the body at ~4 KB/s instead of all at once."""
    hits = {}
    ls = socket.socket()
    ls.bind(("127.0.0.1", 0))
    ls.listen(16)
    def handle(c):
        try:
            t = sctx.wrap_socket(c, server_side=True)
            buf = b""
            while b"\r\n\r\n" not in buf:
                chunk = t.recv(65536)
                if not chunk: return
                buf += chunk
            line = buf.split(b"\r\n", 1)[0].decode()
            name = line.split()[1].split("?")[0].rsplit("/", 1)[-1]
            hits[name] = hits.get(name, 0) + 1
            if slow_reader and name == "upload":
                while t.recv(4096): time.sleep(1)
                return
            head, body = buf.split(b"\r\n\r\n", 1)
            n = next((int(l.split(b":")[1]) for l in head.split(b"\r\n") if l.lower().startswith(b"content-length:")), 0)
            while len(body) < n:
                chunk = t.recv(65536)
                if not chunk: return
                body += chunk
            routes.get(name, ok_reply())(t)
            t.close()
        except (OSError, ssl.SSLError):
            pass
    def run():
        while True:
            try: c, _ = ls.accept()
            except OSError: return
            threading.Thread(target=handle, args=(c,), daemon=True).start()
    threading.Thread(target=run, daemon=True).start()
    return ls, ls.getsockname()[1], hits


def send_case(what, routes, want, limit, slow_reader=False, cancelled=False):
    """Run one send against a mock phone; it must end within `limit` seconds
    with `want` (None = success, else a substring of the error message)."""
    ls, port, hits = phone(routes, slow_reader)
    res = {}
    def go():
        try:
            stp.send_localsend("127.0.0.1", port, cert_sha)
            res["r"] = None
        except SystemExit as e:
            res["r"] = str(e.code)
        except BaseException as e:
            res["r"] = f"{type(e).__name__}: {e}"
    th = threading.Thread(target=go, daemon=True)
    t0 = time.monotonic()
    th.start()
    th.join(limit + 15)
    dt = time.monotonic() - t0
    if th.is_alive():
        check(False, f"send: {what}: still running after {dt:.0f} s")
    else:
        got = res.get("r")
        good = got is None if want is None else (got is not None and want in got)
        check(good and dt < limit, f"send: {what}: took {dt:.1f} s (limit {limit}), result {got!r}, wanted {want!r}")
        if cancelled:
            check(hits.get("cancel", 0) >= 1, f"send: {what}: the phone was told to cancel")
    ls.close()


send_case("a normal phone gets the album", {"prepare-upload": ok_reply(PLAN.encode())}, None, 10)
send_case("endless prepare-upload reply", {"prepare-upload": endless}, "oversized", 5)
send_case("trickled prepare-upload reply", {"prepare-upload": trickle_body}, "too long", 2.0 + 2)
send_case("endless upload reply", {"prepare-upload": ok_reply(PLAN.encode()), "upload": endless_chunked}, "oversized", 6, cancelled=True)
send_case("trickled upload reply", {"prepare-upload": ok_reply(PLAN.encode()), "upload": trickle_body}, "too long",
          1.5 + 2 + 2, cancelled=True)
send_case("trickled upload and cancel replies", {"prepare-upload": ok_reply(PLAN.encode()), "upload": trickle_body,
          "cancel": trickle_body}, "too long", 1.5 + 2 + 1.5 + 2, cancelled=True)
send_case("endless upload and cancel replies", {"prepare-upload": ok_reply(PLAN.encode()), "upload": endless,
          "cancel": endless}, "oversized", 8, cancelled=True)
send_case("a phone that reads the upload very slowly", {"prepare-upload": ok_reply(PLAN.encode())}, "too long",
          1.5 + (6 << 20) / (64 << 20) + 1.5 + 2 + 2, slow_reader=True, cancelled=True)
for plan in ("[]", "{not json", '{"sessionId": 5}', '{"sessionId": "s", "files": {"zz": "t"}}',
             '{"sessionId": "s", "files": {"f0": 7}}', '{"sessionId": "", "files": {}}', '{"sessionId": "s", "files": []}'):
    send_case(f"malformed plan {plan}", {"prepare-upload": ok_reply(plan.encode())}, "unexpected reply" if plan != "{not json" else "isn't JSON", 4)

subprocess.run(["rm", "-rf", tmp])
print("send-to-phone: ok" if not fails else f"send-to-phone: {fails} failed")
sys.exit(1 if fails else 0)
