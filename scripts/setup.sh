#!/usr/bin/env bash
# Optional. npm ci and npm start alone replay the pre-built collection.
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
command -v curl >/dev/null
node -e 'if (Number(process.versions.node.split(".")[0])<22) throw Error("Use Node 22.12 or newer")'
mkdir -p .runtime
PYTHON_BIN="python3"
if command -v python3.12 >/dev/null; then PYTHON_BIN="python3.12"; fi
if command -v uv >/dev/null; then
  test -x .runtime/venv/bin/python || uv venv --python 3.12 .runtime/venv
  install_package() { uv pip install --python .runtime/venv/bin/python "$@"; }
else
  test -x .runtime/venv/bin/python || "$PYTHON_BIN" -m venv .runtime/venv
  install_package() { .runtime/venv/bin/python -m pip install --disable-pip-version-check "$@"; }
fi
py=.runtime/venv/bin/python
install_package -r scripts/requirements.txt
if ! command -v ffmpeg >/dev/null && ! test -x .runtime/ffmpeg; then
  install_package imageio-ffmpeg==0.8.2
  ln -s "$("$py" -c 'import imageio_ffmpeg; print(imageio_ffmpeg.get_ffmpeg_exe())')" .runtime/ffmpeg
fi
"$py" scripts/models.py "$@"
"$py" -c 'import numpy, onnxruntime, PIL, tokenizers'
if test -x .runtime/ffmpeg; then .runtime/ffmpeg -version | head -1; else ffmpeg -version | head -1; fi
echo "Local inference ready. Start the app with npm start."

