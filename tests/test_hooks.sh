#!/usr/bin/env bash
# Run: bash tests/test_hooks.sh
# The shell hooks write only inside a private XDG_RUNTIME_DIR: never with it
# unset (no /tmp fallback), never through a symlink, never into a file or
# directory someone else owns. Shells that aren't installed are skipped.
set -u
here=$(cd "$(dirname "$0")/.." && pwd)
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
fails=0 ran=0

# run_hook <shell> <runtime dir or "-" for unset> [seconds] [setup]: fire one
# failed "long command" of <seconds> (default 5); <setup> runs after sourcing.
run_hook() {
  local sh=$1 dir=$2 s=${3:-5} setup=${4:-true} env=(env -u XDG_RUNTIME_DIR)
  [ "$dir" != - ] && env+=(XDG_RUNTIME_DIR="$dir")
  case $sh in
    bash) "${env[@]}" bash --norc -c "source '$here/hooks/terminal-snow.bash'; $setup; __tsnow_start=\$((SECONDS-$s)); false; __tsnow_precmd" ;;
    zsh)  "${env[@]}" zsh -f -c "source '$here/hooks/terminal-snow.zsh'; $setup; __tsnow_start=\$((SECONDS-$s)); false; __tsnow_precmd" ;;
    fish) "${env[@]}" fish --no-config -c "source '$here/hooks/terminal-snow.fish'; $setup; set CMD_DURATION ${s}000; false; __tsnow_postexec" ;;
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

  # A minimum that isn't a whole number falls back to the default (3 s),
  # quietly, and is never evaluated as code (zsh math runs $(...) in an array
  # subscript).
  for min in abc '1+' "path[\$(touch '$tmp/pwned-$sh')]"; do
    rm -f "$rt/terminal-snow-event"
    TERMINAL_SNOW_MIN_SECONDS=$min run_hook $sh "$rt" 5 2>"$tmp/err"
    check $sh '[ ! -s "$tmp/err" ] && grep -q " fail 5$" "$rt/terminal-snow-event" 2>/dev/null' "TERMINAL_SNOW_MIN_SECONDS=$min: errors or skips a 5 s command"
    rm -f "$rt/terminal-snow-event"
    TERMINAL_SNOW_MIN_SECONDS=$min run_hook $sh "$rt" 2 2>"$tmp/err"
    check $sh '[ ! -s "$tmp/err" ] && [ ! -e "$rt/terminal-snow-event" ]' "TERMINAL_SNOW_MIN_SECONDS=$min: errors or counts a 2 s command"
  done
  check $sh '[ ! -e "$tmp/pwned-$sh" ]' "evaluates TERMINAL_SNOW_MIN_SECONDS as code"

  # Strict or unusual settings: no errors, and the event still has three
  # fields with a timestamp first (the overlay reads the second one).
  case $sh in
    bash) setups=('set -u' 'IFS=1') ;;
    zsh)  setups=('setopt nounset' 'IFS=1' 'zmodload -u zsh/datetime' 'zmodload -u zsh/datetime; setopt nounset') ;;
    fish) setups=() ;;
  esac
  for setup in "${setups[@]}"; do
    rm -f "$rt/terminal-snow-event"
    run_hook $sh "$rt" 11 "$setup" 2>"$tmp/err"
    check $sh '[ ! -s "$tmp/err" ] && awk '"'"'NF == 3 && $1 ~ /^[0-9]+(\.[0-9]+)?$/ && $2 == "fail" && $3 == 11 { ok = 1 } END { exit !ok }'"'"' "$rt/terminal-snow-event" 2>/dev/null' "'$setup': errors or writes a malformed event"
    run_hook $sh - 11 "$setup" 2>"$tmp/err"
    check $sh '[ ! -s "$tmp/err" ]' "'$setup': errors with XDG_RUNTIME_DIR unset"
  done
  echo "ok $sh"
