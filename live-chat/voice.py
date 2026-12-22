"""Local Mandarin speech synthesis for the Stack-chan browser extension."""
import ctypes as ct
from ctypes.util import find_library
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
import re
import sys
from importlib.metadata import distribution

import numpy as np
from piper import PiperVoice

voice = PiperVoice.load(Path(__file__).parent / "voices/zh_CN-huayan-medium.onnx")
if sys.platform == "win32":
    opus_path = distribution("PyOgg").locate_file("pyogg/opus.dll")
    opus = ct.CDLL(str(opus_path))
else:
    opus = ct.CDLL(find_library("opus") or "libopus.so.0")
opus.opus_encoder_create.argtypes = [ct.c_int, ct.c_int, ct.c_int, ct.POINTER(ct.c_int)]
opus.opus_encoder_create.restype = ct.c_void_p
opus.opus_encoder_destroy.argtypes = [ct.c_void_p]
opus.opus_encode_float.argtypes = [ct.c_void_p, ct.c_void_p, ct.c_int, ct.c_void_p, ct.c_int]


def synthesize(text):
    if not text.strip() or len(text.encode()) > 240:
        raise ValueError("请发送 1 至 240 字节的文字")
    chunks = [chunk.audio_float_array for chunk in voice.synthesize(text)]
    if not chunks:
        raise ValueError("无法朗读这条弹幕")
    samples = np.concatenate(chunks)
    # Resample to the assistant's 16 kHz mono format, then pad to 60 ms.
    positions = np.arange(0, samples.size, voice.config.sample_rate / 16000)
    if len(positions) > 23 * 16000:
        raise ValueError("语音超过 23 秒，请缩短弹幕")
    pcm = np.interp(positions, np.arange(samples.size), samples)
    pcm = np.pad(pcm, (1920, 3840 + (-len(pcm)) % 960)).astype(np.float32)
    error = ct.c_int()
    encoder = opus.opus_encoder_create(16000, 1, 2048, ct.byref(error))
    if not encoder:
        raise RuntimeError("Opus 初始化失败")
    try:
        result = bytearray()
        buf = ct.create_string_buffer(120)
        for frame in pcm.reshape(-1, 960):
            n = opus.opus_encode_float(encoder, frame.ctypes.data, 960, buf, len(buf))
            if n <= 0:
                raise RuntimeError("Opus 编码失败")
            result.append(n)
            result.extend(buf.raw[:n])
        return bytes(result)
    finally:
        opus.opus_encoder_destroy(encoder)


class Handler(BaseHTTPRequestHandler):
    def do_POST(self):
        if (self.path != "/voice" or self.headers.get("Host") != "127.0.0.1:17862"
                or not re.fullmatch(r"chrome-extension://[a-p]{32}", self.headers.get("Origin", ""))
                or self.headers.get("X-Stackchan") != "2"):
            return self.send_error(403)
        try:
            size = int(self.headers.get("Content-Length", 0))
            if not 0 < size <= 240:
                return self.send_error(400)
            data = synthesize(self.rfile.read(size).decode())
            self.send_response(200)
        except (ValueError, RuntimeError) as exc:
            data = str(exc).encode()
            self.send_response(422)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


if __name__ == "__main__":
    with HTTPServer(("127.0.0.1", 17862), Handler) as server:
        print("本地语音服务已就绪，按 Ctrl+C 停止", flush=True)
        server.serve_forever()
