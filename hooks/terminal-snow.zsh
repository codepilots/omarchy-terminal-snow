# Terminal Snow: let the elves react when a command finishes.
# Add to ~/.zshrc:   source /path/to/terminal-snow/hooks/terminal-snow.zsh
# Only commands that ran at least TERMINAL_SNOW_MIN_SECONDS (default 3) count.
# Writes only inside your private $XDG_RUNTIME_DIR (a directory you own);
# without one it does nothing, and it never follows a symlink.
autoload -Uz add-zsh-hook
typeset -g __tsnow_start=""
__tsnow_preexec() { __tsnow_start=$SECONDS }
__tsnow_precmd() {
  local st=$? d="$XDG_RUNTIME_DIR" f
  f="$d/terminal-snow-event"
  if [[ -n $__tsnow_start ]] && (( SECONDS - __tsnow_start >= ${TERMINAL_SNOW_MIN_SECONDS:-3} )) &&
     [[ $d == /* && -d $d && ! -L $d && -O $d && ! -L $f ]] &&
     { [[ ! -e $f ]] || [[ -f $f && -O $f ]] }; then
    print -r -- "$EPOCHREALTIME $([[ $st -eq 0 ]] && echo ok || echo fail) $((SECONDS - __tsnow_start))" >| "$f" 2>/dev/null
  fi
  __tsnow_start=""
}
zmodload zsh/datetime 2>/dev/null
add-zsh-hook preexec __tsnow_preexec
add-zsh-hook precmd __tsnow_precmd
