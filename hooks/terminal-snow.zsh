# Terminal Snow: let the elves react when a command finishes.
# Add to ~/.zshrc:   source /path/to/terminal-snow/hooks/terminal-snow.zsh
# Only commands that ran at least TERMINAL_SNOW_MIN_SECONDS (default 3) count.
# Writes only inside your private $XDG_RUNTIME_DIR (a directory you own);
# without one it does nothing, and it never follows a symlink.
# Works under errexit and nounset.
autoload -Uz add-zsh-hook
typeset -g __tsnow_start=""
__tsnow_preexec() { __tsnow_start=$SECONDS; }
__tsnow_precmd() {
  local st=$? d="${XDG_RUNTIME_DIR-}" f min="${TERMINAL_SNOW_MIN_SECONDS-}" t="${EPOCHREALTIME-}" k=ok
  f="$d/terminal-snow-event"
  # Digits only: anything else inside (( )) would be evaluated as math, and
  # zsh math runs command substitutions in array subscripts.
  [[ -n $min && $min != *[^0-9]* && ${#min} -lt 10 ]] || min=3
  if [[ -n $__tsnow_start ]] && (( SECONDS - __tsnow_start >= min )) &&
     [[ $d == /* && -d $d && ! -L $d && -O $d && ! -L $f ]] &&
     { [[ ! -e $f ]] || [[ -f $f && -O $f ]]; }; then
    [[ $st == 0 ]] || k=fail
    # without zsh/datetime the line still needs a time first
    [[ -n $t ]] || t=$(date +%s.%N)
    # a failed write stays quiet and doesn't trip errexit
    { print -r -- "$t $k $((SECONDS - __tsnow_start))" >| "$f"; } 2>/dev/null || :
  fi
  __tsnow_start=""
}
zmodload zsh/datetime 2>/dev/null || :
add-zsh-hook preexec __tsnow_preexec
add-zsh-hook precmd __tsnow_precmd
