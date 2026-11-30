#!/usr/bin/env bash
# Usage: HOST=http://IP:3010 PASS=crove-admin ./scripts/flip-videos.sh
set -euo pipefail
export PATH="/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin:$PATH"

HOST="${HOST:?HOST gerekli, ornek: http://x.x.x.x:3010}"
PASS="${PASS:-crove-admin}"
WORKDIR="${TMPDIR:-/tmp}/crove-flip-$$"
mkdir -p "$WORKDIR"
cd "$WORKDIR"
COOKIE="$WORKDIR/cookies.txt"

command -v ffmpeg >/dev/null || { echo "ffmpeg yok"; exit 1; }

curl -sS -m 30 -c "$COOKIE" -X POST "$HOST/api/auth" \
  -H 'Content-Type: application/json' \
  -d "{\"password\":\"$PASS\"}" >/dev/null

flip_screen() {
  local screen="$1"
  local playlist
  playlist=$(curl -sS -m 30 -b "$COOKIE" "$HOST/api/playlist?all=1&screen=$screen")
  echo "Screen $screen playlist alındı"

  HOST="$HOST" COOKIE="$COOKIE" SCREEN="$screen" WORKDIR="$WORKDIR" PLAYLIST="$playlist" python3 - <<'PY'
import json, os, subprocess

host = os.environ["HOST"]
cookie = os.environ["COOKIE"]
screen = os.environ["SCREEN"]
workdir = os.environ["WORKDIR"]
playlist = json.loads(os.environ["PLAYLIST"])

items = list(playlist.get("items") or [])
for item in items:
    vid = item["id"]
    name = item.get("originalName") or f"{vid}.mp4"
    src = os.path.join(workdir, f"src-{vid}.mp4")
    out = os.path.join(workdir, f"flip-{vid}.mp4")
    print(f"download {name}")
    subprocess.check_call([
        "curl", "-sS", "-m", "180", "-b", cookie, "-o", src,
        f"{host}/api/media/{vid}",
    ])
    print(f"ffmpeg flip {name}")
    subprocess.check_call([
        "ffmpeg", "-y", "-i", src,
        "-vf", "hflip,vflip",
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "20",
        "-c:a", "aac", "-movflags", "+faststart",
        out,
    ])
    print(f"upload flipped {name}")
    created = subprocess.check_output([
        "curl", "-sS", "-m", "180", "-b", cookie,
        "-F", f"file=@{out};filename={name};type=video/mp4",
        "-F", f"screen={screen}",
        f"{host}/api/videos",
    ], text=True)
    print(created)
    print(f"delete old {vid}")
    subprocess.check_call([
        "curl", "-sS", "-m", "60", "-b", cookie, "-X", "DELETE",
        f"{host}/api/videos?id={vid}&screen={screen}",
    ])

pl = json.loads(subprocess.check_output([
    "curl", "-sS", "-m", "30", "-b", cookie,
    f"{host}/api/playlist?all=1&screen={screen}",
], text=True))
payload = {
    "screen": screen,
    "mountRotation": 0,
    "items": [
        {"id": i["id"], "rotation": 0, "enabled": True, "order": idx}
        for idx, i in enumerate(pl.get("items") or [])
    ],
}
subprocess.check_call([
    "curl", "-sS", "-m", "30", "-b", cookie, "-X", "PATCH",
    f"{host}/api/playlist",
    "-H", "Content-Type: application/json",
    "-d", json.dumps(payload),
])
print(f"screen {screen} done mount=0")
PY
}

flip_screen 1
flip_screen 2

echo "FINAL"
curl -sS -m 20 -b "$COOKIE" "$HOST/api/playlist?screen=1"; echo
curl -sS -m 20 -b "$COOKIE" "$HOST/api/playlist?screen=2"; echo
