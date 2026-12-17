#!/usr/bin/env bash
# Unduh ulang binary yt-dlp terbaru ke folder bin/
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p bin
curl -L --fail --progress-bar https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux -o bin/yt-dlp
chmod +x bin/yt-dlp
./bin/yt-dlp --version
