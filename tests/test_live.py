import numpy as np

from voxlocal.stt.live import LiveSession

from .conftest import FakeEngine, silence, tone


def feed(session, audio, step=1600):
    events = []
    for i in range(0, len(audio), step):
        session.add(audio[i : i + step])
        events += session.poll()
    return events


def test_partial_then_final_after_pause():
    s = LiveSession(FakeEngine().transcribe_chunk)
    events = feed(s, np.concatenate([tone(2.0), silence(1.5)]))
    kinds = [e["type"] for e in events]
    assert "partial" in kinds and kinds[-1] == "final"
    assert kinds.index("partial") < kinds.index("final")
    assert events[-1]["paragraph"] is True
    assert s.segments and s.segments[0]["text"].startswith("voz")


def test_long_gap_starts_paragraph_short_gap_does_not():
    s = LiveSession(FakeEngine().transcribe_chunk)
    finals = [e for e in feed(s, np.concatenate([tone(1), silence(1), tone(1), silence(1), silence(2), tone(1), silence(1)])) if e["type"] == "final"]
    assert [f["paragraph"] for f in finals] == [True, False, True]


def test_forced_cut_without_pauses():
    s = LiveSession(FakeEngine().transcribe_chunk, max_s=6)
    finals = [e for e in feed(s, tone(14)) if e["type"] == "final"]
    assert len(finals) >= 2


def test_flush_on_stop():
    s = LiveSession(FakeEngine().transcribe_chunk)
    feed(s, tone(1.5))
    assert s.flush()[-1]["type"] == "final"


def test_hallucination_filtered():
    def hallucinate(audio, lang, prompt):
        return {"language": "es", "segments": [{"start": 0, "end": 1, "text": "Subtítulos realizados por la comunidad de Amara.org"}]}

    s = LiveSession(hallucinate)
    finals = [e for e in feed(s, np.concatenate([tone(1), silence(1.2)])) if e["type"] == "final"]
    assert finals and finals[0]["text"] == ""
