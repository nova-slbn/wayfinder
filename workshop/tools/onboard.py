#!/usr/bin/env python3
"""Put one desktop command on the assembly line, once its repository is cloned under ~/entire/.

  tools/onboard.py COMMAND            check everything and say what is missing; change nothing
  tools/onboard.py COMMAND --apply    seed the assembly deck from the command deck's current build

COMMAND must be listed in deck/tools/commands.json with the path of its clone. What --apply does:
copies the build the command deck runs now into the assembly deck's incoming/ (named with its
version, which ends in its commit) and files it, so later builds have a runtime to build on. That
commit must exist in the clone. It never writes to the command deck, the clone, or iterate.
"""
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

REPO = Path(os.environ.get('ASSEMBLY_REPO', Path(__file__).resolve().parent.parent))
DECK = Path(os.environ.get('ASSEMBLY_DECK', Path.home() / 'Documents/assembly deck'))
SOURCE = Path(os.environ.get('COMMAND_DECK_SOURCE', Path.home() / 'Documents/command deck'))
TEMPLATE = {'id': None, 'base': 'main', 'checks': [], 'review': {}, 'build': {'deck': None}}


def tools(*args):
    done = subprocess.run([sys.executable, '-B', str(REPO / 'deck/tools/collect.py'), *args],
                          env={**os.environ, 'COMMAND_DECK': str(DECK)}, capture_output=True, text=True)
    return done.returncode, (done.stdout + done.stderr).strip()


def main(argv):
    if not argv or argv[0].startswith('-'):
        print(__doc__)
        return 2
    command, apply = argv[0], '--apply' in argv[1:]
    commands = json.loads((REPO / 'deck/tools/commands.json').read_text())
    if command not in commands:
        print(f'{command} is not in {REPO}/deck/tools/commands.json; add its entry there first')
        return 1
    entry, todo = commands[command], []
    project = Path(entry['project'])
    if not (project / '.git').exists():
        print(f'{project} is not a clone yet. Create the repository on Entire, clone it there, then run this again.')
        return 1
    origin = subprocess.run(['git', '-C', str(project), 'remote', 'get-url', 'origin'], capture_output=True, text=True).stdout.strip()
    print(f'{command}: clone at {project}, origin {origin or "none (local only)"}')
    if not (project / 'assembly.json').is_file():
        sample = dict(TEMPLATE, id=command, build={'deck': command})
        todo.append(f'add assembly.json to the repository and commit it on main, for example:\n{json.dumps(sample, indent=2)}')

    for link in ('runtimes', 'appimage-kit'):
        path = DECK / 'tools' / link
        if not path.exists():
            if apply:
                path.parent.mkdir(parents=True, exist_ok=True)
                path.symlink_to(SOURCE / 'tools' / link)
            else:
                todo.append(f'link tools/{link} (done by --apply)')
    if apply:
        tools('adopt')

    current = DECK / 'releases' / command / 'current'
    if current.is_symlink():
        print(f'{command}: the assembly deck runs {os.readlink(current)}')
    elif entry.get('build', {}).get('base'):
        source = SOURCE / 'releases' / command / 'current'
        if not source.is_symlink():
            print(f'{command}: the command deck has no build of it to start from; file a full build in incoming/')
            return 1
        version = os.readlink(source)
        revision = (source / 'REVISION').read_text().strip()
        known = subprocess.run(['git', '-C', str(project), 'cat-file', '-e', revision + '^{commit}']).returncode == 0
        if not version.endswith(revision[:7]) or not known:
            print(f'{command}: the command deck runs {version} ({revision[:7]}), which '
                  + ('is not a commit in the clone' if not known else 'does not name its commit')
                  + '; the first build cannot be based on it')
            return 1
        if apply:
            (DECK / 'incoming').mkdir(parents=True, exist_ok=True)
            shutil.copy2(source / 'app.AppImage', DECK / 'incoming' / f'{command}-{version}-x86_64.AppImage')
            code, out = tools()
            print(out)
            if code or not current.is_symlink():
                return 1
        else:
            todo.append(f'seed the assembly deck with the command deck\'s {version} (done by --apply)')
    else:
        todo.append(f'nothing is filed yet; the first candidate or "collect.py build {command}" makes the first build')

    if not apply and todo:
        print('still to do:')
        for item in todo:
            print(' -', item)
        return 1
    code, out = tools('check')
    print(out)
    for item in todo:
        print('still to do:', item)
    return code or (1 if todo else 0)


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
