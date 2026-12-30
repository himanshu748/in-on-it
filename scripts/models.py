"""Download pinned public inference weights into MODEL_HOME with SHA256 checks."""

import hashlib, json, os, sys, subprocess
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor

base = Path(__file__).resolve().parent
root = Path(os.environ.get("MODEL_HOME", base.parent / ".runtime/models"))
manifest = json.loads((base / "models.json").read_text())


def fetch(name):
    item = manifest[name]
    path = root / name
    path.parent.mkdir(exist_ok=True, parents=True)

    def valid(p):
        if p.is_file() and p.stat().st_size == item["bytes"]:
            with p.open("rb") as f:
                return hashlib.file_digest(f, "sha256").hexdigest() == item["sha256"]
        return False

    if valid(path):
        return
    tmp = path.with_name(path.name + ".part")
    for suffix in ["?download=true", "", "?download=1"]:
        status = subprocess.run(
            [
                "curl",
                "--proto",
                "=https",
                "--proto-redir",
                "=https",
                "-fsSL",
                "--max-time",
                "300",
                "--connect-timeout",
                "15",
                "-o",
                str(tmp),
                item["url"] + suffix,
            ]
        )
        if status.returncode == 0 and valid(tmp):
            tmp.replace(path)
            print("Verified", name, flush=True)
            return
    tmp.unlink(missing_ok=True)
    raise RuntimeError("Unavailable or failed verification: " + name)


if __name__ == "__main__":
    with ThreadPoolExecutor(max_workers=3) as pool:
        list(
            pool.map(
                fetch, [k for k in manifest if "--compact" not in sys.argv or not k.startswith("flo/")]
            )
        )
    print("Model verification complete")
