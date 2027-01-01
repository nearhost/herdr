#!/usr/bin/env python3
"""A stand-in Nearhost core with made-up servers and projects, for screenshots and for working
on the mod without touching a real setup.

It answers the parts of Nearhost's control API the mod reads (GET /v1/state, /v1/status,
/v1/page, /v1/events) and the actions it sends (start, stop, connect, reconnect, disconnect,
open a document or a collection of media), on <dir>/nearhost/run/control.sock. Point Herdr at it by starting Herdr with
XDG_CONFIG_HOME=<dir>:

    scripts/demo-core.py .tmp/demo &
    XDG_CONFIG_HOME="$PWD/.tmp/demo" open -n -a Herdr   # or run Herdr's binary with that variable

Nothing listens on the network and nothing is proxied.
"""
import json
import os
import socketserver
import sys
import threading
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler

NOW = datetime.now(timezone.utc)


def at(minutes_ago):
    return (NOW - timedelta(minutes=minutes_ago)).isoformat().replace("+00:00", "Z")


LOCK = threading.Lock()
SEQ = [0]
ENVELOPES = []


def publish(kind, **payload):
    SEQ[0] += 1
    ENVELOPES.append({"seq": SEQ[0], "kind": kind, **payload})


def event(minutes_ago, message, project="", server="", state="", level=None):
    e = {"Time": at(minutes_ago), "Project": project, "Server": server, "State": state, "Message": message}
    if level:
        e["Report"] = {"level": level}
    publish("event", event=e)


SERVERS = {
    "local": "connected",
    "devbox": "connected",
    "mac-mini": "connected",
    "gpu-box": "reconnecting",
}
MESSAGES = {"gpu-box": "ssh: connect to host gpu-box port 22: Connection refused"}
PROJECTS = {
    "shop": {"server": "devbox", "state": "running", "alias": "shop.test"},
    "api": {"server": "devbox", "state": "running", "alias": "api.test"},
    "storybook": {"server": "mac-mini", "state": "running", "alias": "storybook.test"},
    "admin": {"server": "devbox", "state": "error", "alias": "admin.test",
              "message": "nothing answers on port 5173 yet"},
    "docs": {"server": "local", "state": "stopped", "alias": "docs.test"},
}
APPROVALS = [{
    "id": "demo-pass-1",
    "summary": "Claude Code on devbox asks to open port 9229 (node inspector) on this computer",
    "url": "https://nearhost.localhost:6327/approvals/demo-pass-1",
}]
DOCUMENTS = [{
    "ID": "demo-docs-1", "Server": "devbox", "Root": "/home/dev/shop/docs", "Requester": "claude-code",
    "RootHandle": "", "Opened": at(12), "Hidden": False,
    "Docs": [{"Path": "plans/checkout-redesign.md", "Opened": at(12)},
             {"Path": "specs/checkout-redesign-design.md", "Opened": at(25)}],
}]
MEDIA = [{
    "ID": "demo-media-1", "Server": "devbox", "Requester": "claude-code", "Title": "Homepage hero options",
    "Opened": at(7),
    "Files": [{"Name": name, "Caption": "", "Kind": "image", "Path": f"/home/dev/shop/shots/{name}"}
              for name in ("hero-linen.jpg", "hero-stack.jpg", "hero-shelf.jpg", "hero-studio.jpg",
                           "hero-window.jpg", "hero-detail.jpg")],
}]

for m, msg, kw in [
    (95, "connecting", {"server": "devbox"}),
    (95, "connected", {"server": "devbox"}),
    (94, "state: running", {"project": "shop", "state": "running"}),
    (94, "state: running", {"project": "api", "state": "running"}),
    (60, "connected", {"server": "mac-mini"}),
    (59, "state: running", {"project": "storybook", "state": "running"}),
    (31, "nothing answers on port 5173 yet", {"project": "admin", "state": "error", "level": "error"}),
]:
    event(m, msg, **kw)
publish("shown", shown={"origin": "devbox", "requester": "claude-code", "doc": "specs/checkout-redesign-design.md"})
publish("shown", shown={"origin": "devbox", "requester": "claude-code", "doc": "plans/checkout-redesign.md"})
publish("shown", shown={"origin": "devbox", "requester": "claude-code", "doc": "Homepage hero options",
                        "media": {"id": "demo-media-1", "files": 6, "titled": True}})
