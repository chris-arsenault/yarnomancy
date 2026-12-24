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
    ("GET", "/", False),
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
            headers["authorization"] = "Bearer test-only"
        payload = (
            {"id": 1, "method": "tools/list", "jsonrpc": "2.0"}
            if path == "/mcp"
            else {}
        )
        event = {
            "version": "2.0",
            "routeKey": "$default",
            "rawPath": path,
            "rawQueryString": "",
            "headers": headers,
            "body": json.dumps(payload),
            "isBase64Encoded": False,
            "requestContext": {
                "domainName": "localhost",
                "stage": "$default",
                "requestId": "test",
                "http": {"method": method, "path": path, "protocol": "HTTP/1.1"},
            },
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
    archive = Path("target/lambda/yarnomancy/bootstrap.zip").resolve()
    subprocess.run(["unzip", "-qo", archive], cwd=directory, check=True)
    invocation = subprocess.Popen(
        ["./bootstrap"],
        cwd=directory,
        env={
            "DATABASE_URL": f"postgres://postgres@127.0.0.1:{os.environ['PG_TEST_PORT']}/postgres",
            "ASSET_BUCKET": "local-test-bucket",
            "STUDIO_TOKEN": "test-only",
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
        assert [r["statusCode"] for r in results] == [200, 401, 200, 200], results
        assert "Yarnomancy" in body(results[0])
        assert "Dialogue" in json.loads(body(results[2]))["cards"]
        catalog = json.loads(body(results[3]))["result"]["tools"]
        names = {tool["name"] for tool in catalog}
        assert {"read_experience", "read_edition", "comment_on_story"} <= names
        assert "ask_editor" not in names
        print(
            "Packaged Lambda served the UI, enforced authentication and handled API and MCP requests"
        )
    finally:
        invocation.terminate()
        invocation.wait(timeout=5)
