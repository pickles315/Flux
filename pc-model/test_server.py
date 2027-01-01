import importlib.util
import json
import os
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

os.environ["FLUX_PC_TOKEN"] = "unit-test-token"
spec = importlib.util.spec_from_file_location("flux_pc_server", Path(__file__).with_name("server.py"))
server_module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(server_module)


class PcServerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.httpd = ThreadingHTTPServer(("127.0.0.1", 0), server_module.Handler)
        cls.thread = threading.Thread(target=cls.httpd.serve_forever, daemon=True)
        cls.thread.start()
        cls.url = f"http://127.0.0.1:{cls.httpd.server_port}"

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()
        cls.httpd.server_close()
        cls.thread.join()

    def request(self, path, token=None, payload=None):
        headers = {}
        if token:
            headers["Authorization"] = f"Bearer {token}"
        data = None
        if payload is not None:
            headers["Content-Type"] = "application/json"
            data = json.dumps(payload).encode()
        request = urllib.request.Request(self.url + path, data=data, headers=headers)
        try:
            response = urllib.request.urlopen(request)
        except urllib.error.HTTPError as error:
            response = error
        return response.code, json.loads(response.read())

    def test_health_requires_token(self):
        status, _ = self.request("/health")
        self.assertEqual(status, 401)

    def test_authenticated_health_identifies_model(self):
        status, result = self.request("/health", token="unit-test-token")
        self.assertEqual(status, 200)
        self.assertEqual(result["status"], "online")
        self.assertEqual(result["model"], "OmniGen2")

    def test_authenticated_edit_returns_image(self):
        original_generate = server_module.generate
        server_module.generate = lambda payload, is_edit: "cG5n" if is_edit else ""
        try:
            status, result = self.request(
                "/api/edit",
                token="unit-test-token",
                payload={"prompt": "test edit", "images": ["test-image"]},
            )
        finally:
            server_module.generate = original_generate
        self.assertEqual(status, 200)
        self.assertEqual(result["imageBase64"], "cG5n")

    def test_unauthorized_edit_never_runs_model(self):
        original_generate = server_module.generate
        server_module.generate = lambda *_: self.fail("Unauthorized request reached the model")
        try:
            status, _ = self.request(
                "/api/edit",
                payload={"prompt": "test edit", "images": ["test-image"]},
            )
        finally:
            server_module.generate = original_generate
        self.assertEqual(status, 401)


if __name__ == "__main__":
    unittest.main()
