"""Small local search encoder. Input and output are JSON, one invocation per batch."""

import json, os, sys
from pathlib import Path
import numpy as np
from tokenizers import Tokenizer
from caption import engine


def vectors(items):
    model = Path(os.environ["MODEL_HOME"]) / "e5"
    tokenizer = Tokenizer.from_file(str(model / "tokenizer.json"))
    tokenizer.enable_padding(pad_id=1, pad_token="<pad>")
    tokenizer.enable_truncation(max_length=256)
    graph = engine(model / "model_quantized.onnx")
    for start in range(0, len(items), 8):
        batch = tokenizer.encode_batch(items[start : start + 8])
        ids = np.array([item.ids for item in batch], dtype=np.int64)
        mask = np.array([item.attention_mask for item in batch], dtype=np.int64)
        output = graph.run(
            None, {"input_ids": ids, "attention_mask": mask, "token_type_ids": np.zeros_like(ids)}
        )[0]
        pool = (output * mask[:, :, None]).sum(1) / mask.sum(1)[:, None]
        norm = pool / np.linalg.norm(pool, axis=1, keepdims=True)
        # The image and text namespaces are disjoint. Zero padding preserves cosine.
        yield from np.pad(norm, ((0, 0), (0, 512 - norm.shape[1]))).round(7).tolist()


if __name__ == "__main__":
    json.dump(list(vectors(json.load(sys.stdin))), sys.stdout, separators=(",", ":"))
