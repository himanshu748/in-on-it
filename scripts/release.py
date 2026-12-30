"""Bundle only the redistributable demo, authored assets and documentation.

Never package a running data directory. Every entry is a regular, non-hidden
file beneath a known source directory or a specifically named manifest.
"""

from pathlib import Path
from argparse import ArgumentParser
import hashlib, re, zipfile, tarfile, json

root = Path(__file__).resolve().parents[1]
names = ("package.json", "package-lock.json", "README.md", ".env.example", ".gitignore")
allowed = {
    "src": {".mjs", ".py"},
    "tests": {".mjs", ".tsv"},
    "scripts": {".mjs", ".py", ".sh", ".json", ".txt"},
    "public": {".html", ".js", ".css", ".svg", ".woff2", ".txt"},
    "docs": {".md", ".json", ".png", ".jpg"},
    "art": {".py", ".md"},
    "kits": {".mp4", ".vtt", ".txt", ".wav", ".jpg", ".json"},
}


def entries():
    for name in names:
        yield root / name
    for folder, ext in allowed.items():
        for f in sorted((root / folder).rglob("*")):
            parts = f.relative_to(root).parts
            if any(v.startswith(".") or v in ["__pycache__", "node_modules", "render"] for v in parts):
                continue
            if f.is_symlink():
                raise ValueError("No links: " + f.name)
            if not f.is_file():
                continue
            if f.suffix.lower() in ext or f.name == "LICENSE":
                if folder == "kits" and parts[1] not in ("party", "teach"):
                    raise ValueError("Unknown kit")
                yield f


def check(f):
    assert f.is_file() and not f.is_symlink()
    if f.suffix in (".wav", ".m4a", ".jpg", ".png", ".woff2", ".mp4"):
        return
    data = f.read_text()
    checks = [
        r"/[U]sers/[^/]+/",
        r"(?i)sk_(?:live|test)_[a-z0-9]{10,}",
        r"(?i)(?:user|org|client|environment)_[a-z0-9]{20,}",
        r'(?i)(?:access_token|authorization|api_key|cookie_password)\s*[:=]\s*["\x27]?[a-z0-9._+/=-]{24,}',
        r"-----BEGIN [A-Z ]*PRIVATE KEY-----",
    ]
    if any(re.search(s, data) for s in checks):
        raise ValueError("Unexpected local content in " + str(f.relative_to(root)))
    if f.suffix == ".json":
        json.loads(data)


def site_entries():
    """Only include referenced, content-addressed media and the opening HTML."""
    directory = root / "dist/site"
    index = directory / "index.html"
    if any(p.is_symlink() for p in (directory.parent, directory, directory / "assets", index)):
        raise ValueError("A web build must contain regular files")
    match = re.search(
        r'<script type="application/json" id="fictional">(.*?)</script>', index.read_text(), re.S
    )
    if not match:
        raise ValueError("Run npm run build:site before packaging")
    data = json.loads(match.group(1))
    if not data.get("web") or not data.get("files"):
        raise ValueError("Missing web assets")
    yield index
    for name in sorted(set(data["files"].values())):
        if not re.fullmatch(r"assets/[0-9a-f]{24}\.(jpg|mp4|m4a|wav|vtt|txt)", name):
            raise ValueError("Unknown asset")
        f = directory / name
        if f.is_symlink() or f.stem != hashlib.sha256(f.read_bytes()).hexdigest()[:24]:
            raise ValueError("Media changed, rebuild the site")
        yield f


if __name__ == "__main__":
    cli = ArgumentParser()
    cli.add_argument("path", type=Path)
    mode = cli.add_mutually_exclusive_group()
    mode.add_argument("--sprite", action="store_true")
    mode.add_argument("--site", action="store_true")
    args = cli.parse_args()
    paths = list(site_entries() if args.site else entries())
    out = args.path.resolve()
    out.parent.mkdir(parents=True, exist_ok=True)
    for f in paths:
        check(f)
    if args.sprite:
        with tarfile.open(out, "w:gz", compresslevel=3) as z:
            for f in paths:
                info = z.gettarinfo(str(f), arcname=str(f.relative_to(root)))
                info.uid = info.gid = 0
                info.uname = info.gname = ""
                info.mode = 0o755 if f.suffix == ".sh" else 0o644
                with f.open("rb") as data:
                    z.addfile(info, data)
    else:
        def member(f):
            if args.site:
                return f.relative_to(root / "dist/site").as_posix()
            return "In-On-It/" + f.relative_to(root).as_posix()

        with zipfile.ZipFile(out, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=4) as z:
            for f in paths:
                z.write(f, member(f))
        with zipfile.ZipFile(out) as z:
            assert z.testzip() is None and len(z.namelist()) == len(paths)
            for f in paths:
                assert z.read(member(f)) == f.read_bytes()
    print(
        len(paths),
        "files",
        out.stat().st_size,
        "bytes",
        "SHA256",
        hashlib.sha256(out.read_bytes()).hexdigest(),
    )
