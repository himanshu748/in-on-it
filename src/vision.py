"""Inspect pixels, independently of filename, soundtrack or family history.

The reference decision is intentionally conservative. A model score is not a
probability. A suggestion on an unfamiliar clip is never an approved description.
"""

import json, os, sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageOps
from caption import engine, Florence

root = Path(os.environ["MODEL_HOME"])
graph = engine(root / "clip/vision_model_quantized.onnx")


def unit(v):
    return v / max(float(np.linalg.norm(v)), 1e-9)


def encode(im):
    rgb = np.asarray(im.resize((224, 224), Image.Resampling.BICUBIC))
    x = (rgb / 255.0 - [0.48145466, 0.4578275, 0.40821073]) / [0.26862954, 0.26130258, 0.27577711]
    tensor = x.astype(np.float32).transpose(2, 0, 1)[None]
    return unit(graph.run(["image_embeds"], {"pixel_values": tensor})[0][0])


def picture(path):
    with Image.open(path) as im:
        return ImageOps.exif_transpose(im).convert("RGB")


def crop(im, ratio):
    w, h = im.size
    d = int(min(w, h) * ratio / 2)
    return im.crop((w // 2 - d, h // 2 - d, w // 2 + d, h // 2 + d))


def scene(im):
    return unit(encode(im) * 0.21 + encode(crop(im, 1)) * 0.43 + encode(crop(im, 0.75)) * 0.36)


def vec(v):
    return v.astype(float).round(7).tolist()


def decide(data):
    refs = data["references"]
    # User examples and reference portraits use their own matching scale.
    reference = np.stack([(scene if r.get("frame") else encode)(picture(r["file"])) for r in refs])
    frames = data.get("frames", [])
    if not frames:
        return {"vectors": [vec(v) for v in reference]}
    vectors = np.stack([scene(picture(frame["file"])) for frame in frames])
    scores = vectors @ reference.T
    # Prefer support across independently sampled times over a single lucky frame.
    order = np.argsort(-scores, axis=1)
    high = scores.max(1)
    gap = high - scores[np.arange(len(frames)), order[:, 1]]
    hits = []
    for i, r in enumerate(refs):
        threshold = 0.968 if r.get("frame") else 0.809
        winning = (order[:, 0] == i) & (high > threshold) & (gap > 0.021)
        mask = np.array(
            [b and (winning[max(0, j - 1) : j + 2].sum() >= 2) for j, b in enumerate(winning)], bool
        )
        hits.append((int(mask.sum()), float(scores[:, i].max()), i, mask))
    count, peak, winner, mask = max(hits)
    ambiguous = sum(1 for h in hits if h[0] >= 3) > 1
    # A visually similar alternative can win every frame of an incomplete
    # album. Require one strong view *and* repeated support before speaking.
    # This floor is a conservative development setting, not a probability.
    anchor = float(np.max(high[mask])) if count else 0.0
    if not ambiguous and count >= 3 and anchor >= 0.845:
        selected = np.where(mask)[0]
        # A stable view close to the middle of the visible sequence makes a useful poster.
        middle = float(np.median(selected))
        best = int(max(selected, key=lambda i: 0.75 * high[i] + 0.25 * gap[i] - 0.004 * abs(i - middle)))
        found = refs[winner]["id"]
        first = int(selected[0])
    else:
        found = None
        # Prefer a frame near the middle which represents its neighbors.
        similarity = vectors @ vectors.T
        best = int(
            np.argmax(np.mean(similarity, axis=1) - 0.015 * np.abs(np.linspace(-1, 1, len(frames))))
        )
        first = best
    context = ""
    if (root / "flo/tokenizer.json").exists() and not data.get("skipContext"):
        model = Florence(root)
        context = model.caption(model.pixels(picture(frames[best]["file"])))
    return {
        "match": found,
        "anchor": round(anchor, 4),
        "votes": count,
        "sampleCount": len(frames),
        "poster": best,
        "first": first,
        "scene": context,
        "ambiguous": ambiguous,
        "score": round(float(high[best]), 4),
        "margin": round(float(gap[best]), 4),
        "frameVector": vec(vectors[best]),
        "samples": [
            {
                "at": f["at"],
                "ref": refs[int(order[i, 0])]["id"],
                "score": round(float(high[i]), 4),
                "margin": round(float(gap[i]), 4),
                "eligible": bool(mask[i]),
            }
            for i, f in enumerate(frames)
        ],
    }


if __name__ == "__main__":
    json.dump(decide(json.load(sys.stdin)), sys.stdout, separators=(",", ":"))
