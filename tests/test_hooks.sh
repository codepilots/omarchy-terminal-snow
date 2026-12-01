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
# bash, interactively: time spent in other prompt commands (here a 4 s one
# standing in for idling at the prompt) must not count as command time, and
# a DEBUG trap someone else installed must survive.
rt="$tmp/bash-i"; mkdir -m 700 "$rt"
cat > "$tmp/bashrc" <<EOF
trap '[ "\$BASH_COMMAND" = true ] && echo theirs >> "$tmp/trap.log"' DEBUG
source '$here/hooks/terminal-snow.bash'
PROMPT_COMMAND="\$PROMPT_COMMAND; sleep 4"
EOF
printf 'true\nexit\n' | XDG_RUNTIME_DIR="$rt" TERMINAL_SNOW_MIN_SECONDS=3 bash --rcfile "$tmp/bashrc" -i >/dev/null 2>&1
check bash-i '[ ! -e "$rt/terminal-snow-event" ]' "counts prompt/idle time as command time"
check bash-i '[ -s "$tmp/trap.log" ]' "replaces an existing DEBUG trap"
printf 'sleep 3\nexit\n' | XDG_RUNTIME_DIR="$rt" TERMINAL_SNOW_MIN_SECONDS=3 bash --rcfile "$tmp/bashrc" -i >/dev/null 2>&1
check bash-i 'grep -q " ok [34]$" "$rt/terminal-snow-event" 2>/dev/null' "misses a real 3 s command"
# a prompt theme set up after the hook (starship prepends its own prompt
# command) must not hide a failed command's exit status
if command -v starship >/dev/null; then
  rm -f "$rt/terminal-snow-event"
  printf 'source %s\neval "$(starship init bash)"\n' "$here/hooks/terminal-snow.bash" > "$tmp/bashrc2"
  printf 'sleep 3; false\nexit\n' | XDG_RUNTIME_DIR="$rt" bash --rcfile "$tmp/bashrc2" -i >/dev/null 2>&1
  check bash-i 'grep -q " fail [34]$" "$rt/terminal-snow-event" 2>/dev/null' "reports a failed command as ok when starship is set up after it"
fi
echo "ok bash interactive"

[ $fails -eq 0 ] && echo "hooks: $ran checks passed" || { echo "hooks: $fails of $ran checks failed"; exit 1; }
