"""Prepare the local voice service inside the launcher's virtual environment."""
import hashlib
from pathlib import Path
import subprocess
import sys
import sysconfig

ROOT = Path(__file__).resolve().parent
MODEL = "zh_CN-huayan-medium.onnx"
BASE = "https://huggingface.co/rhasspy/piper-voices/resolve/main/zh/zh_CN/huayan/medium/"
FILES = {
    MODEL + ".json": "d521dc45504a8ccc99e325822b35946dd701840bfb07e3dbb31a40929ed6a82b",
    MODEL: "9929917bf8cabb26fd528ea44d3a6699c11e87317a14765312420be230be0f3d",
}


def checksum(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def main():
    if sys.prefix == sys.base_prefix:
        sys.exit("Run start.bat or start.sh to create a virtual environment.")
    if sys.platform == "win32" and sysconfig.get_platform() != "win-amd64":
        sys.exit("Please install x64 Python 3.12.")
    requirements = ROOT / "requirements.txt"
    marker = Path(sys.prefix) / ".voice-requirements"
    digest = checksum(requirements)
    if not marker.exists() or marker.read_text() != digest:
        subprocess.run([sys.executable, "-m", "pip", "install", "-r", requirements], check=True)
        marker.write_text(digest)

    voices = ROOT / "voices"
    voices.mkdir(exist_ok=True)
    for name, expected in FILES.items():
        target = voices / name
        if target.exists() and checksum(target) == expected:
            continue
        part = voices / (name + ".part")
        subprocess.run(["curl", "-fSL", "--retry", "2", BASE + name, "-o", part], check=True)
        if checksum(part) != expected:
            sys.exit(f"Unexpected SHA-256 for {name}. Check the model download.")
        part.replace(target)


if __name__ == "__main__":
    main()
