import base64
import hmac
import io
import json
import os
import random
import sys
import threading
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
MODEL_PATH = Path(os.environ.get("FLUX_MODEL_PATH", ROOT / "OmniGen2-model"))
SOURCE_PATH = Path(os.environ.get("OMNIGEN2_SOURCE", ROOT / "omnigen2-source"))
TOKEN = os.environ.get("FLUX_PC_TOKEN", "")
PORT = int(os.environ.get("FLUX_PC_PORT", "8765"))
MAX_BODY_BYTES = 8 * 1024 * 1024
MAX_PROMPT_LENGTH = 1200
inference_lock = threading.Lock()
pipeline = None
accelerator = None
torch = None
Image = None


def load_model():
    global pipeline, accelerator, torch, Image
    if not TOKEN:
        raise RuntimeError("FLUX_PC_TOKEN is missing. Run launch.bat.")
    if not MODEL_PATH.is_dir() or not SOURCE_PATH.is_dir():
        raise RuntimeError("Model files are missing. Run install.bat first.")

    sys.path.insert(0, str(SOURCE_PATH))
    import torch as torch_module
    from accelerate import Accelerator
    from PIL import Image as ImageModule
    from omnigen2.models.transformers.transformer_omnigen2 import OmniGen2Transformer2DModel
    from omnigen2.pipelines.omnigen2.pipeline_omnigen2 import OmniGen2Pipeline
    from omnigen2.schedulers.scheduling_flow_match_euler_discrete import FlowMatchEulerDiscreteScheduler

    torch = torch_module
    Image = ImageModule
    if not torch.cuda.is_available():
        raise RuntimeError("CUDA is unavailable. Check the NVIDIA driver and PyTorch CUDA install.")

    accelerator = Accelerator(mixed_precision="no")
    pipeline = OmniGen2Pipeline.from_pretrained(
        str(MODEL_PATH),
        torch_dtype=torch.float16,
        trust_remote_code=True,
    )
    pipeline.transformer = OmniGen2Transformer2DModel.from_pretrained(
        str(MODEL_PATH),
        subfolder="transformer",
        torch_dtype=torch.float16,
    )
    pipeline.enable_sequential_cpu_offload()
    pipeline.scheduler = FlowMatchEulerDiscreteScheduler()


def decode_image(encoded):
    if not isinstance(encoded, str) or len(encoded) > MAX_BODY_BYTES:
        raise ValueError("An input image is missing or too large.")
    try:
        raw = base64.b64decode(encoded, validate=True)
        image = Image.open(io.BytesIO(raw))
        image.load()
        return image.convert("RGB")
    except Exception as error:
        raise ValueError("The input image could not be decoded.") from error


def aligned_dimensions(payload, input_images):
    try:
        width = int(payload.get("width", 512))
        height = int(payload.get("height", 512))
    except (TypeError, ValueError):
        width = height = 512

    if width < 1 or height < 1:
        width = height = 512
    scale = min(1.0, 768 / max(width, height))
    width = max(256, round(width * scale / 16) * 16)
    height = max(256, round(height * scale / 16) * 16)
    if input_images and (payload.get("width") is None or payload.get("height") is None):
        width, height = input_images[0].size
    return width, height


def generate(payload, is_edit):
    prompt = payload.get("prompt")
    if not isinstance(prompt, str) or not prompt.strip() or len(prompt) > MAX_PROMPT_LENGTH:
        raise ValueError("Enter a prompt of 1 to 1,200 characters.")

    encoded_images = payload.get("images", [])
    if not isinstance(encoded_images, list) or len(encoded_images) > 3:
        raise ValueError("Use at most three input images.")
    if is_edit and not encoded_images:
        raise ValueError("Choose an image before requesting an edit.")
    input_images = [decode_image(item) for item in encoded_images]
    width, height = aligned_dimensions(payload, input_images)
    generator = torch.Generator(device=accelerator.device).manual_seed(random.randint(0, 2**31 - 1))

    with torch.inference_mode():
        result = pipeline(
            prompt=prompt.strip(),
            input_images=input_images or None,
            width=width,
            height=height,
            max_input_image_side_length=768,
            max_pixels=768 * 768,
            num_inference_steps=20,
            max_sequence_length=1024,
            text_guidance_scale=5.0,
            image_guidance_scale=2.0,
            cfg_range=(0.0, 1.0),
            num_images_per_prompt=1,
            generator=generator,
            output_type="pil",
        )

    output = io.BytesIO()
    result.images[0].save(output, format="PNG")
    return base64.b64encode(output.getvalue()).decode("ascii")


class Handler(BaseHTTPRequestHandler):
    server_version = "FluxPC/1.0"

    def end_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Authorization, Content-Type")
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def send_json(self, status, data):
        body = json.dumps(data).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def authorized(self):
        supplied = self.headers.get("Authorization", "")
        expected = f"Bearer {TOKEN}"
        return bool(TOKEN) and hmac.compare_digest(supplied, expected)

    def do_OPTIONS(self):
        self.send_response(204)
        self.end_headers()

    def do_GET(self):
        if self.path not in ("/", "/health"):
            self.send_json(404, {"error": "Not found."})
            return
        if not self.authorized():
            self.send_json(401, {"error": "Invalid PC server token."})
            return
        self.send_json(200, {"status": "online", "model": "OmniGen2", "busy": inference_lock.locked()})

    def do_POST(self):
        if not self.authorized():
            self.send_json(401, {"error": "Invalid PC server token."})
            return
        if self.path not in ("/api/edit", "/api/generate"):
            self.send_json(404, {"error": "Not found."})
            return
        if not inference_lock.acquire(blocking=False):
            self.send_json(429, {"error": "The PC model is already processing a request. Try again shortly."})
            return
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if size < 1 or size > MAX_BODY_BYTES:
                self.send_json(413, {"error": "The request is empty or too large."})
                return
            payload = json.loads(self.rfile.read(size).decode("utf-8"))
            if not isinstance(payload, dict):
                raise ValueError("Invalid request.")
            image = generate(payload, self.path == "/api/edit")
            self.send_json(200, {"imageBase64": image, "mimeType": "image/png", "model": "OmniGen2"})
        except (UnicodeDecodeError, json.JSONDecodeError, ValueError) as error:
            self.send_json(400, {"error": str(error)})
        except Exception:
            traceback.print_exc()
            self.send_json(500, {"error": "OmniGen2 could not complete the request. Check the PC console."})
        finally:
            inference_lock.release()

    def log_message(self, format_string, *args):
        print(f"[{self.log_date_time_string()}] {format_string % args}")


if __name__ == "__main__":
    load_model()
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    print(f"OmniGen2 ready at http://127.0.0.1:{PORT}. Keep this window open; Ctrl+C stops the server.")
    server.serve_forever()
