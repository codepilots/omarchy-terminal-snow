# Terminal Snow: let the elves react when a command finishes.
# Add to ~/.bashrc:   source /path/to/terminal-snow/hooks/terminal-snow.bash
# Only commands that ran at least TERMINAL_SNOW_MIN_SECONDS (default 3) count.
__tsnow_start=""
__tsnow_preexec() { [ -z "$__tsnow_start" ] && __tsnow_start=$SECONDS; }
__tsnow_precmd() {
  local st=$? f="${XDG_RUNTIME_DIR:-/tmp}/terminal-snow-event"
  if [ -n "$__tsnow_start" ] && [ $((SECONDS - __tsnow_start)) -ge "${TERMINAL_SNOW_MIN_SECONDS:-3}" ]; then
    printf '%s %s %s\n' "$EPOCHREALTIME" "$([ $st -eq 0 ] && echo ok || echo fail)" "$((SECONDS - __tsnow_start))" > "$f" 2>/dev/null
  fi
  __tsnow_start=""
  return $st
}
trap '__tsnow_preexec' DEBUG
PROMPT_COMMAND="__tsnow_precmd${PROMPT_COMMAND:+; $PROMPT_COMMAND}"
