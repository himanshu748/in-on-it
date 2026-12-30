"""Offline measurements of the rendered examples, independent of the UI.

Compare decoded PCM at each declared source offset and sample stills in the
inserted segment. AAC re-encoding is lossy, so report correlation explicitly.
"""

from pathlib import Path
import json, subprocess, os, sys, hashlib
import numpy as np

root = Path(__file__).resolve().parents[1]
kit = root / "kits/party"
local = root / ".runtime/ffmpeg"
FF = os.environ.get("FFMPEG", str(local) if local.exists() else "ffmpeg")


def run(*args):
    return subprocess.check_output([FF, "-v", "error", "-nostdin", "-threads", "2", *map(str, args)])


rate = 16000


def audio(file):
    return np.frombuffer(
        run("-i", file, "-vn", "-ac", "1", "-ar", rate, "-f", "f32le", "pipe:1"), dtype="<f4"
    ).astype(float)


def still(file, t):
    return np.frombuffer(
        run(
            "-ss",
            t,
            "-i",
            file,
            "-frames:v",
            "1",
            "-vf",
            "scale=192:108:force_original_aspect_ratio=decrease,format=gray",
            "-f",
            "rawvideo",
            "pipe:1",
        ),
        dtype=np.uint8,
    ).astype(float)


def compare(a, b, start, end, offset):
    start = round((start + 0.025) * rate)
    n = round((end - 0.025) * rate) - start
    if n < 100:
        return None
    first = a[start : start + n]
    # Allow one sample of resampling drift, not an alignment search.
    pos = start + round(offset * rate)
    if not first.size or np.max(np.abs(first)) < 0.0001:
        return None
    return round(max(float(np.corrcoef(first, b[pos + i : pos + n + i])[0, 1]) for i in [-1, 0, 1]), 6)


def keyed(h):
    return hashlib.sha256(h).hexdigest()


def record(film):
    key = film["id"]
    d = kit / "edits" / key
    info = json.loads((d / "record.json").read_text())
    src = kit / "source" / (key + ".mp4")
    sound = audio(src)
    raw = info["formats"]["original"]
    assert keyed(src.read_bytes()) == info["hash"], "Original changed"
    report = {"id": key, "sourceSeconds": raw["duration"], "pcmHash": keyed(sound.tobytes()), "edits": {}}
    for mode in ["during", "after"]:
        f = info["formats"][mode]
        added = f.get("added", f["hold"])
        mp4 = d / (mode + ".mp4")
        track = audio(mp4)
        assert abs(len(track) / rate - f["duration"]) < 0.087, "Time drift"
        # The renderer extends by a whole number of 24 Hz video frames.
        # UI times are rounded to milliseconds, never use them as sample indices.
        shift = round(added * 24) / 24
        at = f["at"]
        parts = [(0, at, 0)]
        if at < raw["duration"]:
            parts.append((at if added else at + f["hold"], raw["duration"], shift))
        values = [compare(sound, track, *p) for p in parts]
        values = [v for v in values if v is not None]
        assert len(values) > 0
        sampleA = still(mp4, at + 0.12)
        sampleB = still(mp4, at + f["hold"] - 0.12)
        error = float(np.mean(np.abs(sampleA - sampleB)))
        narration = [c for c in f["cues"] if c["kind"] == "description"]
        assert len(narration) == 1
        assert all(
            c["end"] <= narration[0]["start"] + 0.005 or c["start"] >= narration[0]["end"] - 0.005
            for c in f["cues"]
            if c["kind"] != "description"
        )
        text = (d / (mode + ".txt")).read_text() + (d / (mode + ".vtt")).read_text()
        assert not any(w in text.lower() for w in ["pickles", "lucky star", "best man", "parakeet"])
        report["edits"][mode] = {
            "at": at,
            "spokenWindow": f["hold"],
            "addedSeconds": added,
            "addedFrames": round(shift * 24),
            "sourcePartsCorrelation": values,
            "frameMeanAbsDifference": round(error, 3),
            "overlappingSubtitleCues": 0,
            "passed": min(values) > 0.968 and (added == 0 or error < 3),
        }
    return report


results = [record(c) for c in json.loads((kit / "clips.json").read_text())]
for r in results:
    print(
        r["id"],
        r["sourceSeconds"],
        "s",
        [(k, t["sourcePartsCorrelation"], t["addedSeconds"]) for k, t in r["edits"].items()],
        flush=True,
    )
same = next(r["pcmHash"] for r in results if r["id"] == "dino") == next(
    r["pcmHash"] for r in results if r["id"] == "orbit"
)
print("Decoded wedding soundtracks identical:", same)
report = {
    "sampleRate": rate,
    "sameWeddingAudio": same,
    "films": results,
    "passed": same and all(t["passed"] for r in results for t in r["edits"].values()),
}
if len(sys.argv) > 1:
    Path(sys.argv[1]).write_text(json.dumps(report, indent=2) + "\n")
if not report["passed"]:
    sys.exit(1)
