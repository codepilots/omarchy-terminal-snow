#!/usr/bin/env python3
# Copyright (c) 2026 Autumn Thomson
# SPDX-License-Identifier: MIT
"""Send the downloaded village album to a phone. Standard library only.

    send-to-phone.py list           find phones; prints one JSON object per line
    send-to-phone.py send ID        send the album to the phone with that ID

Two ways, each found by `list`:

  localsend  Wi-Fi, iPhone or Android with the free LocalSend app open
             (https://localsend.org). Found over LocalSend's multicast
             announcement, and by asking every address on the local /24
             networks. The phone asks its owner to accept; on an iPhone the
             songs land in Files > On My iPhone > LocalSend.
  usb        Android over USB in file-transfer (MTP) mode, through GIO/gvfs.
             The songs go to Music/Terminal Snow Village on the phone.

Sends the 12 MP3s (art and lyrics are embedded) and cover.jpg from
${XDG_DATA_HOME:-~/.local/share}/terminal-snow/album, each checked against
album.json first. `send` prints {"progress": n, "of": m, "file": ...} lines,
then {"done": true} or {"error": "..."}.

LocalSend's certificates are self-signed; `send` pins the certificate the
phone presented during `list` (its SHA-256 is part of the ID) and refuses a
different one. Phones also ask for ours: a self-signed one is made once with
openssl in ${XDG_STATE_HOME:-~/.local/state}/terminal-snow/ (key mode 600). iPhones can't take music over USB without Apple's own sync, so
`usb` is Android only.
"""
import concurrent.futures as cf
import hashlib, http.client, ipaddress, json, os, re, secrets, socket, ssl, struct, subprocess, sys, threading, time, urllib.parse

ALBUM = os.path.join(os.environ.get("XDG_DATA_HOME") or os.path.expanduser("~/.local/share"), "terminal-snow", "album")
GROUP, PORT = "224.0.0.167", 53317
ME = {"alias": "Terminal Snow", "version": "2.1", "deviceModel": "Linux", "deviceType": "headless",
      "fingerprint": secrets.token_hex(16), "port": PORT, "protocol": "https", "download": False}
SAFE = re.compile(r"^(?:[0-9]{2}-[a-z0-9-]{1,80}\.mp3|cover\.jpg)$")
# Limits on every exchange with a phone during a send (it can be any device
# on the Wi-Fi that the user picked): replies are capped, and each request has
# a total deadline, not just a per-read timeout that a trickle can dodge.
MAX_REPLY = 65536            # bytes in any one reply body
PREPARE_DEADLINE = 150       # s: covers the owner tapping Accept (120 s read timeout)
UPLOAD_SLACK = 60            # s per file, plus the file's size at ...
UPLOAD_FLOOR_BPS = 256 * 1024  # ... 256 KB/s, far below any working Wi-Fi
CANCEL_DEADLINE = 10         # s


def out(**kw):
    print(json.dumps(kw), flush=True)


def album_files():
    lst = json.load(open(os.path.join(ALBUM, "album.json")))
    entries = list(lst["tracks"]) + [e for e in lst.get("extras", []) if e["file"] == "cover.jpg"]
    files = []
    for e in entries:
        name = e["file"]
        if not SAFE.match(name): raise SystemExit(f"bad file name in album.json: {name}")
        path = os.path.join(ALBUM, name)
        h = hashlib.sha256()
        with open(path, "rb") as f:
            for block in iter(lambda: f.read(1 << 20), b""): h.update(block)
        if h.hexdigest() != e["sha256"]: raise SystemExit(f"{name} does not match album.json; run album/get-album.sh again")
        files.append({"name": name, "path": path, "size": os.path.getsize(path), "sha256": e["sha256"],
                      "type": "audio/mpeg" if name.endswith(".mp3") else "image/jpeg"})
    return files


# ---- LocalSend ----------------------------------------------------------------

STATE = os.path.join(os.environ.get("XDG_STATE_HOME") or os.path.expanduser("~/.local/state"), "terminal-snow")
CERT, KEY = os.path.join(STATE, "localsend-cert.pem"), os.path.join(STATE, "localsend-key.pem")


