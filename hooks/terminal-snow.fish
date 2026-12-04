# Terminal Snow: let the elves react when a command finishes.
# Add to ~/.config/fish/config.fish:   source /path/to/terminal-snow/hooks/terminal-snow.fish
# Only commands that ran at least TERMINAL_SNOW_MIN_SECONDS (default 3) count.
# Writes only inside your private $XDG_RUNTIME_DIR (a directory you own);
# without one it does nothing, and it never follows a symlink.
function __tsnow_postexec --on-event fish_postexec
    set -l st $status
    set -l min 3
    # a whole number of seconds, or the default
    set -q TERMINAL_SNOW_MIN_SECONDS
    and string match -qr '^[0-9]{1,9}$' -- "$TERMINAL_SNOW_MIN_SECONDS"
    and set min $TERMINAL_SNOW_MIN_SECONDS
    test (math "$CMD_DURATION / 1000") -ge $min; or return
    set -q XDG_RUNTIME_DIR; or return
    set -l d $XDG_RUNTIME_DIR
    string match -q -- '/*' $d; or return
    test -d $d; and not test -L $d; and test -O $d; or return
    set -l f $d/terminal-snow-event
    not test -L $f; or return
    if test -e $f
        test -f $f; and test -O $f; and test -w $f; or return
    end
    set -l kind fail
    test $st -eq 0; and set kind ok
    echo (date +%s.%N) $kind (math "round($CMD_DURATION / 1000)") > $f
end
