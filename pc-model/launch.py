import os
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PORT = os.environ.get("FLUX_PC_PORT", "8765")


def server_is_ready():
    try:
        urllib.request.urlopen(f"http://127.0.0.1:{PORT}/health", timeout=2)
    except urllib.error.HTTPError as error:
        return error.code == 401
    except (OSError, TimeoutError):
        return False
    return True


def stop(process):
    if process is None or process.poll() is not None:
        return
    process.terminate()
    try:
        process.wait(timeout=15)
    except subprocess.TimeoutExpired:
        process.kill()
        process.wait()


def main():
    tunnel_executable = ROOT / "cloudflared.exe"
    if not tunnel_executable.is_file():
        print("cloudflared.exe is missing. Run install.bat first.", file=sys.stderr)
        return 1

    server = subprocess.Popen([sys.executable, str(ROOT / "server.py")], cwd=ROOT)
    tunnel = None
    try:
        print("Starting OmniGen2. The public tunnel will start after the model is ready.")
        while not server_is_ready():
            if server.poll() is not None:
                raise RuntimeError("The model server stopped before it became ready.")
            time.sleep(2)

        print("Starting a temporary Cloudflare Tunnel. Copy its HTTPS URL into Flux Settings.")
        print("Keep this window open; closing it stops both the tunnel and model server.")
        tunnel = subprocess.Popen(
            [str(tunnel_executable), "tunnel", "--url", f"http://127.0.0.1:{PORT}"],
            cwd=ROOT,
        )
        while tunnel.poll() is None:
            if server.poll() is not None:
                raise RuntimeError("The model server stopped; the tunnel will be closed.")
            time.sleep(1)
        return tunnel.returncode
    except KeyboardInterrupt:
        print("\nStopping the PC model and tunnel.")
        return 0
    except RuntimeError as error:
        print(str(error), file=sys.stderr)
        return 1
    finally:
        stop(tunnel)
        stop(server)


if __name__ == "__main__":
    raise SystemExit(main())