def identity():
    """LocalSend phones want a client certificate (their fingerprint of us is
    its SHA-256), so keep a self-signed one, made once with openssl."""
    if not (os.path.exists(CERT) and os.path.exists(KEY)):
        os.makedirs(STATE, mode=0o700, exist_ok=True)
        old = os.umask(0o077)
        try:
            r = subprocess.run(["openssl", "req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1",
                                "-nodes", "-days", "3650", "-subj", "/CN=Terminal Snow", "-keyout", KEY, "-out", CERT],
                               capture_output=True, text=True, timeout=30)
        finally:
            os.umask(old)
        if r.returncode != 0: raise SystemExit("couldn't make a certificate for LocalSend (needs openssl)")
    pem = open(CERT).read()
    ME["fingerprint"] = hashlib.sha256(ssl.PEM_cert_to_DER_cert(pem)).hexdigest()


def tls():
    ctx = ssl.create_default_context()
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_NONE  # self-signed: pinned by hash instead
    ctx.load_cert_chain(CERT, KEY)
    return ctx


def local_nets():
    """(own addresses, private networks to sweep (at most /22), the same
    networks at their real size) from `ip -4 -o addr`."""
    own, nets, lans = set(), set(), set()
    try:
        txt = subprocess.run(["ip", "-4", "-o", "addr", "show", "scope", "global"], capture_output=True, text=True, timeout=5).stdout
    except Exception:
        return own, nets, lans
    for m in re.finditer(r"inet (\d+\.\d+\.\d+\.\d+)/(\d+)", txt):
        ip = ipaddress.ip_address(m.group(1))
        own.add(str(ip))
        # private LANs only (not the tailnet's 100.64/10), at most a /22 (1022 addresses) each
        if ip.is_private and not ipaddress.ip_address(m.group(1)) in ipaddress.ip_network("100.64.0.0/10"):
            nets.add(ipaddress.ip_network(f"{ip}/{max(22, int(m.group(2)))}", strict=False))
            lans.add(ipaddress.ip_network(f"{ip}/{int(m.group(2))}", strict=False))
    return own, nets, lans


def probe(ip, port=PORT, timeout=0.8):
    """POST /register over HTTPS; returns (info, cert sha256, port) or None.
    The whole exchange gets 3 x timeout: a peer that trickles bytes just
    inside the per-read timeout is cut off by the watchdog."""
    c = http.client.HTTPSConnection(ip, port, timeout=timeout, context=tls())
    def cut():
        s = c.sock
        try:
            if s: s.shutdown(socket.SHUT_RDWR)
        except Exception: pass
    dog = threading.Timer(3 * timeout, cut)
    dog.start()
    try:
        c.connect()
        cert = (c.sock.getpeercert(binary_form=True) if c.sock else None) or b""
        c.request("POST", "/api/localsend/v2/register", json.dumps(ME), {"Content-Type": "application/json"})
        r = c.getresponse()
        body = r.read(65536)
        if not cert or r.status != 200: return None
        info = json.loads(body)
        if not isinstance(info, dict): return None
        return info, hashlib.sha256(cert).hexdigest(), port
    except Exception:
        return None
    finally:
        dog.cancel()
        c.close()


def announced_port(info):
    p = info.get("port")
    if isinstance(p, str) and p.isascii() and p.isdigit() and len(p) <= 5: p = int(p)
    if not isinstance(p, int) or isinstance(p, bool): return PORT
    return p if 1 <= p <= 65535 else PORT


def listen(seconds, found):
    """Announce on the multicast group, then collect replies and announcements."""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM, socket.IPPROTO_UDP)
    try:
        s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try: s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEPORT, 1)
        except (AttributeError, OSError): pass
        s.bind(("", PORT))
        s.setsockopt(socket.IPPROTO_IP, socket.IP_ADD_MEMBERSHIP, struct.pack("4sl", socket.inet_aton(GROUP), socket.INADDR_ANY))
        s.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_TTL, 1)
        s.sendto(json.dumps(dict(ME, announce=True)).encode(), (GROUP, PORT))
        end = time.time() + seconds
        while time.time() < end:
            s.settimeout(max(0.05, end - time.time()))
            try: data, (ip, _) = s.recvfrom(65536)
            except socket.timeout: break
            try: info = json.loads(data)
            except ValueError: continue
            if isinstance(info, dict) and info.get("fingerprint") != ME["fingerprint"] and len(found) < 64:
                found.setdefault(ip, info)
    except OSError:
        pass  # port busy (LocalSend itself is running here): the address scan still works
    finally:
        s.close()


def in_nets(ip, nets):
    try: a = ipaddress.ip_address(ip)
    except ValueError: return False
    return any(a in n for n in nets)


