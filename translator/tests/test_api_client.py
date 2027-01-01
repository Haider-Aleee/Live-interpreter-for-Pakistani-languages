"""Worker -> web internal API client, against a real local HTTP server."""

import json
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest

from api_client import InternalApi, MeetingNotFoundError
from glossary import Term

SEEN = {}


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        SEEN["path"] = self.path
        SEEN["auth"] = self.headers.get("Authorization")
        if self.path.endswith("/missing"):
            self.send_response(404)
            self.end_headers()
            return
        body = json.dumps(
            {
                "id": "m1",
                "mode": "room",
                "status": "open",
                "saveTranscript": False,
                "glossary": [{"source": "BISP", "target": "BISP"}],
            }
        ).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


@pytest.fixture
def server():
    httpd = HTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    yield f"http://127.0.0.1:{httpd.server_port}"
    httpd.shutdown()


async def test_get_meeting_sends_secret_and_parses(server):
    api = InternalApi(base_url=server + "/", secret="s3cret")
    meeting = await api.get_meeting("m1")
    assert SEEN["path"] == "/api/internal/meetings/m1"
    assert SEEN["auth"] == "Bearer s3cret"
    assert meeting.mode == "room"
    assert meeting.save_transcript is False
    assert meeting.glossary == [Term("BISP", "BISP")]


async def test_missing_meeting_raises(server):
    api = InternalApi(base_url=server, secret="s")
    with pytest.raises(MeetingNotFoundError):
        await api.get_meeting("missing")


def test_meeting_id_is_path_safe():
    api = InternalApi(base_url="http://x", secret="s")
    with pytest.raises(ValueError):
        api._url("../admin")


class PostHandler(BaseHTTPRequestHandler):
    def do_POST(self):
        length = int(self.headers.get("Content-Length", 0))
        SEEN["post_path"] = self.path
        SEEN["post_auth"] = self.headers.get("Authorization")
        SEEN["post_body"] = json.loads(self.rfile.read(length))
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(b'{"saved": 1}')

    def log_message(self, *args):
        pass


async def test_post_segments():
    httpd = HTTPServer(("127.0.0.1", 0), PostHandler)
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()
    try:
        api = InternalApi(base_url=f"http://127.0.0.1:{httpd.server_port}", secret="s")
        await api.post_segments("m1", [{"id": "x"}])
    finally:
        httpd.shutdown()
    assert SEEN["post_path"] == "/api/internal/segments"
    assert SEEN["post_auth"] == "Bearer s"
    assert SEEN["post_body"] == {"meetingId": "m1", "segments": [{"id": "x"}]}
