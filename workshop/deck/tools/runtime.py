#!/usr/bin/env python3
"""Make the Python runtimes that command builds bundle.

  collect.py runtime NAME    (re)make tools/runtimes/NAME from its entry in runtimes.json
  collect.py runtime         list the runtimes and what they hold

runtimes.json is beside this file in iterate; the kits are made in the command deck folder that
COMMAND_DECK names, which collect.py sets.

A runtime is a relocatable CPython (python-build-standalone, fetched by uv) plus pinned packages
from PyPI. "system" modules are bindings to libraries of this machine (D-Bus, GLib, libvirt) that
have no self-contained wheel; they are copied from the system Python of the same minor version
and keep using the system's C libraries, as re:wind does with PipeWire. RUNTIME.json records exactly
what went in; its id changes whenever the contents do, and collect.py rebuilds commands then.
"""
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
from datetime import date
from pathlib import Path

TOOLS = Path(__file__).resolve().parent
if not os.environ.get('COMMAND_DECK'):
    raise SystemExit('runtime: start this as "collect.py runtime" so it knows the command deck folder')
KITS = Path(os.environ['COMMAND_DECK']).resolve() / 'tools' / 'runtimes'
DROP = ('test', 'idlelib', 'turtledemo', 'ensurepip', 'tkinter', 'lib2to3')


def run(*args, **options):
    return subprocess.run([str(arg) for arg in args], check=True, text=True, capture_output=True, **options).stdout


def make(name):
    spec = json.loads((TOOLS / 'runtimes.json').read_text())[name]
    minor = '.'.join(spec['python'].split('.')[:2])
    KITS.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='.make-', dir=KITS) as temp:
        work = Path(temp)
        run('uv', 'python', 'install', spec['python'], '--install-dir', work / 'download')
        source, = [path for path in (work / 'download').iterdir()
                   if path.is_dir() and not path.is_symlink() and path.name.startswith(f'cpython-{spec["python"]}-')]
        kit = work / name
        shutil.copytree(source, kit, symlinks=True)
        python = kit / 'bin' / f'python{minor}'
        library = kit / 'lib' / f'python{minor}'
        for folder in DROP:
            shutil.rmtree(library / folder, ignore_errors=True)
        (library / 'EXTERNALLY-MANAGED').unlink(missing_ok=True)
        site = library / 'site-packages'
        if spec['packages']:
            run('uv', 'pip', 'install', '--python', python, '--no-compile', *spec['packages'])
        copied = {}
        system = Path(f'/usr/lib/python{minor}/site-packages')
        for pattern in spec['system']:
            found = sorted(system.glob(pattern))
            if not found:
                raise SystemExit(f'{pattern} is not in {system}; the system Python must be {minor}')
            for path in found:
                target = site / path.name
                if path.is_dir():
                    shutil.copytree(path, target, symlinks=True, ignore=shutil.ignore_patterns('__pycache__'))
                else:
                    shutil.copy2(path, target)
                owner = subprocess.run(['pacman', '-Qoq', str(path)], capture_output=True, text=True).stdout.split()
                version = run('pacman', '-Q', *owner).strip().replace('\n', '; ') if owner else 'unknown'
                copied[path.name] = version
        for cache in list(kit.rglob('__pycache__')):
            shutil.rmtree(cache, ignore_errors=True)
        env = {key: value for key, value in os.environ.items() if not key.startswith('PYTHON')}
        env.update(PYTHONNOUSERSITE='1', QT_QPA_PLATFORM='offscreen')
        run(python, '-B', '-I', '-c', 'import ' + ', '.join(spec['imports']), env=env)
        record = {
            'name': name,
            'python': run(python, '-I', '-c', 'import sys; print(sys.version.split()[0])').strip(),
            'packages': sorted(run('uv', 'pip', 'freeze', '--python', python).splitlines()),
            'system': copied,
            'checked_imports': spec['imports'],
        }
        record['id'] = hashlib.sha256(json.dumps(record, sort_keys=True).encode()).hexdigest()[:8]
        record['made'] = date.today().isoformat()
        (kit / 'RUNTIME.json').write_text(json.dumps(record, indent=2) + '\n')
        final, old = KITS / name, work / 'previous'
        if final.exists():
            final.rename(old)
        kit.rename(final)
    size = sum(path.stat().st_size for path in final.rglob('*') if path.is_file() and not path.is_symlink())
    print(f'{name}: id {record["id"]}, Python {record["python"]}, {len(record["packages"])} packages, '
          f'{len(copied)} system modules, {size // 1_000_000} MB')


def main(argv):
    if len(argv) == 1:
        make(argv[0])
    elif not argv:
        for path in sorted(KITS.glob('*/RUNTIME.json')):
            record = json.loads(path.read_text())
            print(f'{record["name"]}: id {record["id"]}, Python {record["python"]}, made {record["made"]}')
            for line in record['packages'] + [f'{module} (system: {origin})' for module, origin in record['system'].items()]:
                print('   ', line)
    else:
        print(__doc__)
        return 2
    return 0


if __name__ == '__main__':
    try:
        raise SystemExit(main(sys.argv[1:]))
    except subprocess.CalledProcessError as error:
        raise SystemExit(f'runtime: {" ".join(map(str, error.cmd[:4]))} failed: {(error.stderr or "").strip()[-600:]}')
