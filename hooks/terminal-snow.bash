# Terminal Snow: let the elves react when a command finishes.
# Add to ~/.bashrc:   source /path/to/terminal-snow/hooks/terminal-snow.bash
# Only commands that ran at least TERMINAL_SNOW_MIN_SECONDS (default 3) count.
# Writes only inside your private $XDG_RUNTIME_DIR (a directory you own);
# without one it does nothing, and it never follows a symlink.
# The start time is taken in PS0 (expanded once when a command line is
# submitted), not a DEBUG trap: a trap would also fire for other prompt
# commands, counting time idle at the prompt, and would replace any DEBUG
# trap another tool (e.g. a prompt theme) installed. Needs bash 4.4+.
__tsnow_start=""
__tsnow_z=""
__tsnow_precmd() {
  local st=$? d="$XDG_RUNTIME_DIR" f
  f="$d/terminal-snow-event"
  if [ -n "$__tsnow_start" ] && [ $((SECONDS - __tsnow_start)) -ge "${TERMINAL_SNOW_MIN_SECONDS:-3}" ] &&
     [ "${d#/}" != "$d" ] && [ -d "$d" ] && [ ! -L "$d" ] && [ -O "$d" ] &&
     [ ! -L "$f" ] && { [ ! -e "$f" ] || { [ -f "$f" ] && [ -O "$f" ]; }; }; then
    printf '%s %s %s\n' "$EPOCHREALTIME" "$([ $st -eq 0 ] && echo ok || echo fail)" "$((SECONDS - __tsnow_start))" > "$f" 2>/dev/null
  fi
  __tsnow_start=""
  # It must run first to see the command's exit status. A prompt theme set
  # up after this file (starship, for one) puts its own hook in front, so
  # move this one back to the front for the next prompt.
  case "$PROMPT_COMMAND" in
    __tsnow_precmd*) ;;
    *) local pc="${PROMPT_COMMAND//__tsnow_precmd; /}"; pc="${pc//__tsnow_precmd;/}"
       PROMPT_COMMAND="__tsnow_precmd; ${pc//__tsnow_precmd/:}" ;;
  esac
  return $st
}
# Sourcing it again (e.g. `source ~/.bashrc`) doesn't add it twice.
case "${PS0-}" in *__tsnow_z*) ;; *) PS0="${PS0-}"'${__tsnow_z:$((__tsnow_start=SECONDS)):0}' ;; esac
case "${PROMPT_COMMAND-}" in *__tsnow_precmd*) ;; *) PROMPT_COMMAND="__tsnow_precmd${PROMPT_COMMAND:+; $PROMPT_COMMAND}" ;; esac
