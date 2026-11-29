# Terminal Snow: let the elves react when a command finishes.
# Add to ~/.zshrc:   source /path/to/terminal-snow/hooks/terminal-snow.zsh
# Only commands that ran at least TERMINAL_SNOW_MIN_SECONDS (default 3) count.
autoload -Uz add-zsh-hook
typeset -g __tsnow_start=""
__tsnow_preexec() { __tsnow_start=$SECONDS }
__tsnow_precmd() {
  local st=$? f="${XDG_RUNTIME_DIR:-/tmp}/terminal-snow-event"
  if [[ -n $__tsnow_start ]] && (( SECONDS - __tsnow_start >= ${TERMINAL_SNOW_MIN_SECONDS:-3} )); then
    print -r -- "$EPOCHREALTIME $([[ $st -eq 0 ]] && echo ok || echo fail) $((SECONDS - __tsnow_start))" >| "$f" 2>/dev/null
  fi
  __tsnow_start=""
}
zmodload zsh/datetime 2>/dev/null
add-zsh-hook preexec __tsnow_preexec
add-zsh-hook precmd __tsnow_precmd
