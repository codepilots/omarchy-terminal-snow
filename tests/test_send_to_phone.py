#!/usr/bin/env python3
# Run: python3 -B tests/test_send_to_phone.py
# Hostile LAN peers must not crash or stall the phone search: probe() accepts
# only a JSON object, gives up on a peer that trickles bytes, and reports the
# port it actually used; announced ports are range-checked. Everything runs
# on 127.0.0.1 with throwaway certificates; nothing is sent anywhere.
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

subprocess.run(["rm", "-rf", tmp])
print("send-to-phone: ok" if not fails else f"send-to-phone: {fails} failed")
sys.exit(1 if fails else 0)
