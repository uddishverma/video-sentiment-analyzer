"""Fast unit tests exercise validation and channel semantics without model downloads."""
import json
import unittest
from types import SimpleNamespace
from unittest.mock import patch
import pipeline


class PipelineTests(unittest.TestCase):
    def test_rejects_long_videos_before_loading_models(self):
        probe = SimpleNamespace(stdout=json.dumps({"format": {"duration": "181"}, "streams": []}).encode())
        with patch.object(pipeline, "command", return_value=probe), patch.object(pipeline, "models") as models:
            # PIL is an optional dependency; fake only the import for this validation test.
            with patch.dict("sys.modules", {"PIL": SimpleNamespace(Image=object())}):
                with self.assertRaisesRegex(ValueError, "180 seconds"):
                    pipeline.analyze("fake-video")
            models.assert_not_called()

    def test_silent_video_has_no_audio_signal(self):
        probe = SimpleNamespace(stdout=json.dumps({"format": {"duration": "10"}, "streams": [{"codec_type": "video"}]}).encode())
        sentiment_calls = []

        def sentiment(text, **kwargs):
            sentiment_calls.append((text, kwargs))
            return [{"label": "POSITIVE", "score": 0.9}]

        def unexpected(*args, **kwargs):
            self.fail("No audio or frame should be passed to models in this fixture")

        with patch.object(pipeline, "command", return_value=probe), patch.object(pipeline, "models", return_value=(sentiment, unexpected, unexpected)):
            with patch.dict("sys.modules", {"PIL": SimpleNamespace(Image=object())}):
                result = pipeline.analyze("fake-video", "A supplied transcript")
        self.assertIsNone(result["audio"])
        self.assertIsNone(result["visual"])
        self.assertEqual(result["text"]["label"], "positive")
        self.assertEqual(sentiment_calls[0][1]["max_length"], 512)
        self.assertEqual(result["source"], "transformers")


if __name__ == "__main__":
    unittest.main()