def find_localsend():
    own, nets, lans = local_nets()
    heard = {}
    with cf.ThreadPoolExecutor(256) as ex:
        mc = ex.submit(listen, 2.5, heard)
        hosts = [str(h) for n in nets for h in n.hosts() if str(h) not in own]
        scanned = dict(zip(hosts, ex.map(probe, hosts)))
        mc.result()
        # devices that only answered the multicast (on one of our LANs): ask
        # them directly, on the port they announced, for the certificate
        late = [ip for ip in heard if ip not in own and not scanned.get(ip) and in_nets(ip, lans)]
        for ip, res in zip(late, ex.map(lambda ip: probe(ip, announced_port(heard[ip]), timeout=2), late)):
            scanned[ip] = res
    for ip, res in sorted(scanned.items()):
        if not res: continue
        info, cert, port = res
        if info.get("fingerprint") == ME["fingerprint"]: continue
        yield {"id": f"localsend:{ip}:{port}:{cert}", "kind": "localsend", "name": str(info.get("alias") or ip)[:60],
               "model": str(info.get("deviceModel") or "")[:40], "type": str(info.get("deviceType") or "")[:20]}


def send_localsend(ip, port, cert):
    files = album_files()
    ids = {f"f{i}": f for i, f in enumerate(files)}
    meta = {k: {"id": k, "fileName": f["name"], "size": f["size"], "fileType": f["type"], "sha256": f["sha256"]} for k, f in ids.items()}

    def exchange(method, path, deadline, body=None, headers=None, read_timeout=30):
        """One request to the phone, bounded end to end: the pinned certificate
        is checked, the reply body is capped at MAX_REPLY bytes, and a watchdog
        cuts the connection once `deadline` seconds have passed in total, so a
        peer that trickles bytes, sends an endless reply or reads our upload
        very slowly can't keep the helper alive. Returns (status, body)."""
        c = http.client.HTTPSConnection(ip, port, timeout=read_timeout, context=tls())
        timed_out = threading.Event()
        def cut():
            timed_out.set()
            s = c.sock
            try:
                if s: s.shutdown(socket.SHUT_RDWR)
            except Exception: pass
        dog = threading.Timer(deadline, cut)
        dog.start()
        try:
            c.connect()
            if hashlib.sha256((c.sock.getpeercert(binary_form=True) if c.sock else None) or b"").hexdigest() != cert:
                raise SystemExit("the phone's certificate changed since it was found; search again")
            c.request(method, path, body=body, headers=headers or {})
            r = c.getresponse()
            data = r.read(MAX_REPLY + 1)
            if timed_out.is_set():  # cut mid-body: a truncated reply is not an answer
                raise SystemExit("the phone took too long to answer; stopped")
            if len(data) > MAX_REPLY:
                raise SystemExit("the phone sent an oversized reply; stopped")
            return r.status, data
        except (OSError, http.client.HTTPException):
            if timed_out.is_set():
                raise SystemExit("the phone took too long to answer; stopped")
            raise
        finally:
            dog.cancel()
            c.close()

    out(status="waiting", message="Accept on the phone")
    # the phone's owner has to tap Accept, hence the long wait for this one
    status, body = exchange("POST", "/api/localsend/v2/prepare-upload", PREPARE_DEADLINE,
                            json.dumps({"info": ME, "files": meta}), {"Content-Type": "application/json"}, read_timeout=120)
    if status == 204: out(done=True); return
    if status != 200:
        raise SystemExit({403: "declined on the phone", 409: "the phone is busy with another transfer",
                          401: "the phone wants a PIN; turn the PIN off in LocalSend"}.get(status, f"phone said HTTP {status}"))
    sid, tokens = upload_plan(body, ids)
    n = 0
    try:
        for k, token in tokens.items():
            f = ids[k]
            n += 1
            out(progress=n, of=len(tokens), file=f["name"])
            q = urllib.parse.urlencode({"sessionId": sid, "fileId": k, "token": token})
            with open(f["path"], "rb") as fh:
                status, _ = exchange("POST", "/api/localsend/v2/upload?" + q, UPLOAD_SLACK + f["size"] / UPLOAD_FLOOR_BPS,
                                     fh, {"Content-Length": str(f["size"]), "Content-Type": "application/octet-stream"})
            if status != 200: raise SystemExit(f"{f['name']}: phone said HTTP {status}")
    except BaseException:
        try:
            exchange("POST", "/api/localsend/v2/cancel?" + urllib.parse.urlencode({"sessionId": sid}), CANCEL_DEADLINE, read_timeout=5)
        except BaseException: pass
        raise
    out(done=True)


