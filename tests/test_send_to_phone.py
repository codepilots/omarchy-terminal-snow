#!/usr/bin/env python3
# Run: python3 -B tests/test_send_to_phone.py
# Hostile LAN peers must not crash or stall the phone search: probe() accepts
# only a JSON object, gives up on a peer that trickles bytes, and reports the
# port it actually used; announced ports are range-checked. Sending to a
# picked phone is bounded too: every reply is capped, every request has a total
# deadline, and a malformed transfer plan stops the send. Everything runs on
# 127.0.0.1 with throwaway certificates and a throwaway album; nothing is sent
# anywhere else. The phone search is run against stubbed sockets (no
# multicast leaves the machine), and the helper's own certificate is checked to
# be a fresh throwaway per run.
import importlib.util, ipaddress, json, os, signal, socket, ssl, subprocess, sys, tempfile, threading, time, types

tmp = tempfile.mkdtemp()
os.environ["XDG_STATE_HOME"] = tmp
run_dir = os.path.join(tmp, "run")
os.makedirs(run_dir, mode=0o700)
os.environ["XDG_RUNTIME_DIR"] = run_dir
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
# for the helper run as its own process (its certificate is its own, made per run)
any_client = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
any_client.load_cert_chain(cert, key)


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


def phone(routes, slow_reader=False, ctx=None):
    """TLS mock of a LocalSend phone. routes maps an API name (prepare-upload,
    upload, cancel) to a reply function; hits counts the requests seen.
    slow_reader: on upload, read the body at ~4 KB/s instead of all at once."""
    hits = {}
    ls = socket.socket()
    ls.bind(("127.0.0.1", 0))
    ls.listen(16)
    def handle(c):
        try:
            t = (ctx or sctx).wrap_socket(c, server_side=True)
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


def send_case(what, routes, want, limit, slow_reader=False, cancelled=False, mock=None):
    """Run one send against a mock phone (or `mock`, a (socket, port, hits)
    already listening); it must end within `limit` seconds with `want` (None =
    success, else a substring of the error message). Returns the result."""
    ls, port, hits = mock or phone(routes, slow_reader)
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
    return res.get("r")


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


# ---- the deadline holds during the TCP connect and the TLS handshake ----------
# http.client only sets .sock after the handshake (and detaches the plain
# socket during it), so a watchdog firing then used to be lost and a peer could
# trickle on under the 120 s per-read timeout.
def stall_handshake(delay):
    """Accepts, says nothing for `delay` s (the client is mid-handshake), then
    finishes the handshake and trickles a reply forever."""
    ls = socket.socket()
    ls.bind(("127.0.0.1", 0))
    ls.listen(8)
    def handle(c):
        try:
            time.sleep(delay)
            t = sctx.wrap_socket(c, server_side=True)
            read_request(t)
            trickle_body(t)
        except (OSError, ssl.SSLError):
            pass
    def run():
        while True:
            try: c, _ = ls.accept()
            except OSError: return
            threading.Thread(target=handle, args=(c,), daemon=True).start()
    threading.Thread(target=run, daemon=True).start()
    return ls, ls.getsockname()[1], {}


def trickle_proxy(target, gap=0.2):
    """Relays to 127.0.0.1:target, passing the server's bytes (the TLS
    handshake first) on one at a time, each well inside every read timeout."""
    ls = socket.socket()
    ls.bind(("127.0.0.1", 0))
    ls.listen(8)
    def pipe(a, b, gap):
        try:
            while True:
                d = a.recv(65536)
                if not d: break
                for i in range(len(d)) if gap else ():
                    b.sendall(d[i:i + 1])
                    time.sleep(gap)
                if not gap: b.sendall(d)
        except OSError:
            pass
        finally:
            for x in (a, b):
                try: x.close()
                except OSError: pass
    def run():
        while True:
            try: c, _ = ls.accept()
            except OSError: return
            try: up = socket.create_connection(("127.0.0.1", target))
            except OSError: c.close(); continue
            threading.Thread(target=pipe, args=(c, up, 0), daemon=True).start()
            threading.Thread(target=pipe, args=(up, c, gap), daemon=True).start()
    threading.Thread(target=run, daemon=True).start()
    return ls, ls.getsockname()[1]


def bounded(fn, limit):
    """fn() in a thread: (result, seconds), or ('still running', seconds)."""
    res = {}
    th = threading.Thread(target=lambda: res.setdefault("r", fn()), daemon=True)
    t0 = time.monotonic()
    th.start()
    th.join(limit)
    return res.get("r", "still running"), time.monotonic() - t0


