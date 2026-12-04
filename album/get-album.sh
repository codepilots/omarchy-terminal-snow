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
# A relative XDG_DATA_HOME is ignored, as the spec says (and as the service does).
case "${XDG_DATA_HOME-}" in /*) data=$XDG_DATA_HOME ;; *) data=$HOME/.local/share ;; esac
dest="$data/terminal-snow/album"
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
files=$(jq -r '(.tracks + (.extras // []))[] | "\(.file) \(.sha256) \(.bytes)"' "$list")
n=$(printf '%s\n' "$files" | wc -l)
i=0
# Fetch every file in a subshell; its EXIT trap stops curl and deletes a
# partial file however it ends: a failed or bad download, or a stop.
fetch_all() {
  part="" cpid=""
  trap '[ -n "$cpid" ] && kill "$cpid" 2>/dev/null; [ -n "$part" ] && rm -f -- "$part"' EXIT
  trap 'exit 1' INT TERM HUP
  while read -r file sum bytes; do
    i=$((i + 1))
    case "$file" in
      [0-9][0-9]-*.mp3|[0-9][0-9]-*.jpg|cover.jpg|booklet.html|NOTES.md|LYRICS.md) ;;
      *) echo "get-album: bad file name: $file" >&2; exit 1 ;;
    esac
    case "$file" in */*|*..*) echo "get-album: bad file name: $file" >&2; exit 1 ;; esac
    # Each file's exact size is in album.json: anything bigger is cut off
    # mid-transfer, so a tampered or redirected download can't fill the disk.
    case "$bytes" in ''|*[!0-9]*) echo "get-album: bad size for $file" >&2; exit 1 ;; esac
    [ "$bytes" -gt 0 ] && [ "$bytes" -le 52428800 ] || { echo "get-album: bad size for $file" >&2; exit 1; }
    out="$dest/$file"
    if [ -f "$out" ] && echo "$sum  $out" | sha256sum -c --status; then
      echo "[$i/$n] $file: already here"
      continue
    fi
    echo "[$i/$n] $file"
    part="$out.part"
    if [ -n "$from" ]; then
      [ -f "$from/$file" ] || { echo "get-album: $file is missing from $from" >&2; exit 1; }
      [ "$(wc -c < "$from/$file")" -eq "$bytes" ] || { echo "get-album: $file is the wrong size" >&2; exit 1; }
      cp -- "$from/$file" "$part"
    else
      # https only (redirects too), give up on a stalled or crawling link, and
      # stop at the expected size even when the server sends no length.
      # (in the background and waited for, so a stop reaches it at once)
      curl -fL --proto '=https' --proto-redir '=https' --tlsv1.2 --max-redirs 5 --retry 3 \
        --connect-timeout 20 --speed-limit 2048 --speed-time 60 --max-time 1800 --retry-max-time 1800 \
        --max-filesize "$bytes" --progress-bar -o "$part" "$base/$file" &
      cpid=$!
      wait "$cpid" || { cpid=""; echo "get-album: couldn't download $file" >&2; exit 1; }
      cpid=""
    fi
    if [ "$(wc -c < "$part")" -ne "$bytes" ] || ! echo "$sum  $part" | sha256sum -c --status; then
      echo "get-album: $file does not match album.json (size or SHA-256)" >&2
      exit 1
    fi
    mv -f "$part" "$out" || exit 1
    part=""
  done
}
# Waiting on a background job lets a stop (the panel's cancel, Ctrl-C, the
# shell going away) reach this shell at once and pass it on as TERM (the job
# may ignore INT, as background jobs in a POSIX sh do). The trap goes first,
# so a stop can't slip in before the job is known.
job=""
trap '[ -n "$job" ] && kill -TERM "$job" 2>/dev/null && wait "$job" 2>/dev/null; exit 1' TERM INT HUP
printf '%s\n' "$files" | ( fetch_all ) &
job=$!
wait "$job" || exit 1
trap - TERM INT HUP

cp "$list" "$dest/album.json.part" && mv -f "$dest/album.json.part" "$dest/album.json"
echo "album ready in $dest"