def upload_plan(body, ids):
    """Check the phone's prepare-upload reply: a JSON object with a short
    string session id and a token for each file it wants, all ids ours.
    Anything else stops the send with a clear message (no traceback)."""
    try:
        plan = json.loads(body)
    except ValueError:
        raise SystemExit("the phone sent a reply that isn't JSON")
    if not isinstance(plan, dict): raise SystemExit("the phone sent an unexpected reply")
    sid, tokens = plan.get("sessionId"), plan.get("files")
    if tokens is None: tokens = {}
    ok = lambda s: isinstance(s, str) and 0 < len(s) <= 256 and s.isprintable()
    if not ok(sid) or not isinstance(tokens, dict) or not all(k in ids and ok(v) for k, v in tokens.items()):
        raise SystemExit("the phone sent an unexpected reply")
    return sid, tokens


# ---- Android over USB (MTP via gvfs) -------------------------------------------

def find_usb():
    try:
        txt = subprocess.run(["gio", "mount", "-li"], capture_output=True, text=True, timeout=10).stdout
    except Exception:
        return
    seen = set()
    for block in re.split(r"\n(?=\S)", txt):
        m = re.search(r"activation_root=(mtp://[^\s]+)", block) or re.search(r"default_location=(mtp://[^\s]+)", block)
        if not m or m.group(1) in seen: continue
        root = m.group(1).rstrip("/") + "/"
        seen.add(root)
        name = re.search(r"^\S[^:]*\(\d+\):\s*(.+?)\s*(?:->|$)", block, re.M)
        yield {"id": "usb:" + root, "kind": "usb", "name": (name.group(1) if name else "Android phone")[:60], "model": "USB", "type": "mobile"}


def send_usb(root):
    if not re.match(r"^mtp://[^/\s]+/$", root): raise SystemExit("not an MTP device")
    files = album_files()
    subprocess.run(["gio", "mount", root], capture_output=True, timeout=30)  # no-op if already mounted
    ls = subprocess.run(["gio", "list", root], capture_output=True, text=True, timeout=30)
    storages = [l for l in ls.stdout.splitlines() if l.strip()]
    if ls.returncode != 0 or not storages:
        raise SystemExit("can't open the phone's storage: unlock it and choose 'File transfer' for USB")
    dest = root + urllib.parse.quote(storages[0]) + "/Music/Terminal%20Snow%20Village/"
    subprocess.run(["gio", "mkdir", "-p", dest], capture_output=True, timeout=30)
    for i, f in enumerate(files, 1):
        out(progress=i, of=len(files), file=f["name"])
        r = subprocess.run(["gio", "copy", "--", f["path"], dest + f["name"]], capture_output=True, text=True, timeout=600)
        if r.returncode != 0: raise SystemExit(f"{f['name']}: {r.stderr.strip()[:200] or 'copy failed'}")
    out(done=True, where="Music/Terminal Snow Village")


def main():
    if len(sys.argv) < 2 or sys.argv[1] not in ("list", "send"):
        raise SystemExit(__doc__)
    if not os.path.exists(os.path.join(ALBUM, "album.json")): raise SystemExit("the album isn't downloaded")
    identity()
    if sys.argv[1] == "list":
        for d in find_usb(): out(**d)
        for d in find_localsend(): out(**d)
        out(listed=True)
        return
    target = sys.argv[2] if len(sys.argv) > 2 else ""
    m = re.match(r"^localsend:(\d+\.\d+\.\d+\.\d+):(\d+):([0-9a-f]{64})$", target)
    if m: send_localsend(m.group(1), int(m.group(2)), m.group(3)); return
    if target.startswith("usb:"): send_usb(target[4:]); return
    raise SystemExit("unknown phone id; run 'list' first")


if __name__ == "__main__":
    import signal
    signal.signal(signal.SIGTERM, lambda *_: (_ for _ in ()).throw(KeyboardInterrupt))  # panel's cancel: tell the phone
    try:
        main()
    except SystemExit as e:
        if e.code not in (None, 0) and not isinstance(e.code, int):
            out(error=str(e.code)); sys.exit(1)
        raise
    except KeyboardInterrupt:
        out(error="cancelled"); sys.exit(1)
    except Exception as e:
        out(error=f"{type(e).__name__}: {e}"[:300]); sys.exit(1)