done
# bash hands the command's status on to later prompt commands
st=$(bash --norc -c "source '$here/hooks/terminal-snow.bash'; false; __tsnow_precmd; echo \$?" 2>&1)
check bash '[ "$st" = 1 ]' "hides the exit status from later prompt commands"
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
# Strict or unusual settings must not break the prompt or close the terminal.
# bash_i <rc> <input>: run an interactive bash with that rc file, print output.
bash_i() { printf '%s\n' "$1" > "$tmp/bashrc3"; printf '%b' "$2" | bash --rcfile "$tmp/bashrc3" -i 2>&1; }
hook="source '$here/hooks/terminal-snow.bash'"
out=$(XDG_RUNTIME_DIR="$rt" bash_i "$hook
set -e" '[ -f /nonexistent ] && echo x\necho ALIVE\nexit\n')
check bash-i '[[ $out == *ALIVE* ]]' "set -e: a false test (prompt command status) closes the shell"
out=$(unset XDG_RUNTIME_DIR; bash_i "$hook
PROMPT_COMMAND=\"\$PROMPT_COMMAND; echo TSNOW-MARK\"
set -u" 'true\nexit\n')
check bash-i '[[ $out != *unbound* ]] && [ "$(grep -c TSNOW-MARK <<<"$out")" -ge 2 ]' "set -u: errors and stops later prompt commands"
rm -f "$rt/terminal-snow-event"
out=$(XDG_RUNTIME_DIR="$rt" TERMINAL_SNOW_MIN_SECONDS=0 bash_i "$hook
set -u" 'true\nexit\n')
check bash-i '[[ $out != *unbound* ]] && grep -q " ok 0$" "$rt/terminal-snow-event" 2>/dev/null' "set -u: errors or writes no event"
out=$(XDG_RUNTIME_DIR="$rt" bash_i "shopt -u promptvars
$hook" 'true\nexit\n')
check bash-i '[[ $out != *__tsnow* ]]' "promptvars off before sourcing: prints PS0 literally"
out=$(XDG_RUNTIME_DIR="$rt" bash_i "$hook" 'shopt -u promptvars\ntrue\nexit\n')
check bash-i '[[ $out != *__tsnow* ]]' "promptvars off after sourcing: prints PS0 literally"
out=$(XDG_RUNTIME_DIR="$rt" bash_i "unset PS0
shopt -u promptvars
$hook
PROMPT_COMMAND=\"\$PROMPT_COMMAND; echo TSNOW-MARK\"
set -u" 'true\nexit\n')
check bash-i '[[ $out != *unbound* ]] && [ "$(grep -c TSNOW-MARK <<<"$out")" -ge 2 ]' "set -u, promptvars off, PS0 unset: errors and stops later prompt commands"
# A write that fails (read-only event file) must not close the shell or print.
: > "$rt/terminal-snow-event"; chmod 400 "$rt/terminal-snow-event"
out=$(XDG_RUNTIME_DIR="$rt" TERMINAL_SNOW_MIN_SECONDS=0 bash_i "$hook
set -e" 'sleep 0\necho ALIVE1\nsleep 0\necho ALIVE2\nexit\n')
check bash-i '[[ $out == *ALIVE2* && $out != *"Permission denied"* ]]' "set -e: a failed event write closes the shell or prints an error"
chmod 600 "$rt/terminal-snow-event"; rm -f "$rt/terminal-snow-event"
echo "ok bash interactive"

# zsh, interactively: errexit and nounset must not break the prompt either.
if command -v zsh >/dev/null; then
  mkdir "$tmp/zdot"
  zsh_i() { printf '%s\n' "$1" > "$tmp/zdot/.zshrc"; printf '%b' "$2" | ZDOTDIR="$tmp/zdot" zsh -i 2>&1; }
  zhook="source '$here/hooks/terminal-snow.zsh'"
  out=$(XDG_RUNTIME_DIR="$rt" zsh_i "$zhook
setopt errexit" '[[ -f /nonexistent ]] && echo x\necho ALIVE\nexit\n')
  check zsh-i '[[ $out == *ALIVE* ]]' "errexit: a false test closes the shell"
  out=$(unset XDG_RUNTIME_DIR; zsh_i "$zhook
tsnow_mark() { echo TSNOW-MARK }
precmd_functions+=(tsnow_mark)
setopt nounset" 'true\nexit\n')
  check zsh-i '[[ $out != *"parameter not set"* ]] && [ "$(grep -c TSNOW-MARK <<<"$out")" -ge 2 ]' "nounset: errors or stops later precmd hooks"
  : > "$rt/terminal-snow-event"; chmod 400 "$rt/terminal-snow-event"
  out=$(XDG_RUNTIME_DIR="$rt" TERMINAL_SNOW_MIN_SECONDS=0 zsh_i "$zhook
setopt errexit" 'sleep 0\necho ALIVE1\nsleep 0\necho ALIVE2\nexit\n')
  check zsh-i '[[ $out == *ALIVE2* && $out != *"permission denied"* ]]' "errexit: a failed event write closes the shell or prints an error"
  chmod 600 "$rt/terminal-snow-event"; rm -f "$rt/terminal-snow-event"
  echo "ok zsh interactive"
fi

[ $fails -eq 0 ] && echo "hooks: $ran checks passed" || { echo "hooks: $fails of $ran checks failed"; exit 1; }
