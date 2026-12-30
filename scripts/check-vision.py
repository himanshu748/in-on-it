"""Run on-device, strictly synthetic visual controls. No video leaves this process."""

from pathlib import Path
import json, subprocess, sys, os, tempfile

here = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(here / "src"))
os.environ.setdefault("MODEL_HOME", str(here / ".runtime/models"))
if (here / ".runtime/ffmpeg").exists():
    os.environ.setdefault("FFMPEG", str(here / ".runtime/ffmpeg"))
import vision

kit = here / "kits/party"
refs = json.loads((kit / "objects.json").read_text())
for r in refs:
    r["file"] = str(kit / "objects" / (r["id"] + ".jpg"))
results = []
# Reuse image features within this experiment, never across unrelated inputs.
original = vision.scene


def memo(im):
    key = hash(im.tobytes())
    if key not in cache:
        cache[key] = original(im)
    return cache[key]


cache = {}
vision.scene = memo
with tempfile.TemporaryDirectory() as temp:
    for sample in json.loads((kit / "clips.json").read_text()):
        for tag, transform in [
            ("as filmed", ""),
            ("blurred", ",gblur=sigma=34:steps=4"),
            ("mirrored", ",hflip"),
            ("dimmed", ",eq=brightness=-0.08:saturation=0.7"),
        ]:
            name = sample["id"]
            src = kit / "source" / (name + ".mp4")
            prefix = name + "-" + tag.replace(" ", "-")
            command = [
                os.environ.get("FFMPEG", "ffmpeg"),
                "-nostdin",
                "-v",
                "error",
                "-i",
                str(src),
                "-filter_threads",
                "2",
                "-vf",
                "fps=2,scale=768:-2" + transform,
                "-q:v",
                "2",
                temp + "/" + prefix + "%03d.jpg",
            ]
            subprocess.run(command, check=True)
            inputs = [
                {"file": str(f), "at": i * 0.5 + 0.25}
                for i, f in enumerate(sorted(Path(temp).glob(prefix + "*.jpg")))
            ]
            choices = [(tag, refs)]
            if tag != "blurred":
                choices.append((tag + " without label", [r for r in refs if r["id"] != name]))
            for variant, allowed in choices:
                r = vision.decide({"frames": inputs, "references": allowed, "skipContext": True})
                wanted = name if variant in ["as filmed", "mirrored", "dimmed"] else None
                data = {
                    "film": name,
                    "case": variant,
                    "expected": wanted,
                    "result": r["match"],
                    "passing": wanted == r["match"],
                    "votes": r["votes"],
                    "bestScore": max(s["score"] for s in r["samples"]),
                    "frames": len(inputs),
                }
                print(name, variant, r["match"], r["votes"], data["bestScore"], flush=True)
                results.append(data)
if len(sys.argv) > 1:
    Path(sys.argv[1]).write_text(json.dumps(results, indent=2) + "\n")
if any(not r["passing"] for r in results):
    sys.exit(1)
