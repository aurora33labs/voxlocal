"""Whisper vía faster-whisper / CTranslate2 (Windows, Linux, Intel Mac). Streaming nativo."""

import os
from typing import Iterator

import numpy as np

from .. import config


class FasterEngine:
    name = "faster-whisper"

    def __init__(self, model: str | None = None):
        from faster_whisper import WhisperModel

        try:
            import ctranslate2

            cuda = ctranslate2.get_cuda_device_count() > 0
        except Exception:
            cuda = False
        if os.environ.get("VOXLOCAL_DEVICE", "").lower() == "cpu":
            cuda = False
        self.model = model or config.model_for("faster")
        self._WhisperModel = WhisperModel
        self._load(cuda)

    def _load(self, cuda: bool):
        self.cuda = cuda
        self.device = "GPU NVIDIA (CUDA)" if cuda else "CPU"
        self._model = self._WhisperModel(
            self.model,
            device="cuda" if cuda else "cpu",
            compute_type="float16" if cuda else "int8",
            cpu_threads=0 if cuda else max(1, (os.cpu_count() or 4) - 1),
        )

    def warmup(self):
        try:
            self.transcribe_chunk(np.zeros(config.SAMPLE_RATE, dtype=np.float32), "en")
        except Exception:
            # GPU NVIDIA sin las librerías CUDA/cuDNN instaladas: seguimos en CPU
            if not self.cuda:
                raise
            self._load(False)
            self.transcribe_chunk(np.zeros(config.SAMPLE_RATE, dtype=np.float32), "en")

    @staticmethod
    def _seg(s, word_timestamps: bool) -> dict:
        seg = {"start": round(float(s.start), 3), "end": round(float(s.end), 3), "text": s.text.strip()}
        if word_timestamps and s.words:
            seg["words"] = [
                {"start": round(float(w.start), 3), "end": round(float(w.end), 3), "word": w.word.strip()} for w in s.words
            ]
        return seg

    def transcribe_chunk(self, audio, language, word_timestamps=False, initial_prompt=None) -> dict:
        seg_iter, info = self._model.transcribe(
            audio.astype(np.float32),
            language=language,
            word_timestamps=word_timestamps,
            initial_prompt=initial_prompt,
            condition_on_previous_text=False,
            beam_size=1,  # dictado en vivo: latencia antes que exactitud máxima
        )
        segs = [self._seg(s, word_timestamps) for s in seg_iter if s.text.strip()]
        return {"language": info.language, "segments": segs}

    def transcribe_stream(self, audio, language, word_timestamps) -> Iterator[dict]:
        seg_iter, info = self._model.transcribe(
            audio.astype(np.float32),
            language=language,
            word_timestamps=word_timestamps,
            vad_filter=True,
            condition_on_previous_text=False,
            multilingual=language is None,  # detecta idioma por segmento: videos que mezclan ES/EN
        )
        yield {"type": "language", "language": info.language}
        for s in seg_iter:  # generador: cada segmento sale en cuanto se decodifica
            if s.text.strip():
                yield {"type": "segment", **self._seg(s, word_timestamps)}
            yield {"type": "progress", "position": round(float(s.end), 2)}
