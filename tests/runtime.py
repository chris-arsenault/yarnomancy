"""Exercise the packaged bootstrap against the Lambda Runtime API on loopback."""

import base64
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
import os
from pathlib import Path
import subprocess
import tempfile
import time

requests = [
    ("POST", "/api/studio", False),
    ("POST", "/api/studio", True),
    ("POST", "/mcp", True),
]
results = []


class Runtime(BaseHTTPRequestHandler):
    def do_GET(self):
        method, path, authenticated = requests[len(results)]
        headers = {"host": "localhost", "content-type": "application/json"}
        if authenticated:
            claims = (
                base64.urlsafe_b64encode(b'{"sub":"test-user","username":"Pilot"}')
                .decode()
                .rstrip("=")
            )
            headers["authorization"] = f"Bearer local.{claims}.fixture"
        payload = (
            {"id": 1, "method": "tools/list", "jsonrpc": "2.0"}
            if path == "/mcp"
            else {}
        )
        event = {
            "httpMethod": method,
            "path": path,
            "headers": headers,
            "body": json.dumps(payload),
            "isBase64Encoded": False,
            "requestContext": {"elb": {"targetGroupArn": "local-test"}},
        }
        self.send_response(200)
        self.send_header("Lambda-Runtime-Aws-Request-Id", "test")
        self.send_header(
            "Lambda-Runtime-Deadline-Ms", str(int(time.time() * 1000) + 30000)
        )
        self.send_header("Lambda-Runtime-Invoked-Function-Arn", "test")
        self.end_headers()
        self.wfile.write(json.dumps(event).encode())

    def do_POST(self):
        size = int(self.headers.get("content-length", "0"))
        results.append(json.loads(self.rfile.read(size)))
        self.send_response(202)
        self.end_headers()


def body(response):
    if response["isBase64Encoded"]:
        return base64.b64decode(response["body"]).decode()
    return response["body"]


with (
    tempfile.TemporaryDirectory() as directory,
    HTTPServer(("127.0.0.1", 0), Runtime) as runtime,
):
    bootstrap = Path("target/lambda/yarnomancy/bootstrap").resolve()
    invocation = subprocess.Popen(
        [str(bootstrap)],
        cwd=directory,
        env={
            "DATABASE_URL": f"postgres://postgres@127.0.0.1:{os.environ['PG_TEST_PORT']}/postgres",
            "APP_BASE_URL": "https://yarnomancy.ahara.io",
            "ASSET_BUCKET": "local-test-bucket",
            "AWS_REGION": "us-east-1",
            "AWS_EC2_METADATA_DISABLED": "true",
            "AWS_LAMBDA_RUNTIME_API": f"127.0.0.1:{runtime.server_port}",
            "AWS_LAMBDA_FUNCTION_NAME": "yarnomancy",
            "AWS_LAMBDA_FUNCTION_MEMORY_SIZE": "512",
            "AWS_LAMBDA_FUNCTION_VERSION": "1",
        },
    )
    try:
        runtime.timeout = 2
        deadline = time.monotonic() + 25
        while len(results) < len(requests):
            assert invocation.poll() is None and time.monotonic() < deadline, results
            runtime.handle_request()
        assert [r["statusCode"] for r in results] == [401, 200, 200], results
        assert (
            results[1]["headers"]["access-control-allow-origin"]
            == "https://yarnomancy.ahara.io"
        )
        formats = {item["kind"]: item["parts"] for item in json.loads(body(results[1]))["formats"]}
        assert "line" in formats["Dialogue"] and "objective" in formats["Mission briefing"]
        catalog = json.loads(body(results[2]))["result"]["tools"]
        names = {tool["name"] for tool in catalog}
        assert {"read_experience", "read_edition", "read_page_kinds", "comment_on_story"} <= names
        assert "ask_editor" not in names
        print("Lambda bootstrap handled ALB API and MCP events with CORS")
    finally:
        invocation.terminate()
        invocation.wait(timeout=5)
