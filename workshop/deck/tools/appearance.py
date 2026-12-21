"""The owner's desktop appearance for every command: one small file that every bin/<command> reads.

kaname carries the theme and "Drawn in ink" to a command's web page in its address (KAN-DEC-049, 060).
A desktop window has no address, so the command deck carries the same two choices in the environment:

  COMMAND_APPEARANCE  nightfall | impact | redline, or unset for the command's own look
  COMMAND_INK         1 for drawn in ink, unset otherwise

The launcher exports them from $XDG_CONFIG_HOME/command-deck/appearance (lines theme=<name> and ink=0|1)
unless the caller already set them, so a test or a one-off launch can still choose. iterate's appearance
picker and `collect.py appearance` write the file; nothing else does. A command reads the two variables
once at start and applies them as its web page applies ?theme-park= and ?ink=1.
"""
import os
from pathlib import Path

THEMES = ('nightfall', 'impact', 'redline')  # the same names as the command kit's theme-park.js


def path():
    return Path(os.environ.get('XDG_CONFIG_HOME') or Path.home() / '.config') / 'command-deck' / 'appearance'


def read():
    """(theme or '', ink) as the launchers will export them."""
    values = {}
    try:
        for line in path().read_text().splitlines():
            key, _, value = line.partition('=')
            values[key.strip()] = value.strip()
    except OSError:
        pass
    theme = values.get('theme', '')
    return (theme if theme in THEMES else ''), values.get('ink') == '1'


def write(theme, ink):
    if theme and theme not in THEMES:
        raise ValueError(f'appearance: {theme!r} is not one of {", ".join(THEMES)}')
    target = path()
    target.parent.mkdir(parents=True, exist_ok=True)
    temporary = target.with_name(target.name + '.tmp')
    temporary.write_text(f'theme={theme or ""}\nink={1 if ink else 0}\n')
    temporary.replace(target)


def launcher_lines():
    """The part of every bin/<command> that exports the choice. POSIX sh under set -eu."""
    names = '|'.join(THEMES)
    return f'''appearance=${{XDG_CONFIG_HOME:-$HOME/.config}}/command-deck/appearance
if [ -r "$appearance" ]; then
    if [ -z "${{COMMAND_APPEARANCE+set}}" ]; then
        theme=$(sed -n 's/^theme=//p' "$appearance" | tail -n 1)
        case $theme in {names}) export COMMAND_APPEARANCE="$theme" ;; esac
    fi
    if [ -z "${{COMMAND_INK+set}}" ] && [ "$(sed -n 's/^ink=//p' "$appearance" | tail -n 1)" = 1 ]; then
        export COMMAND_INK=1
    fi
fi
'''
