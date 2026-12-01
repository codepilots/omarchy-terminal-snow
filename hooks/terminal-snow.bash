# Terminal Snow: let the elves react when a command finishes.
# Add to ~/.bashrc:   source /path/to/terminal-snow/hooks/terminal-snow.bash
# Only commands that ran at least TERMINAL_SNOW_MIN_SECONDS (default 3) count.
# Writes only inside your private $XDG_RUNTIME_DIR (a directory you own);
# without one it does nothing, and it never follows a symlink.
__tsnow_start=""
__tsnow_preexec() { [ -z "$__tsnow_start" ] && __tsnow_start=$SECONDS; }
__tsnow_precmd() {
  local st=$? d="$XDG_RUNTIME_DIR" f
  f="$d/terminal-snow-event"
  if [ -n "$__tsnow_start" ] && [ $((SECONDS - __tsnow_start)) -ge "${TERMINAL_SNOW_MIN_SECONDS:-3}" ] &&
     [ "${d#/}" != "$d" ] && [ -d "$d" ] && [ ! -L "$d" ] && [ -O "$d" ] &&
     [ ! -L "$f" ] && { [ ! -e "$f" ] || { [ -f "$f" ] && [ -O "$f" ]; }; }; then
    printf '%s %s %s\n' "$EPOCHREALTIME" "$([ $st -eq 0 ] && echo ok || echo fail)" "$((SECONDS - __tsnow_start))" > "$f" 2>/dev/null
  fi
  __tsnow_start=""
  return $st
}
trap '__tsnow_preexec' DEBUG
PROMPT_COMMAND="__tsnow_precmd${PROMPT_COMMAND:+; $PROMPT_COMMAND}"