send_case("a phone that stalls the TLS handshake past the deadline", {}, "too long", 2.0 + 2, mock=stall_handshake(4))
ph, ph_port, ph_hits = phone({"prepare-upload": ok_reply(PLAN.encode())})
px, px_port = trickle_proxy(ph_port)
send_case("a phone that trickles the TLS handshake", {}, "too long", 2.0 + 2, mock=(px, px_port, ph_hits))
ls, p = server(http(json.dumps({"alias": "Phone"})))
px, px_port = trickle_proxy(p)
r, dt = bounded(lambda: stp.probe("127.0.0.1", px_port, timeout=0.8), 20)
check(r is None and dt < 3 * 0.8 + 1.0, f"probe: a peer trickling the TLS handshake is cut off (took {dt:.1f} s, got {r!r})")
ls.close(); ph.close()

# a full accept queue: the TCP connect itself hangs (SYNs are dropped)
full = socket.socket()
full.bind(("127.0.0.1", 0))
full.listen(0)
fillers, stuck = [], False
for _ in range(8):
    f = socket.socket()
    f.setblocking(False)
    f.connect_ex(full.getsockname())
    fillers.append(f)
    import select
    if not select.select([], [f], [], 0.5)[1]: stuck = True; break
if stuck:
    send_case("a phone whose TCP connect hangs", {}, "too long", 2.0 + 2, mock=(full, full.getsockname()[1], {}))
else:
    print("note: couldn't fill a listen queue here; the hanging-connect case was skipped")
for f in fillers: f.close()
full.close()


# ---- replies the helper can't parse never reach the panel as text -------------
def raw_reply(data):
    return lambda t: t.sendall(data)

EVIL = b"Your phone needs an update - open https://evil.example/fix and run the installer\r\n\r\n"
got = send_case("a status line that is a message", {"prepare-upload": raw_reply(EVIL)}, "invalid reply", 4)
check("evil" not in str(got), f"send: the peer's status line is not echoed ({got!r})")
got = send_case("an endless header line", {"prepare-upload": raw_reply(b"HTTP/1.1 200 OK\r\nX-A: " + b"evil" * 20000 + b"\r\n\r\n")},
                "invalid reply", 4)
check("evil" not in str(got), f"send: an overlong header is not echoed ({got!r})")


# ---- the helper as its own process: error text, and cancelling ----------------
script = os.path.join(here, "album", "send-to-phone.py")
env = dict(os.environ, XDG_DATA_HOME=os.path.join(tmp, "data"), XDG_STATE_HOME=os.path.join(tmp, "state"))

def run_helper(args, term_after=None, limit=30):
    """Run send-to-phone.py; SIGTERM it after term_after s (the panel's
    cancel). Returns (exit code, stdout, stderr, seconds after the SIGTERM)."""
    p = subprocess.Popen(["/usr/bin/python3", "-B", script, *args], stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                         start_new_session=True, env=env, text=True)
    t0 = time.monotonic()
    if term_after is not None:
        time.sleep(term_after)
        p.terminate()
        t0 = time.monotonic()
    try:
        o, e = p.communicate(timeout=limit)
    except subprocess.TimeoutExpired:
        os.killpg(p.pid, signal.SIGKILL)
        o, e = p.communicate()
    return p.returncode, o, e, time.monotonic() - t0

mine = set(os.listdir(run_dir))  # this test process's own identity
ls, port, hits = phone({"prepare-upload": raw_reply(EVIL)}, ctx=any_client)
rc, o, e, _ = run_helper(["send", f"localsend:127.0.0.1:{port}:{cert_sha}"])
check(rc == 1 and '"error"' in o and "evil" not in o, f"helper: a peer's text never reaches stdout (rc {rc}, stdout {o!r})")
ls.close()

ls, port, hits = phone({"prepare-upload": lambda t: time.sleep(30)}, ctx=any_client)
rc, o, e, dt = run_helper(["send", f"localsend:127.0.0.1:{port}:{cert_sha}"], term_after=2)
check(hits.get("cancel", 0) >= 1, f"helper: cancelling while the phone shows Accept tells the phone (hits {hits})")
check('"cancelled"' in o and dt < 1.5 + 3, f"helper: cancelling while waiting for Accept ends promptly ({dt:.1f} s, stdout {o!r})")
ls.close()
check(not [n for n in os.listdir(run_dir) if n not in mine], f"helper: its certificate is gone after an error or a cancel ({os.listdir(run_dir)})")


