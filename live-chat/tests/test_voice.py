"""Run from live-chat with the model and Python dependencies installed."""
import unittest

from voice import synthesize


class VoiceTest(unittest.TestCase):
    def test_mandarin_opus_packets(self):
        data = synthesize("你好，欢迎来到直播间。")
        pos = count = 0
        while pos < len(data):
            size = data[pos]
            self.assertIn(size, range(1, 121))
            pos += 1 + size
            count += 1
        self.assertEqual(pos, len(data))
        self.assertIn(count, range(1, 401))
        self.assertLessEqual(len(data), 48000)

    def test_invalid_messages(self):
        for text in ("  ", "你" * 81):
            with self.assertRaises(ValueError):
                synthesize(text)
