#!/usr/bin/env bash
# Run: bash tests/test_hooks.sh
# The shell hooks write only inside a private XDG_RUNTIME_DIR: never with it
# unset (no /tmp fallback), never through a symlink, never into a file or
# directory someone else owns. Shells that aren't installed are skipped.
set -u
here=$(cd "$(dirname "$0")/.." && pwd)
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
fails=0 ran=0

# run_hook <shell> <runtime dir or "-" for unset>: fire one "long command".
run_hook() {
  local sh=$1 dir=$2 env=(env -u XDG_RUNTIME_DIR)
  [ "$dir" != - ] && env+=(XDG_RUNTIME_DIR="$dir")
  case $sh in
    bash) "${env[@]}" bash --norc -c "source '$here/hooks/terminal-snow.bash'; __tsnow_start=\$((SECONDS-5)); false; __tsnow_precmd" ;;
    zsh)  "${env[@]}" zsh -f -c "source '$here/hooks/terminal-snow.zsh'; __tsnow_start=\$((SECONDS-5)); false; __tsnow_precmd" ;;
    fish) "${env[@]}" fish --no-config -c "source '$here/hooks/terminal-snow.fish'; set CMD_DURATION 5000; false; __tsnow_postexec" ;;
  esac
}
check() { ran=$((ran+1)); if eval "$2"; then :; else echo "FAIL [$1]: $3"; fails=$((fails+1)); fi; }

for sh in bash zsh fish; do
  command -v $sh >/dev/null || { echo "skip $sh (not installed)"; continue; }
  rt="$tmp/$sh-rt"; mkdir -m 700 "$rt"

  run_hook $sh "$rt"
  check $sh '[ -f "$rt/terminal-snow-event" ] && grep -q " fail 5$" "$rt/terminal-snow-event"' "writes the event in XDG_RUNTIME_DIR"

  victim="$tmp/$sh-victim"; echo keep > "$victim"
  rm -f "$rt/terminal-snow-event"; ln -s "$victim" "$rt/terminal-snow-event"
  run_hook $sh "$rt"
  check $sh '[ "$(cat "$victim")" = keep ]' "follows a symlinked event file"
  rm -f "$rt/terminal-snow-event"

  ln -s "$rt" "$tmp/$sh-link"
  run_hook $sh "$tmp/$sh-link"
  check $sh '[ ! -e "$rt/terminal-snow-event" ]' "writes through a symlinked runtime dir"

  run_hook $sh "relative-dir"
  check $sh '[ ! -e relative-dir/terminal-snow-event ]' "accepts a relative runtime dir"

  before=$(stat -c %.9Y /tmp/terminal-snow-event 2>/dev/null || echo none)
  (cd "$tmp" && run_hook $sh -)
  after=$(stat -c %.9Y /tmp/terminal-snow-event 2>/dev/null || echo none)
  check $sh '[ "$before" = "$after" ] && [ ! -e "$tmp/terminal-snow-event" ]' "falls back to a shared path when XDG_RUNTIME_DIR is unset"

  # A runtime dir owned by someone else (root's /) is refused.
  if [ "$(id -u)" != 0 ]; then
    run_hook $sh /
    check $sh '[ ! -e /terminal-snow-event ]' "writes into a directory it doesn't own"
  fi
  echo "ok $sh"
done
[ $fails -eq 0 ] && echo "hooks: $ran checks passed" || { echo "hooks: $fails of $ran checks failed"; exit 1; }
