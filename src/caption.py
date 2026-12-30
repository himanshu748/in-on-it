"""Small on-device caption engine. One frame at a time, no remote image calls."""

from pathlib import Path
import os, sys
import numpy as np
from PIL import Image
import onnxruntime as ort
from tokenizers import Tokenizer


def engine(path):
    opt = ort.SessionOptions()
    opt.intra_op_num_threads = int(os.environ.get("ORT_THREADS", "3"))
    opt.inter_op_num_threads = 1
    opt.log_severity_level = 3
    return ort.InferenceSession(str(path), opt, providers=["CPUExecutionProvider"])


class Florence:
    def __init__(self, root):
        p = Path(root) / "flo"
        self.token = Tokenizer.from_file(str(p / "tokenizer.json"))
        self.vision, self.embedding, self.text, self.generate = [
            engine(p / (key + "_quantized.onnx"))
            for key in ["vision_encoder", "embed_tokens", "encoder_model", "decoder_model_merged"]
        ]

    def embed(self, ids):
        return self.embedding.run(None, {"input_ids": np.array([ids], np.int64)})[0]

    def pixels(self, image):
        image = image.convert("RGB").resize((768, 768), Image.Resampling.BICUBIC)
        f = (np.asarray(image) / 255.0 - [0.485, 0.456, 0.406]) / [0.229, 0.224, 0.225]
        return self.vision.run(None, {"pixel_values": f.astype(np.float32).transpose(2, 0, 1)[None]})[0]

    def caption(self, vision, prompt="What does the image describe?", limit=40):
        prefix = self.embed(self.token.encode(prompt).ids)
        content = np.concatenate([vision, prefix], axis=1)
        mask = np.ones(content.shape[:2], dtype=np.int64)
        context = self.text.run(None, {"inputs_embeds": content, "attention_mask": mask})[0]
        keyvals = {
            v.name: np.empty((1, 12, 0, 64), np.float32)
            for v in self.generate.get_inputs()
            if v.name.startswith("past_key_values")
        }
        names = [v.name.replace("present.", "past_key_values.") for v in self.generate.get_outputs()[1:]]
        ids = [2]
        for j in range(limit):
            y = self.generate.run(
                None,
                {
                    "encoder_attention_mask": mask,
                    "encoder_hidden_states": context,
                    "inputs_embeds": self.embed(ids[-1:]),
                    "use_cache_branch": np.array([j > 0], np.bool_),
                    **keyvals,
                },
            )
            for name, val in zip(names, y[1:]):
                if j == 0 or ".decoder." in name:
                    keyvals[name] = val
            logits = y[0][0, -1]
            for i in range(1, len(ids) - 2):
                if ids[i : i + 2] == ids[-2:]:
                    logits[ids[i + 2]] = -np.inf
            nxt = 0 if j == 0 else int(logits.argmax())
            if nxt == 2:
                break
            ids.append(nxt)
        return self.token.decode(ids[1:], skip_special_tokens=True).strip()


if __name__ == "__main__":
    model = Florence(sys.argv[1])
    for p in sys.argv[2:]:
        with Image.open(p) as im:
            features = model.pixels(im)
        print(
            p,
            model.caption(features),
            model.caption(features, "Describe in detail what is shown in the image."),
            flush=True,
        )
