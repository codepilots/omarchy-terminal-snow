# Terminal Snow: let the elves react when a command finishes.
# Add to ~/.config/fish/config.fish:   source /path/to/terminal-snow/hooks/terminal-snow.fish
# Only commands that ran at least TERMINAL_SNOW_MIN_SECONDS (default 3) count.
function __tsnow_postexec --on-event fish_postexec
    set -l st $status
    set -l min 3
    set -q TERMINAL_SNOW_MIN_SECONDS; and set min $TERMINAL_SNOW_MIN_SECONDS
    if test (math "$CMD_DURATION / 1000") -ge $min
        set -l dir /tmp
        set -q XDG_RUNTIME_DIR; and set dir $XDG_RUNTIME_DIR
        set -l kind fail
        test $st -eq 0; and set kind ok
        echo (date +%s.%N) $kind (math "round($CMD_DURATION / 1000)") > $dir/terminal-snow-event
    end
end