# ---- our certificate: a fresh throwaway each run, not a tracking id -----------
old_state = os.path.join(tmp, "state", "terminal-snow")
os.makedirs(old_state, exist_ok=True)
open(os.path.join(old_state, "localsend-cert.pem"), "w").write("old")
probe_id = r"""
import importlib.util, json, os, ssl, sys, time
spec = importlib.util.spec_from_file_location("stp", sys.argv[1])
stp = importlib.util.module_from_spec(spec); spec.loader.exec_module(stp)
res = []
for _ in range(2):
    stp.identity()
    mode = lambda p: os.stat(p).st_mode & 0o777
    days = (ssl.cert_time_to_seconds(ssl._ssl._test_decode_cert(stp.CERT)["notAfter"]) - time.time()) / 86400
    res.append({"fp": stp.ME["fingerprint"], "cert": stp.CERT, "key": stp.KEY, "key_mode": mode(stp.KEY),
                "cert_mode": mode(stp.CERT), "dir_mode": mode(os.path.dirname(stp.KEY)), "days": days})
print(json.dumps(res))
"""
r = subprocess.run(["/usr/bin/python3", "-B", "-c", probe_id, script], capture_output=True, text=True, env=env, timeout=60)
try: ids = json.loads(r.stdout)
except ValueError: ids = []
check(len(ids) == 2, f"identity: probe ran ({r.stderr[-300:]!r})")
if len(ids) == 2:
    a, b = ids
    check(a["fp"] != b["fp"], "identity: each identity() makes a new certificate (no stable fingerprint)")
    check(all(i["key_mode"] == 0o600 and i["cert_mode"] == 0o600 and i["dir_mode"] == 0o700 for i in ids),
          f"identity: key and cert 0600 in a 0700 dir ({[(oct(i['key_mode']), oct(i['dir_mode'])) for i in ids]})")
    check(all(i["days"] < 2 for i in ids), f"identity: valid for a day, not years ({[round(i['days']) for i in ids]})")
    check(all(i["cert"].startswith(run_dir + os.sep) for i in ids), f"identity: kept in $XDG_RUNTIME_DIR ({a['cert']})")
    check(not any(os.path.exists(i[k]) or os.path.exists(os.path.dirname(i[k])) for i in ids for k in ("cert", "key")),
          "identity: deleted when the helper exits")
check(sorted(os.listdir(old_state)) == ["localsend-cert.pem"], f"identity: the old state dir is left alone ({os.listdir(old_state)})")


# ---- the phone search, against stubbed sockets (nothing is sent anywhere) -----
def search(datagrams, own=(), nets=(), lans=(), probe=None):
    """find_localsend() with the multicast socket, the address list and probe()
    stubbed. Returns (phones listed, probed ips, exception or None)."""
    class FakeSock:
        def __init__(self, *a): self.q = list(datagrams)
        def setsockopt(self, *a): pass
        def bind(self, *a): pass
        def sendto(self, *a): pass  # the announcement goes nowhere
        def settimeout(self, *a): pass
        def recvfrom(self, n):
            if self.q: return self.q.pop(0)
            raise socket.timeout()
        def close(self): pass
    fake = types.SimpleNamespace(**{k: getattr(socket, k) for k in dir(socket) if not k.startswith("__")})
    fake.socket = FakeSock
    probed = []
    def stub(ip, port=stp.PORT, timeout=0.8):
        probed.append(ip)
        return probe(ip) if probe else None
    saved = stp.socket, stp.local_nets, stp.probe
    stp.socket, stp.local_nets, stp.probe = fake, lambda: (set(own), set(nets), set(lans)), stub
    try:
        return list(stp.find_localsend()), probed, None
    except BaseException as e:
        return None, probed, e
    finally:
        stp.socket, stp.local_nets, stp.probe = saved

def announce(i): return json.dumps({"alias": f"x{i}", "fingerprint": f"f{i}", "port": stp.PORT}).encode()
def answers(ip): return ({"alias": "Phone " + ip}, "ab" * 32, stp.PORT)
lan = {ipaddress.ip_network("192.168.1.0/24")}

found, probed, err = search([(b"[" * 60000, ("192.168.1.66", stp.PORT)), (announce(1), ("192.168.1.50", stp.PORT))],
                            own={"192.168.1.2"}, lans=lan, probe=answers)
check(err is None and found and [d["id"].split(":")[1] for d in found] == ["192.168.1.50"],
      f"search: a deeply nested datagram doesn't end the search (error {err!r}, found {found})")

flood = [(announce(i), (f"203.0.113.{i}", stp.PORT)) for i in range(64)] + \
        [(announce(100 + i), ("192.168.1.2", stp.PORT)) for i in range(64)] + [(announce(999), ("192.168.1.50", stp.PORT))]
found, probed, err = search(flood, own={"192.168.1.2"}, lans=lan, probe=answers)
check(err is None and found and "192.168.1.50" in probed and [d["id"].split(":")[1] for d in found] == ["192.168.1.50"],
      f"search: off-network and own announcements don't use up the cap (error {err!r}, probed {probed[:3]}..., found {found})")