event(4, "reconnecting: ssh: connect to host gpu-box port 22: Connection refused", server="gpu-box", level="warning")
publish("approval", approval={"id": "demo-pass-1"})


def state():
    return {
        "info": {"api": 1, "version": "0.24.0", "pid": 4242, "started": at(96), "startedBy": "service", "reloads": True},
        "seq": SEQ[0], "configPath": "~/.config/nearhost/config.yaml", "config": "",
        "httpsPort": 443, "httpPort": 80, "webPort": 6327, "noHosts": False, "noCapture": False,
        "projects": {n: {"State": p["state"], "Message": p.get("message", ""), "Alias": p["alias"],
                         "Pending": None, "Notice": "", "Waiting": ""} for n, p in PROJECTS.items()},
        "servers": {n: {"status": s, "message": MESSAGES.get(n, "") if s != "connected" else ""} for n, s in SERVERS.items()},
        "passthroughs": [], "documents": DOCUMENTS, "media": MEDIA, "grants": [], "approvals": [], "clients": 1, "update": "",
    }


def status():
    return {
        "info": state()["info"],
        "servers": [{"name": n, "state": s, "message": MESSAGES.get(n, "")} for n, s in SERVERS.items()],
        "projects": [{"name": n, "state": p["state"], "message": p.get("message", ""), "url": f"https://{p['alias']}"}
                     for n, p in PROJECTS.items()],
        "approvals": APPROVALS, "page": "https://nearhost.localhost:6327", "update": "",
    }


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def address_string(self):
        return "local"

    def send(self, code, body=None):
        data = b"" if body is None else json.dumps(body).encode()
        self.send_response(code)
        if body is not None:
            self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        path, _, query = self.path.partition("?")
        with LOCK:
            if path == "/v1/state":
                return self.send(200, state())
            if path == "/v1/status":
                return self.send(200, status())
            if path == "/v1/page":
                return self.send(200, {"url": "https://nearhost.localhost:6327/?k=demo"})
            if path == "/v1/events":
                after = int(dict(p.split("=", 1) for p in query.split("&") if "=" in p).get("after", 0))
                body = "".join(f"data: {json.dumps(e)}\n\n" for e in ENVELOPES if e["seq"] > after).encode()
                self.send_response(200)
                self.send_header("Content-Type", "text/event-stream")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                return self.wfile.write(body)
        self.send(404, {"error": "no such route"})

    def do_POST(self):
        self.rfile.read(int(self.headers.get("Content-Length") or 0))
        parts = self.path.strip("/").split("/")
        with LOCK:
            if len(parts) == 4 and parts[1] == "projects" and parts[2] in PROJECTS:
                name, verb = parts[2], parts[3]
                PROJECTS[name]["state"] = {"start": "running", "stop": "stopped"}.get(verb, PROJECTS[name]["state"])
                PROJECTS[name].pop("message", None)
                event(0, f"state: {PROJECTS[name]['state']}", project=name, state=PROJECTS[name]["state"])
                return self.send(204)
            if len(parts) == 4 and parts[1] == "servers" and parts[2] in SERVERS:
                name, verb = parts[2], parts[3]
                SERVERS[name] = "disconnected" if verb == "disconnect" else "connected"
                event(0, f"{SERVERS[name]}, as asked", server=name)
                return self.send(204)
            if len(parts) == 4 and parts[1] in ("documents", "media") and parts[3] == "open":
                return self.send(204)
        self.send(404, {"error": "no such route"})


class Server(socketserver.ThreadingMixIn, socketserver.UnixStreamServer):
    daemon_threads = True


def main():
    base = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else ".tmp/demo")
    run = os.path.join(base, "nearhost", "run")
    os.makedirs(run, exist_ok=True)
    sock = os.path.join(run, "control.sock")
    if os.path.exists(sock):
        os.remove(sock)
    print(f"demo Nearhost core on {sock}", flush=True)
    with Server(sock, Handler) as server:
        server.serve_forever()


if __name__ == "__main__":
    main()
