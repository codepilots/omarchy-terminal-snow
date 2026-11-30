#!/bin/sh
# Copyright (c) 2026 Autumn Thomson
# SPDX-License-Identifier: MIT
#
# Fetch the Terminal Snow Village album (12 songs with cover art, lyrics and
# liner notes, about 66 MB) into
# ${XDG_DATA_HOME:-~/.local/share}/terminal-snow/album, checking every file
# against the SHA-256 in album.json next to this script. Nothing is played or
# installed anywhere else. Run it again to resume or repair; files that
# already match are kept.
#
#   album/get-album.sh            download from the GitHub release in album.json
#   album/get-album.sh --from DIR copy from a local folder of the MP3s instead
#   album/get-album.sh --remove   delete the downloaded album
set -eu

here=$(cd "$(dirname "$0")" && pwd)
list="$here/album.json"
dest="${XDG_DATA_HOME:-$HOME/.local/share}/terminal-snow/album"
from=""

case "${1:-}" in
  --from) from="${2:?--from needs a folder}" ;;
  --remove) rm -rf -- "$dest"; echo "removed $dest"; exit 0 ;;
  "") ;;
  *) echo "usage: $0 [--from DIR | --remove]" >&2; exit 2 ;;
esac

command -v jq >/dev/null || { echo "get-album: needs jq" >&2; exit 1; }
command -v sha256sum >/dev/null || { echo "get-album: needs sha256sum" >&2; exit 1; }
[ -n "$from" ] || command -v curl >/dev/null || { echo "get-album: needs curl" >&2; exit 1; }

base=$(jq -r '.base' "$list")
case "$base" in https://github.com/*) ;; *) echo "get-album: unexpected download base: $base" >&2; exit 1 ;; esac

mkdir -p "$dest"
# album.json goes in last, so the overlay only sees a complete album.
rm -f "$dest/album.json"

# Every file: the songs, then the booklet (cover, notes, lyrics, art).
files=$(jq -r '(.tracks + (.extras // []))[] | "\(.file) \(.sha256)"' "$list")
n=$(printf '%s\n' "$files" | wc -l)
i=0
printf '%s\n' "$files" | while read -r file sum; do
  i=$((i + 1))
  case "$file" in
    [0-9][0-9]-*.mp3|[0-9][0-9]-*.jpg|cover.jpg|booklet.html|NOTES.md|LYRICS.md) ;;
    *) echo "get-album: bad file name: $file" >&2; exit 1 ;;
  esac
  case "$file" in */*|*..*) echo "get-album: bad file name: $file" >&2; exit 1 ;; esac
  out="$dest/$file"
  if [ -f "$out" ] && echo "$sum  $out" | sha256sum -c --status; then
    echo "[$i/$n] $file: already here"
    continue
  fi
  echo "[$i/$n] $file"
  if [ -n "$from" ]; then
    cp -- "$from/$file" "$out.part"
  else
    curl -fL --proto '=https' --retry 3 --progress-bar -o "$out.part" "$base/$file"
  fi
  if ! echo "$sum  $out.part" | sha256sum -c --status; then
    rm -f "$out.part"
    echo "get-album: $file does not match its checksum" >&2
    exit 1
  fi
  mv -f "$out.part" "$out"
done || exit 1

cp "$list" "$dest/album.json.part" && mv -f "$dest/album.json.part" "$dest/album.json"
echo "album ready in $dest"