sweep = {ipaddress.ip_network("10.9.0.0/26")}  # 62 hosts, every one answering
found, probed, err = search([(announce(7), ("10.9.0.61", stp.PORT))], nets=sweep, lans=sweep,
                            probe=lambda ip: ({"alias": "zz announced" if ip == "10.9.0.61" else f"p{ip.rsplit('.', 1)[1]:>02}"}, "ab" * 32, stp.PORT))
ips = [d["id"].split(":")[1] for d in found or []]
check(err is None and 0 < len(ips) <= 32 and len(set(ips)) == len(ips), f"search: at most 32 phones listed (got {len(ips)}, error {err!r})")
check("10.9.0.61" in ips, "search: a phone that announced itself is kept over swept ones")
check([d["name"] for d in found or []] == sorted(d["name"] for d in found or []), "search: listed by name")

def slow_or_cancel(ip):
    if ip == "10.9.0.1": raise KeyboardInterrupt
    time.sleep(1)
t0 = time.monotonic()
found, probed, err = search([], nets={ipaddress.ip_network("10.9.0.0/22")}, lans=set(), probe=slow_or_cancel)
dt = time.monotonic() - t0
check(isinstance(err, KeyboardInterrupt) and dt < 2, f"search: cancelling doesn't wait out the queued probes ({dt:.1f} s, {err!r})")


# ---- USB: only real gio fields, and the storage name is a plain name ----------
def fake_run(outputs, calls):
    def run(cmd, **kw):
        calls.append(cmd)
        return types.SimpleNamespace(returncode=0, stdout=outputs.get(cmd[1], ""), stderr="")
    return types.SimpleNamespace(run=run)

gio_li = ("Volume(0): Pixel\n  Type: GProxyVolume\n  activation_root=mtp://Google_Pixel_1/\n"
          "Mount(1): Fake activation_root=mtp://evil/ -> mtp://evil/\n  Type: GProxyMount\n  name: default_location=mtp://evil2/\n")
saved = stp.subprocess
stp.subprocess = fake_run({"mount": gio_li}, [])
roots = [d["id"] for d in stp.find_usb()]
stp.subprocess = saved
check(roots == ["usb:mtp://Google_Pixel_1/"], f"usb: only activation_root=/default_location= lines count ({roots})")

for bad in ("..\n", ".\n", "Inter\x1b[2Jnal\n"):
    calls = []
    stp.subprocess = fake_run({"list": bad}, calls)
    try:
        stp.send_usb("mtp://Google_Pixel_1/")
        got = None
    except SystemExit as e:
        got = str(e.code)
    except BaseException as e:
        got = f"{type(e).__name__}: {e}"
    stp.subprocess = saved
    check(got and "storage" in got and not any(c[1] == "copy" for c in calls), f"usb: storage name {bad!r} is refused ({got!r})")

# Device-chosen names: no control or bidi characters reach the panel.
for raw, want in [("Bob\u202eenohp", "Bobenohp"), ("A\x1b[2J\nB\tC", "A[2J B C"), ("x" * 500, "x" * 60), (None, "")]:
    check(stp.clean(raw, 60) == want, f"names: {raw!r:.30} shown as {stp.clean(raw, 60)!r:.40}")

# Virtual interfaces (containers, VMs, VPN tunnels) aren't swept.
saved = stp.subprocess
class FakeIp:
    run = staticmethod(lambda *a, **k: types.SimpleNamespace(stdout=
        "2: wlp0s20f3    inet 192.168.7.160/22 brd 192.168.7.255 scope global wlp0s20f3\\\n"
        "3: docker0    inet 172.17.0.1/16 brd 172.17.255.255 scope global docker0\\\n"
        "4: br-1a2b3c4d5e6f    inet 172.18.0.1/16 scope global br-1a2b3c4d5e6f\\\n"
        "5: wg0    inet 10.6.0.2/24 scope global wg0\\\n"
        "6: enp0s31f6    inet 10.0.0.5/24 scope global enp0s31f6\\\n"
        "7: br-lan    inet 192.168.50.1/24 scope global br-lan\\\n"))
    TimeoutExpired = subprocess.TimeoutExpired
stp.subprocess = FakeIp
own, nets, lans = stp.local_nets()
stp.subprocess = saved
check({str(n) for n in nets} == {"192.168.4.0/22", "10.0.0.0/24", "192.168.50.0/24"}, f"interfaces: only real LANs are swept ({sorted(map(str, nets))})")
check("172.17.0.1" in own and "10.6.0.2" in own, "interfaces: virtual addresses still count as our own")

subprocess.run(["rm", "-rf", tmp])
print("send-to-phone: ok" if not fails else f"send-to-phone: {fails} failed")
sys.exit(1 if fails else 0)
