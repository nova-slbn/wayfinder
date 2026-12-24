#!/usr/bin/env python3
"""Keep releases/ holding the latest deployed desktop build of every command.

  collect.py update [--notify]  build and file every command whose main branch moved (the timer runs this)
  collect.py build CMD          build CMD from its main branch now, even if nothing changed
  collect.py build CMD --ref R  build a branch or commit instead, to try it before merging; run by hand
                                it is also the owner's way past the approval gate
  collect.py                    file full builds found in incoming/ and each project's dist/
  collect.py status             show what each command runs and whether main has moved on
  collect.py check              report anything in this folder that departs from the layout
  collect.py use CMD VERSION    select an already filed version (for going back)
  collect.py watch              install the timer and the folder watcher
  collect.py runtime [NAME]     list the bundled Python runtimes, or (re)make one
  collect.py adopt              make the folder take its tools and its standard from this build
  collect.py selftest           iterate's build runs this as its own check: the tools must start
  collect.py appearance [THEME|default] [--ink|--no-ink]
                                show or set the appearance every command's desktop window starts with
                                (iterate's appearance picker sets the same; see appearance.py)

This copy was taken from iterate (deployment/command-deck, see SNAPSHOT) and changed to stand alone:
no gate, no timer, no watcher, its own unpack cache. CHANGES.md beside it lists every change. It runs on
the folder named by COMMAND_DECK. tools/collect.py in that folder only starts them.
Commands, their projects and their build recipes are in commands.json beside this file; AGENTS.md
one level up states the layout and the process. Filed versions are never overwritten.

A command with "gate": true in commands.json is built from its main branch only at a commit the
owner approved. bin/iterate is asked before anything of that commit is built or run; without a
clear yes the running build stays, and status and check show what is waiting.
"""
import fcntl
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import time
from datetime import datetime
from pathlib import Path

CODE = Path(__file__).resolve().parent  # these tools and the registry, as reviewed in iterate
sys.path.insert(0, str(CODE))
import appearance  # noqa: E402  the owner's desktop theme and ink, exported by every launcher


def deck_root():
    """The command deck folder to work on. The tools are not in it; they run from iterate's build."""
    named = os.environ.get('COMMAND_DECK')
    if named:
        return Path(named).resolve()
    image = Path(os.environ.get('APPIMAGE', ''))  # a filed build started directly, for recovery
    if image.name == 'app.AppImage' and len(image.parents) > 3 and image.parents[2].name == 'releases':
        return image.parents[3]
    raise SystemExit('collect: which command deck folder? Start this through its tools/collect.py, '
                     'through bin/iterate deck, or set COMMAND_DECK.')


ROOT = deck_root()
TOOLS = ROOT / 'tools'  # runtime kits and the AppImage kit: made on this machine, not code
RELEASES = ROOT / 'releases'
INCOMING = ROOT / 'incoming'
KIT = TOOLS / 'appimage-kit'
VERSION = r'\d[a-z0-9]*(?:[.-][a-z0-9]+)*'
UNITS = Path.home() / '.config/systemd/user'
FAILURES = (ValueError, OSError, tarfile.TarError, subprocess.SubprocessError)
GATE = 'iterate'  # unused here: this deck has no gates (a protected main branch on Entire is the gate)
DOCS = ('AGENTS.md', 'README.md', 'CLAUDE.md')  # the folder's standard, written from this build
OWN_TOOLS = ('install-release.py', 'runtime.py', 'runtimes.json', 'commands.json')  # once kept in the folder
SHIM = '''#!/usr/bin/env python3
"""The workshop deck's tools are part of the workshop plugin's repository (deck/tools) and run from there.

  collect.py ARGS...   run them on this folder

Written by "collect.py adopt"; collect.py check reports it if it was changed.
"""
import os
import sys
from pathlib import Path

root = Path(__file__).resolve().parent.parent
tools = Path(@CODE@) / 'collect.py'
os.environ['COMMAND_DECK'] = str(root)
if not tools.is_file():
    sys.exit(f'collect: {tools} is missing')
os.execv(sys.executable, [sys.executable, '-B', str(tools), *sys.argv[1:]])
'''.replace('@CODE@', repr(str(CODE)))


# A project can carry its own build recipe in its workshop.json ("build": {"deck": NAME, "recipe": {...}}).
# The workshop hands it over for each build: "build NAME --ref COMMIT --recipe FILE". Under the deck's
# lock that build
#   - adds NAME to commands.json with this recipe when NAME is not listed yet, so the command, its project
#     and everything that reads commands.json (check, status, full builds in incoming/) know it from its
#     first build, as they know a command onboarded from iterate's catalog;
#   - refuses a recipe from any other project than the one commands.json names;
#   - files the recipe with the version (releases/NAME/VERSION/RECIPE.json, beside REVISION and RUNTIME).
# "record NAME --recipe FILE" makes an accepted recipe the command's entry in commands.json.
# A launcher follows the version that runs: its own RECIPE.json, else the command's entry in commands.json.
RECIPE = 'RECIPE.json'
COMMAND_NAME = re.compile(r'[a-z0-9][a-z0-9-]*')
ENV_NAME = re.compile(r'[A-Za-z_][A-Za-z0-9_]*')


def recipe_problem(entry):
    """Why an entry cannot be used for a launcher and a build, or None. Checks what launcher_text pastes into sh."""
    if not isinstance(entry, dict):
        return 'a recipe must be an object'
    if not isinstance(entry.get('project'), str) or not entry['project']:
        return 'needs "project"'
    if not isinstance(entry.get('build'), dict):
        return 'needs "build", the deck tools\' recipe'
    if 'gate' in entry:
        return 'must not set "gate"'
    env = entry.get('env', {})
    if not isinstance(env, dict) or any(not isinstance(k, str) or not ENV_NAME.fullmatch(k) or not isinstance(v, str)
                                        for k, v in env.items()):
        return '"env" must map variable names to strings'
    flags = entry.get('flags', [])
    if not isinstance(flags, list) or any(not isinstance(flag, str) or re.search(r'[\s"\'`$\\;&|<>()]', flag) for flag in flags):
        return '"flags" must be a list of plain words'
    if entry.get('run', 'extract') not in ('extract', 'unpack'):
        return '"run" must be "extract" or "unpack"'
    for key in ('name', 'note', 'branch'):
        if key in entry and not isinstance(entry[key], str):
            return f'"{key}" must be a string'
    source = entry.get('source', ['.'])
    if not isinstance(source, list) or any(not isinstance(path, str) for path in source):
        return '"source" must be a list of repository paths'
    return build_problem(entry['build'])


def _strings(value):
    return isinstance(value, list) and all(isinstance(item, str) for item in value)


def _string_map(value):
    return isinstance(value, dict) and all(isinstance(k, str) and isinstance(v, str) for k, v in value.items())


def build_problem(spec):
    """The types of everything build() and the launcher read from a recipe's "build", so none of them can crash."""
    for key in ('runtime', 'entry', 'apprun', 'icon', 'title', 'compression'):
        if key in spec and not isinstance(spec[key], str):
            return f'"build.{key}" must be a string'
    for key in ('layout', 'links', 'submodules'):
        if key in spec and not _string_map(spec[key]):
            return f'"build.{key}" must map paths to paths'
    for key in ('drop', 'unset', 'test', 'pinned'):
        if key in spec and not _strings(spec[key]):
            return f'"build.{key}" must be a list of strings'
    if 'keep' in spec and not (isinstance(spec['keep'], dict) and all(isinstance(k, str) and _strings(v) for k, v in spec['keep'].items())):
        return '"build.keep" must map paths to lists of names'
    if 'hooks' in spec and not (isinstance(spec['hooks'], list) and all(_strings(hook) for hook in spec['hooks'])):
        return '"build.hooks" must be a list of commands, each a list of strings'
    if 'base' in spec and not isinstance(spec['base'], bool):
        return '"build.base" must be true or false'
    if not spec.get('base') and not isinstance(spec.get('runtime'), str):
        return '"build" needs "runtime" (a kit in runtimes.json) or "base": true'
    return None


def version_recipe(command, version=None):
    """The recipe a filed version was built with; None when it has none; an Exception when it is unusable."""
    version = version or current(command)
    path = RELEASES / command / (version or '') / RECIPE
    if not version or not path.is_file():
        return None
    try:
        entry = json.loads(path.read_text())
    except (OSError, ValueError) as error:
        return error
    problem = recipe_problem(entry)
    return ValueError(problem) if problem else entry


def handed_recipe(command, path):
    """The recipe file the workshop hands over, checked as strictly as a filed one."""
    recipe = json.loads(Path(path).read_text())
    problem = 'not a command name' if not COMMAND_NAME.fullmatch(command) else recipe_problem(recipe)
    if problem:
        raise ValueError(f'the recipe for {command}: {problem}')
    return recipe


def listed():
    """commands.json: the commands on this deck, their projects, and what a build uses when not handed a recipe."""
    return json.loads((CODE / 'commands.json').read_text())


def write_listed(commands):
    path = CODE / 'commands.json'
    fresh = path.with_name(f'.commands.json.{os.getpid()}')
    fresh.write_text(json.dumps(commands, indent=2, ensure_ascii=False) + '\n')
    os.replace(fresh, path)


def entry_for(command, version=None, commands=None):
    """The entry for a version's launcher: the recipe filed with it, else the command's entry in commands.json."""
    carried = version_recipe(command, version)
    return carried if isinstance(carried, dict) else (commands if commands is not None else listed()).get(command)


def registry():
    """Each listed command's entry as the version that runs has it: for launchers, check and status, not for building."""
    commands = listed()
    return {command: entry_for(command, None, commands) for command in commands}


def write_launcher(command):
    """bin/<command> for the version that runs, read again right before writing; again if a switch came between."""
    for _ in range(3):
        running = current(command)
        if not running:
            return
        entry = entry_for(command, running)
        if entry:
            launcher(command, entry)
        if current(command) == running:
            return


def sha256(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def git(project, *args, check=True):
    done = subprocess.run(['git', '-C', project, *args], capture_output=True, text=True, timeout=120)
    if check and done.returncode:
        raise ValueError(f'git {" ".join(args[:2])} failed in {project}: {done.stderr.strip()[-300:]}')
    return done.stdout.strip() if check else done


def settled(path, wait=1.5):
    """A build still being copied must not be filed; its close triggers another run."""
    before = path.stat()
    if time.time() - before.st_mtime > 10:
        return True
    time.sleep(wait)
    after = path.stat()
    return (before.st_size, before.st_mtime_ns) == (after.st_size, after.st_mtime_ns)


def is_appimage(path):
    with path.open('rb') as stream:
        header = stream.read(11)
    return header[:4] == b'\x7fELF' and header[8:11] == b'AI\x02'


def named(path, commands, suffix):
    """Return (command, version) for <command>-<version>[-arch]<suffix>, longest command first."""
    for command in sorted(commands, key=len, reverse=True):
        match = re.fullmatch(re.escape(command) + '-(' + VERSION + '?)(?:-x86_64|-linux-x64)?' + suffix, path.name)
        if match:
            return command, match[1]
    return None


# --- releases ---------------------------------------------------------------------------------

def version_entry(folder):
    """The runnable entry of a filed version: plain app/AppRun, or legacy app.AppImage."""
    apprun = folder / 'app' / 'AppRun'
    if apprun.is_file():
        return apprun
    image = folder / 'app.AppImage'
    return image if image.is_file() else None


def dir_sha256(appdir):
    """Fast deterministic digest for a plain versioned app directory."""
    h = hashlib.sha256()
    for rel in ('AppRun', 'REVISION'):
        p = appdir / rel
        if p.is_file():
            h.update(rel.encode() + b'\0' + p.read_bytes() + b'\0')
    for child in sorted(appdir.iterdir(), key=lambda p: p.name):
        h.update(child.name.encode() + b'\n')
    return h.hexdigest()


def versions(command):
    folder = RELEASES / command
    if not folder.is_dir():
        return []
    found = [d for d in folder.iterdir() if d.is_dir() and not d.is_symlink() and version_entry(d)]
    return sorted(found, key=lambda d: version_entry(d).stat().st_mtime)


def current(command):
    link = RELEASES / command / 'current'
    return os.readlink(link) if link.is_symlink() else None


def filed_revision(command):
    """The commit the running build was made from, when that is known."""
    now = current(command)
    path = RELEASES / command / (now or '') / 'REVISION'
    return path.read_text().strip() if now and path.is_file() else None


def runtime_id(name):
    """The id of a runtime kit in tools/runtimes, which changes whenever its contents do."""
    record = TOOLS / 'runtimes' / name / 'RUNTIME.json'
    if not record.is_file():
        raise ValueError(f'runtime {name} is missing; make it with collect.py runtime {name}')
    return f'{name} {json.loads(record.read_text())["id"]}'


def filed_runtime(command, version=None):
    path = RELEASES / command / (version or current(command) or '') / 'RUNTIME'
    return path.read_text().strip() if path.is_file() else None


def wanted_runtime(entry):
    name = entry.get('build', {}).get('runtime')
    return runtime_id(name) if name else None


def select(command, version):
    folder = RELEASES / command
    if not version_entry(folder / version):
        raise ValueError(f'{command} {version} is not filed')
    link_path = folder / 'current'
    if link_path.exists() and not link_path.is_symlink():
        raise ValueError(f'{link_path} is not a symlink')
    before = os.readlink(link_path) if link_path.is_symlink() else None
    link = folder / f'.current-{os.getpid()}'
    link.symlink_to(version)
    os.replace(link, link_path)
    # The plugin's retention may have taken this version away between the check above and the switch.
    if not version_entry(folder / version):
        if before:
            link.symlink_to(before)
            os.replace(link, link_path)
        else:
            link_path.unlink(missing_ok=True)
        raise ValueError(f'{command} {version} was removed while it was being selected; {command} runs {before or "nothing"}')


def file_build(command, version, image, origin, log, revision=None, runtime=None, recipe=None):
    """Returns True when a new version was filed, None when it was already there, False when refused.

    Accepts a plain app directory (containing AppRun) or a Type 2 AppImage (extracted once into app/).
    recipe: the project's own recipe this version was built with, filed beside REVISION and RUNTIME."""
    dest_dir = RELEASES / command / version
    if image.is_dir():
        if not (image / 'AppRun').is_file():
            log(f'{command} {version}: directory has no AppRun, left in place ({image})')
            return False
        digest = dir_sha256(image)
        if (dest_dir / 'app' / 'AppRun').is_file():
            if dir_sha256(dest_dir / 'app') != digest:
                log(f'{command} {version}: a different build is already filed under this version; '
                    f'give the new one its own version ({image})')
                return False
            return None
        dest_dir.parent.mkdir(parents=True, exist_ok=True)
        stage = dest_dir.parent / f'.filing-{version}-{os.getpid()}'
        if stage.exists():
            shutil.rmtree(stage)
        stage.mkdir(parents=True)
        try:
            try:
                os.rename(image, stage / 'app')
            except OSError:
                shutil.copytree(image, stage / 'app', symlinks=True)
            (stage / 'app' / 'AppRun').chmod(0o755)
            (stage / 'SHA256SUMS').write_text(f'{digest}  app/AppRun\n')
            if revision:
                (stage / 'REVISION').write_text(revision + '\n')
            if runtime:
                (stage / 'RUNTIME').write_text(runtime + '\n')
            if recipe is not None:
                (stage / RECIPE).write_text(json.dumps(recipe, indent=2, ensure_ascii=False) + '\n')
            os.rename(stage, dest_dir)
        except Exception:
            shutil.rmtree(stage, ignore_errors=True)
            raise
        with (RELEASES / 'LOG').open('a') as record:
            record.write(f'{datetime.now().astimezone().isoformat(timespec="seconds")} {command} {version} '
                         f'{digest} {revision or "-"} {origin}\n')
        log(f'{command} {version}: filed')
        return True
    if not settled(image):
        log(f'{command} {version}: still being written, left for the next run ({image})')
        return False
    if not is_appimage(image):
        log(f'{command} {version}: not a Type 2 AppImage, left in place ({image})')
        return False
    with tempfile.TemporaryDirectory(prefix='.extract-', dir=ROOT) as temp:
        work = Path(temp)
        subprocess.run([str(image.resolve()), '--appimage-extract'], cwd=work, check=True, stdout=subprocess.DEVNULL, timeout=900)
        return file_build(command, version, work / 'squashfs-root', origin, log, revision, runtime, recipe)


def switched(command, entry):
    note = f' ({entry["note"]})' if entry.get('note') else ''
    return f'{command}: now runs {current(command)}{note}'


# --- building ---------------------------------------------------------------------------------

def pack(appdir, image, compression='gzip'):
    """Type 2 AppImage: the pinned runtime followed by a SquashFS of the AppDir."""
    squash = image.with_suffix('.squashfs')
    subprocess.run([str(KIT / 'mksquashfs'), str(appdir), str(squash), '-noappend', '-comp', compression,
                    '-root-owned', '-no-xattrs'], check=True, stdout=subprocess.DEVNULL, timeout=3600)
    with image.open('wb') as out:
        for part in (KIT / 'runtime', squash):
            with part.open('rb') as source:
                shutil.copyfileobj(source, out, 1024 * 1024)
    squash.unlink()
    image.chmod(0o755)
    return image


def describe(appdir, command, title, executable, version):
    (appdir / 'AppRun').chmod(0o755)
    (appdir / f'{command}.desktop').write_text(
        f'[Desktop Entry]\nType=Application\nName={title}\nExec={executable}\nIcon={command}\n'
        f'Categories=Utility;\nX-AppImage-Version={version}\n')


def clear(path, keep=()):
    if path.is_symlink() or path.is_file():
        path.unlink()
    elif path.is_dir():
        for child in path.iterdir():
            if child.name not in keep:
                clear(child)
        if not keep:
            path.rmdir()


def pinned_changed(project, spec, old, new):
    """A build on the previous release's runtime is only right while the runtime inputs are unchanged."""
    for item in spec.get('pinned', []):
        path, _, key = item.partition('#')
        sides = []
        for revision in (old, new):
            shown = git(project, 'show', f'{revision}:{path}', check=False)
            text = shown.stdout if shown.returncode == 0 else ''
            sides.append(json.loads(text).get(key) if key and text else text)
        if sides[0] != sides[1]:
            return item
    return None


def build(command, entry, revision, work):
    """Make the desktop build of one commit. Returns (version, image).

    With "runtime" the image is made whole each time: a Python runtime from tools/runtimes, the
    repository paths "layout" names, and "entry" as the script to run. With "base" the previous
    release supplies the bundled runtime and "layout" replaces the application inside it; "drop"
    removes paths the previous release had that the new one no longer uses. "submodules" names the
    project that holds each submodule's source, which git archive leaves out.
    """
    spec, project = entry['build'], entry['project']
    stamp = git(project, 'log', '-1', '--format=%ct', revision)
    version = f'{datetime.fromtimestamp(int(stamp)):%Y.%m.%d}-{revision[:7]}'
    tree, appdir = work / 'tree', work / 'AppDir'
    tree.mkdir()
    archive = subprocess.run(['git', '-C', project, 'archive', revision], check=True, capture_output=True).stdout
    subprocess.run(['tar', '-x', '-C', str(tree)], input=archive, check=True)
    for path, holder in spec.get('submodules', {}).items():
        listed = git(project, 'ls-tree', revision, '--', path).split()
        if len(listed) < 3 or listed[1] != 'commit':
            raise ValueError(f'{path} is not a submodule at {revision[:7]}')
        git(holder, 'fetch', '--quiet', 'origin', check=False)
        inner = subprocess.run(['git', '-C', holder, 'archive', listed[2]], capture_output=True)
        if inner.returncode:
            raise ValueError(f'{path} pins {listed[2][:7]}, which {holder} does not have')
        (tree / path).mkdir(parents=True, exist_ok=True)
        subprocess.run(['tar', '-x', '-C', str(tree / path)], input=inner.stdout, check=True)
    if spec.get('base'):
        base_dir = RELEASES / command / 'current' / 'app'
        base_img = RELEASES / command / 'current' / 'app.AppImage'
        old = filed_revision(command)
        if not base_dir.is_dir() and not base_img.is_file():
            raise ValueError('there is no filed build to take the bundled runtime from; file a full build first')
        if not old:
            raise ValueError('the commit of the current build is unknown, so its runtime cannot be compared; '
                             'file a full build whose version ends in its commit')
        changed = pinned_changed(project, spec, old, revision)
        if changed:
            raise ValueError(f'{changed} changed since the current build, so the bundled runtime is out of '
                             f'date; make a full build in the project and move it into incoming/')
        if base_dir.is_dir():
            subprocess.run(['cp', '-a', '--reflink=auto', str(base_dir), str(appdir)], check=True, timeout=900)
        else:
            subprocess.run([str(base_img), '--appimage-extract'], cwd=work, check=True, stdout=subprocess.DEVNULL, timeout=900)
            (work / 'squashfs-root').rename(appdir)
        for path in spec.get('drop', []):
            if (appdir / path).exists() or (appdir / path).is_symlink():
                clear(appdir / path)
    else:
        appdir.mkdir()
    for dest, source in spec['layout'].items():
        origin, target = tree / source, appdir / dest
        if not origin.exists():
            raise ValueError(f'{source} is not in the repository at {revision[:7]}')
        clear(target, spec.get('keep', {}).get(dest, ()))
        target.parent.mkdir(parents=True, exist_ok=True)
        if origin.is_dir():
            shutil.copytree(origin, target, symlinks=True, dirs_exist_ok=True)
        else:
            shutil.copy2(origin, target)
    for path, to in spec.get('links', {}).items():
        clear(appdir / path)
        (appdir / path).symlink_to(to)
    if spec.get('base'):
        if spec.get('apprun'):
            shutil.copyfile(tree / spec['apprun'], appdir / 'AppRun')
            (appdir / 'AppRun').chmod(0o755)
    else:
        if not (appdir / spec['entry']).is_file():
            raise ValueError(f'the layout does not produce {spec["entry"]}')
        if not spec.get('runtime'):
            raise ValueError('the recipe names no "runtime"; every build bundles its own')
        runtime_id(spec['runtime'])
        shutil.copytree(TOOLS / 'runtimes' / spec['runtime'], appdir / 'runtime', symlinks=True)
        unset = ' '.join(['PYTHONHOME', 'PYTHONPATH', *spec.get('unset', [])])
        (appdir / 'AppRun').write_text(
            '#!/bin/sh\nhere=$(dirname "$(readlink -f "$0")")\n'
            'if [ "${1:-}" = --version ]; then cat "$here/REVISION"; exit 0; fi\n'
            f'unset {unset}\n'
            f'exec "$here/runtime/bin/python3" -s -B "$here/{spec["entry"]}" "$@"\n')
        describe(appdir, command, spec.get('title', command), command, version)
        if spec.get('icon'):
            icon = tree / spec['icon']
            shutil.copyfile(icon, appdir / f'{command}{icon.suffix}')
            (appdir / '.DirIcon').symlink_to(f'{command}{icon.suffix}')
    (appdir / 'REVISION').write_text(revision + '\n')
    for hook in spec.get('hooks', []):
        subprocess.run(hook, cwd=appdir, check=True, capture_output=True, timeout=900)
    for cache in list(appdir.rglob('__pycache__')):
        shutil.rmtree(cache, ignore_errors=True)
    if spec.get('test'):
        # The build's own check, away from the real profile and with no window.
        env = {**os.environ, 'QT_QPA_PLATFORM': 'offscreen', 'QT_QUICK_BACKEND': 'software', 'TMPDIR': str(work)}
        env.pop('COMMAND_LAUNCHER', None)  # these tools were started through iterate's launcher, not the build's
        for name in ('CONFIG', 'DATA', 'CACHE', 'STATE'):
            (work / name.lower()).mkdir()
            env[f'XDG_{name}_HOME'] = str(work / name.lower())
        done = subprocess.run([str(appdir / 'AppRun'), *spec['test']], cwd=work, env=env, text=True,
                              stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=1200)
        if done.returncode:
            raise ValueError(f'its own check failed ({" ".join(spec["test"])}): {done.stdout.strip()[-400:]}')
        for cache in list(appdir.rglob('__pycache__')) + list(appdir.rglob('.pytest_cache')):
            shutil.rmtree(cache, ignore_errors=True)
    return version, appdir


def wrap(command, entry, version, tarball, work):
    """Package an unpacked Linux build (a full build made by the project) as an AppImage."""
    appdir = work / 'AppDir'
    with tarfile.open(tarball) as archive:
        archive.extractall(work / 'tree', filter='data')
    top, = (work / 'tree').iterdir()
    top.rename(appdir)
    executable = entry['wrap']['executable']
    if not (appdir / executable).is_file():
        raise ValueError(f'{tarball.name} has no {executable}')
    (appdir / 'AppRun').write_text(f'#!/bin/sh\nexec "$(dirname "$(readlink -f "$0")")/{executable}" "$@"\n')
    describe(appdir, command, entry['wrap'].get('title', command), executable, version)
    image = pack(appdir, work / f'{command}-{version}.AppImage')
    os.utime(image, (tarball.stat().st_mtime,) * 2)
    return image


def full_build_revision(entry, version):
    """A full build names its commit at the end of its version; otherwise a clean checkout's HEAD is taken."""
    project = entry['project']
    match = re.search(r'-([0-9a-f]{7,40})$', version)
    if match:
        found = git(project, 'rev-parse', '--verify', '--quiet', match[1] + '^{commit}', check=False)
        if found.returncode == 0:
            return found.stdout.strip()
    clean = git(project, 'status', '--porcelain', '--', *entry.get('source', ['.']), check=False)
    if clean.returncode == 0 and not clean.stdout.strip():
        return git(project, 'rev-parse', 'HEAD')
    return None


# --- launchers --------------------------------------------------------------------------------

def launcher_text(command, entry, version="current"):
    """Every bin/<command> is generated from commands.json, so they all work the same way."""
    flags = ''.join(f' {flag}' for flag in entry.get('flags', []))
    head = ('#!/bin/sh\nset -eu\nbase=$(CDPATH= cd -- "$(dirname -- "$(readlink -f -- "$0")")/.." && pwd)\n'
            # Programs learn their own stable launcher (to hand to other apps) and the deck (to start others).
            f'export COMMAND_DECK="$base" COMMAND_LAUNCHER="$base/bin/{command}"\n'
            + appearance.launcher_lines())
    for name, value in entry.get('env', {}).items():
        quoted = re.sub(r'([\\"$`])', r'\\\1', value)
        head += f'export {name}="${{{name}:-{quoted}}}"\n'
    if entry.get('run') == 'unpack':
        require_image = '[ -f "$image" ] || exit 1\n' if version != 'current' else ''
        return head + f"""if [ -x "$base/releases/{command}/{version}/app/AppRun" ]; then
    exec "$base/releases/{command}/{version}/app/AppRun"{flags} "$@"
fi
image=$(readlink -f -- "$base/releases/{command}/{version}/app.AppImage")
{require_image}version=$(basename -- "$(dirname -- "$image")")
cache=${{XDG_CACHE_HOME:-$HOME/.cache}}/workshop-deck/{command}
if [ ! -x "$cache/$version/AppRun" ]; then
    mkdir -p "$cache"
    work=$(mktemp -d "$cache/.unpack.XXXXXX")
    (cd "$work" && "$image" --appimage-extract >/dev/null)
    mv "$work/squashfs-root" "$cache/$version" 2>/dev/null || true
    rm -rf -- "${{work:?}}"
    ls -1t "$cache" | grep -vxF -- "$version" | tail -n +2 | while IFS= read -r old; do
        rm -rf -- "${{cache:?}}/${{old:?}}"
    done
fi
exec "$cache/$version/AppRun"{flags} "$@"
"""
    return head + (
        f'if [ -x "$base/releases/{command}/{version}/app/AppRun" ]; then\n'
        f'    exec "$base/releases/{command}/{version}/app/AppRun"{flags} "$@"\n'
        f'fi\n'
        f'exec "$base/releases/{command}/{version}/app.AppImage" --appimage-extract-and-run{flags} "$@"\n'
    )


def launcher(command, entry):
    path, text = ROOT / 'bin' / command, launcher_text(command, entry)
    if path.is_symlink():
        path.unlink()
    if not path.is_file() or path.read_text() != text:
        path.parent.mkdir(exist_ok=True)
        fresh = path.with_name(f'.{command}.{os.getpid()}')  # whole or not at all: a launch may be reading it
        fresh.write_text(text)
        fresh.chmod(0o755)
        os.replace(fresh, path)
    path.chmod(0o755)


# --- the ways a build arrives -----------------------------------------------------------------

def locked(action):
    RELEASES.mkdir(exist_ok=True)
    INCOMING.mkdir(exist_ok=True)
    with (RELEASES / '.lock').open('w') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        return action()


def target_revision(entry, ref=None):
    if ref:
        found = git(entry['project'], 'rev-parse', '--verify', '--quiet', ref + '^{commit}', check=False)
        if found.returncode:
            raise ValueError(f'{ref} is not known in {entry["project"]}')
        return found.stdout.strip(), True
    project, branch = entry['project'], entry.get('branch', 'main')
    fetched = git(project, 'fetch', '--quiet', 'origin', branch, check=False)
    revision = git(project, 'rev-parse', '--verify', '--quiet', f'origin/{branch}^{{commit}}', check=False)
    if revision.returncode:
        raise ValueError(f'origin/{branch} is not known in {project}')
    return revision.stdout.strip(), fetched.returncode == 0


def behind(entry, filed, target):
    """True when the desktop source differs between the filed commit and the target."""
    if not filed:
        return True
    same = git(entry['project'], 'diff', '--quiet', filed, target, '--', *entry.get('source', ['.']), check=False)
    return same.returncode != 0


def prune(command, entry, log):
    """Automatic builds can be made again from git, so only the newest few are kept."""
    # Workshop: the plugin's retention decides what is kept (server/core/line.ts, prune), because only it
    # knows which build was accepted and which belong to candidates still on trial.
    return
    keep = entry.get('keep', 3)
    automatic = [d for d in versions(command) if d.name != current(command) and (d / 'REVISION').is_file()
                 and re.fullmatch(r'\d{4}\.\d\d\.\d\d-[0-9a-f]{7}(-r\d+)?', d.name)]
    for folder in automatic[:max(len(automatic) - keep, 0)]:
        if folder.parent == RELEASES / command and not folder.is_symlink():
            shutil.rmtree(folder)
            log(f'{command} {folder.name}: removed (older automatic build; git can make it again)')


def waiting(command):
    """(commit, reason) when the last update left this command waiting for the owner's approval."""
    path = RELEASES / command / '.waiting'
    lines = path.read_text().split('\n') if path.is_file() else []
    return (lines[0], lines[1]) if len(lines) > 1 else None


def settle(command):
    """The command no longer waits: forget it here and take its card out of the owner's inbox."""
    path = RELEASES / command / '.waiting'
    if path.is_file():
        path.unlink()
        try:
            subprocess.run([str(ROOT / 'bin' / GATE), 'deploy', 'withdraw', command], capture_output=True, timeout=90)
        except (OSError, subprocess.SubprocessError):
            pass  # A card left behind asks about a commit that is no longer the target; approving it builds nothing.


def gate(command, entry, target, run):
    """Ask the approved iterate build whether the owner approved building this commit.

    Returns (None, True) for a yes. Anything else is a no: (why, whether a card now waits in the
    owner's inbox). An answer that could not be had stands for the rest of this run, so one dead
    connection is not waited on once per command.
    """
    if run.get('no answer'):
        return run['no answer'], False
    args = [str(ROOT / 'bin' / GATE), 'deploy', 'gate', command, target, '--checkout', entry['project'],
            '--branch', entry.get('branch', 'main')]
    if filed_revision(command):
        args += ['--running', filed_revision(command)]
    if entry.get('name'):
        args += ['--name', entry['name']]
    done, answer = None, {}
    try:
        done = subprocess.run(args, capture_output=True, text=True, timeout=180)
        answer = json.loads(done.stdout.strip().splitlines()[-1])
    except (OSError, subprocess.SubprocessError, ValueError, IndexError):
        pass
    if not isinstance(answer, dict):
        answer = {}
    if done and done.returncode == 0 and answer.get('allowed') is True and answer.get('revision') == target:
        return None, True
    reason = ' '.join(str(answer.get('reason') or f'bin/{GATE} gave no answer, so nothing is built').split())[:200]
    if answer.get('card') is not True:
        run['no answer'] = reason
    return reason, answer.get('card') is True


def update(only=None, force=False, ref=None, recipe=None):
    """File a build of each command's deployed commit: the head of its main branch on GitHub.

    recipe: the entry a project carries for `only` at `ref`; it is used for this build and filed with it."""
    notes, changed, held, asked = [], [], [], {}

    def run():
        # Read under the lock. A build takes its recipe from what it was handed or from commands.json, never
        # from the version that happens to run: that one may have been built from another commit's recipe.
        commands = listed()
        joining = fresh = False
        if recipe is not None:
            known = commands.get(only)
            if known and os.path.realpath(known.get('project', '')) != os.path.realpath(recipe['project']):
                raise ValueError(f'{only} is built from {known.get("project")}; {recipe["project"]} cannot build it')
            # A command nobody lists yet joins the deck only once this first build is filed (below).
            joining, fresh = not known, not (RELEASES / only).exists()
            commands = {only: recipe}
        for command, entry in commands.items():
            if (only and command != only) or 'build' not in entry:
                continue
            failure, wait, target = RELEASES / command / '.failed', RELEASES / command / '.waiting', ''
            try:
                target, fresh = target_revision(entry, ref)
                if not fresh:
                    notes.append(f'{command}: GitHub could not be reached; using the last known main')
                runtime = wanted_runtime(entry)
                stale = behind(entry, filed_revision(command), target) or runtime != filed_runtime(command)
                if not force and not stale:
                    failure.unlink(missing_ok=True)
                    settle(command)
                    continue
                if not force and failure.is_file() and failure.read_text().split('\n')[0] == target:
                    continue
                if failure.is_file() and failure.read_text().split('\n')[0] != target:
                    failure.unlink()  # that failure was about another commit; this one has not been tried
                # The gate: nothing of an unapproved commit is unpacked, compiled or run. The commit
                # that already runs needs no second approval; --ref by hand is the owner's override.
                if entry.get('gate') and not ref and target != filed_revision(command):
                    reason, carded = gate(command, entry, target, asked)
                    if reason:
                        known = waiting(command) == (target, reason)
                        wait.parent.mkdir(parents=True, exist_ok=True)
                        wait.write_text(f'{target}\n{reason}\n')
                        held.append(command)
                        # A card tells the owner; without one, this run's notification has to, once.
                        notes.append(f'{command}: waiting for your approval of {target[:7]} (see the iterate inbox)'
                                     if carded else
                                     f'{command}: {"not built" if known else "NOT built"}: {target[:7]} is not '
                                     f'approved, and {reason}')
                        continue
                    wait.unlink(missing_ok=True)
                else:
                    settle(command)
                with tempfile.TemporaryDirectory(prefix='.build-', dir=ROOT) as temp:
                    version, image = build(command, entry, target, Path(temp))
                    base, turn = version, 1
                    # The same commit on a changed runtime is a new build: -r2, -r3, ...
                    while (RELEASES / command / version).exists() and filed_runtime(command, version) != runtime:
                        turn += 1
                        version = f'{base}-r{turn}'
                    if (RELEASES / command / version).exists():
                        notes.append(f'{command} {version}: this commit is already filed')
                        if stale and current(command) != version:
                            select(command, version)
                            notes.append(switched(command, entry))
                    elif file_build(command, version, image, entry['project'] + ' ' + (
                            f'ref {ref}' if ref else entry.get('branch', 'main')),
                            notes.append, target, runtime, recipe):
                        if joining:  # listed under its project once its first build is filed
                            write_listed({**listed(), command: recipe})
                            notes.append(f'{command}: added to commands.json from {recipe["project"]}')
                        select(command, version)
                        changed.append(command)
                        notes.append(switched(command, entry))
                        prune(command, entry, notes.append)
                failure.unlink(missing_ok=True)
            except FAILURES as error:
                detail = getattr(error, 'stderr', None) or getattr(error, 'stdout', None)
                detail = detail.decode(errors='replace') if isinstance(detail, bytes) else detail
                message = f'{error}{": " + detail.strip()[-300:] if detail else ""}'
                if joining:
                    # A command that never joined leaves nothing behind: not listed, and no folder this run made.
                    if fresh:
                        shutil.rmtree(RELEASES / command, ignore_errors=True)
                else:
                    failure.parent.mkdir(parents=True, exist_ok=True)
                    failure.write_text(f'{target}\n{message}\n')
                notes.append(f'{command}: NOT updated: {message}')
        write_launchers(notes.append)
        furnish()
    locked(run)
    return notes, changed, held


def write_launchers(log):
    """Every launcher, each for the version that runs; one that cannot be written never stops the others."""
    for command in listed():
        try:
            write_launcher(command)
        except (*FAILURES, TypeError, AttributeError, KeyError) as error:
            log(f'{command}: bin/{command} not written: {error}')


def collect():
    """File full builds: AppImages in incoming/ or a project's dist/, and tarballs a "wrap" entry names."""
    notes = []
    log = notes.append

    def run():
        commands = listed()  # under the lock: the commands and projects, not a running version's recipe
        found = []  # (mtime, command, version, path, from inbox)
        for path in sorted(INCOMING.iterdir()):
            if path.name.startswith('.'):
                continue
            if path.is_dir() and (path / 'AppRun').is_file():
                name = named(path, commands, '')
                if name:
                    found.append((path.stat().st_mtime, *name, path, True))
                else:
                    log(f'incoming/{path.name}: name is not <command>-<version> for a listed command')
            elif path.suffix == '.AppImage':
                name = named(path, commands, r'\.AppImage')
                if name:
                    found.append((path.stat().st_mtime, *name, path, True))
                else:
                    log(f'incoming/{path.name}: name is not <command>-<version>.AppImage for a listed command')
        for command, entry in commands.items():
            dist = Path(entry['project']) / 'dist'
            for path in sorted(dist.glob('*.AppImage')) if dist.is_dir() else []:
                name = named(path, [command], r'\.AppImage')
                if name:
                    found.append((path.stat().st_mtime, *name, path, False))
        changed = set()
        for _, command, version, path, inbox in sorted(found, key=lambda item: item[0]):
            revision = full_build_revision(commands[command], version)
            result = file_build(command, version, path, path, log, revision)
            if result:
                changed.add(command)
                if not revision:
                    log(f'{command} {version}: its commit is unknown; end the version with the commit '
                        f'(for example {version}-abc1234) so later updates can build on it')
            if inbox and result is not False:
                if path.is_dir():
                    shutil.rmtree(path, ignore_errors=True)
                else:
                    path.unlink(missing_ok=True)
        for command, entry in commands.items():
            if 'wrap' not in entry:
                continue
            dist = Path(entry['project']) / 'dist'
            for tarball in sorted(dist.glob(f'{command}-*-linux-x64.tar.gz'), key=lambda p: p.stat().st_mtime):
                name = named(tarball, [command], r'\.tar\.gz')
                if not name or (RELEASES / command / name[1]).exists() or not settled(tarball):
                    continue
                with tempfile.TemporaryDirectory(prefix='.wrap-', dir=ROOT) as temp:
                    try:
                        image = wrap(command, entry, name[1], tarball, Path(temp))
                    except FAILURES as error:
                        log(f'{command} {name[1]}: could not be packaged from {tarball.name}: {error}')
                        continue
                    if file_build(command, name[1], image, tarball, log, full_build_revision(entry, name[1])):
                        changed.add(command)
        for command in changed:
            # The most recently built version runs, even when an older build was filed after it.
            select(command, versions(command)[-1].name)
            (RELEASES / command / '.failed').unlink(missing_ok=True)
            log(switched(command, commands[command]))
        write_launchers(log)
        furnish()
    locked(run)
    return notes


# --- the folder's own files -------------------------------------------------------------------

def selftest():
    """A build of iterate whose tools cannot start would leave the folder unable to repair itself."""
    commands = registry()
    kits = json.loads((CODE / 'runtimes.json').read_text())
    for command, entry in commands.items():
        recipe = entry['build']
        if not recipe.get('base') and recipe.get('runtime') not in kits:
            raise ValueError(f'{command} names a runtime that runtimes.json does not describe')
        launcher_text(command, entry)
    for name in ('install-release.py', 'runtime.py'):
        compile((CODE / name).read_text(), name, 'exec')
    compile(SHIM, 'tools/collect.py', 'exec')
    for name in DOCS:
        (CODE.parent / name).read_text()
    print(f'command deck tools start: {len(commands)} commands, {len(kits)} runtime kits')


def adopted():
    """True once the folder starts these tools from iterate's build instead of holding its own copy."""
    shim = TOOLS / 'collect.py'
    return shim.is_file() and shim.read_text().startswith(SHIM.split('\n  collect.py')[0])


def furnished():
    """(path, wanted text) of each file in the folder that these tools write: the starter and the standard."""
    return [(TOOLS / 'collect.py', SHIM)] + [(ROOT / name, (CODE.parent / name).read_text()) for name in DOCS]


def furnish(first=False):
    """Keep the starter and the standard in step with the build that is running. Returns what changed."""
    if not first and not adopted():
        return []  # a folder that still runs its own copy is only changed by "adopt"
    changed = []
    for path, text in furnished():
        if not path.is_file() or path.read_text() != text:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(text)
            changed.append(path.name)
    (TOOLS / 'collect.py').chmod(0o755)
    return changed


def adopt():
    """The folder takes its tools and its standard from iterate's build. Its own copies are kept aside once."""
    notes = []

    def run():
        if not adopted():
            aside = TOOLS / 'retired' / f'before-iterate-{datetime.now():%Y%m%d-%H%M%S}'
            for path in [TOOLS / 'collect.py'] + [TOOLS / name for name in OWN_TOOLS] + [ROOT / name for name in DOCS]:
                if path.is_file():
                    aside.mkdir(parents=True, exist_ok=True)
                    shutil.copy2(path, aside / path.name)
            for name in OWN_TOOLS:
                (TOOLS / name).unlink(missing_ok=True)
            if aside.is_dir():
                notes.append(f'the folder\'s own tools and standard are kept in {aside.relative_to(ROOT)}')
        for name in furnish(first=True):
            notes.append(f'{name}: written from this build')
        if len(notes) < 1:
            notes.append('nothing to change: the folder already matches this build')
    locked(run)
    return notes


# --- looking ----------------------------------------------------------------------------------

def status():
    header = ('command', 'current', 'built', 'filed', 'gate', '')
    rows = []
    for command, entry in registry().items():
        now = current(command)
        entry_file = version_entry(RELEASES / command / now) if now else None
        built = entry_file.stat().st_mtime if entry_file else None
        note, filed, failure = '', filed_revision(command), RELEASES / command / '.failed'
        branch = git(entry['project'], 'rev-parse', '--verify', '--quiet',
                     f'origin/{entry.get("branch", "main")}^{{commit}}', check=False)
        held = waiting(command)
        if failure.is_file():
            note = 'update failed: ' + ' '.join(failure.read_text().split('\n')[1:])[:110]
        elif held:
            note = f'waiting for your approval of {held[0][:7]}: {held[1]}'[:150]
        elif now and not filed:
            note = 'commit of this build is unknown'
        elif now and branch.returncode == 0 and behind(entry, filed, branch.stdout.strip()):
            note = 'main has newer desktop source (the next update files it)'
        elif now and 'runtime' in entry.get('build', {}) and wanted_runtime(entry) != filed_runtime(command):
            note = 'its runtime changed (the next update files it)'
        rows.append((command, now or '(none filed)', f'{datetime.fromtimestamp(built):%Y-%m-%d %H:%M}' if built else '-',
                     str(len(versions(command))), 'on' if entry.get('gate') else '-', note))
    widths = [max(len(row[i]) for row in rows + [header]) for i in range(6)]
    for row in [header] + rows:
        print('  '.join(cell.ljust(width) for cell, width in zip(row, widths)).rstrip())


def check():
    """The layout AGENTS.md describes, as things to look at; nothing is changed."""
    commands, problems, waits = registry(), [], []
    for command, entry in list(commands.items()):  # one broken entry is reported, and the others still checked
        problem = recipe_problem({k: v for k, v in entry.items() if k != 'gate'}) if isinstance(entry, dict) else 'not an object'
        if problem:
            problems.append(f'{command}: its entry in commands.json {problem}')
            del commands[command]
    for folder in sorted(RELEASES.iterdir()) if RELEASES.is_dir() else []:
        carried = version_recipe(folder.name) if folder.is_dir() and COMMAND_NAME.fullmatch(folder.name) else None
        if isinstance(carried, Exception):
            problems.append(f'releases/{folder.name}/{current(folder.name)}/{RECIPE}: unusable ({carried}); '
                            f'its launcher uses the entry in commands.json')
    for command, entry in commands.items():
        if entry.get('gate'):
            problems.append(f'{command}: "gate" is set, and this deck has no gate; main is protected on Entire instead')
    if not adopted():
        problems.append('tools/collect.py is this folder\'s own copy of the tools; they come from '
                        f'{CODE} (run "collect.py adopt" from it)')
    else:
        for path, text in furnished():
            if not path.is_file() or path.read_text() != text:
                problems.append(f'{path.relative_to(ROOT)} differs from {CODE.parent} (run collect.py adopt)')
        for name in OWN_TOOLS:
            if (TOOLS / name).exists():
                problems.append(f'tools/{name} is not read; the tools are in {CODE} (run collect.py adopt)')
    for command, entry in commands.items():
        if type(entry.get('gate', False)) is not bool:
            problems.append(f'{command}: "gate" in commands.json must be true or false')
        held = waiting(command)
        if held:
            waits.append(f'{command}: waiting for your approval of {held[0][:7]} ({held[1]}); it still runs '
                         f'{current(command) or "nothing"}')
        if not Path(entry['project']).is_dir():
            problems.append(f'{command}: project {entry["project"]} is missing')
        recipe = entry.get('build')
        if not recipe:
            problems.append(f'{command}: no "build" recipe in commands.json, so it cannot update itself')
        elif not recipe.get('base') and not recipe.get('runtime'):
            problems.append(f'{command}: its build bundles no runtime (add "runtime" to its recipe)')
        elif recipe.get('runtime') and not (TOOLS / 'runtimes' / recipe['runtime'] / 'RUNTIME.json').is_file():
            problems.append(f'{command}: runtime {recipe["runtime"]} is missing (collect.py runtime {recipe["runtime"]})')
        current_dir = RELEASES / command / 'current'
        entry_file = version_entry(current_dir) if current_dir.is_symlink() else None
        if not current_dir.is_symlink() or not entry_file:
            problems.append(f'{command}: no current release (releases/{command}/current/app/AppRun)')
        elif entry_file.name == 'app.AppImage' and not is_appimage(entry_file):
            problems.append(f'{command}: current release is not a Type 2 AppImage')
        elif not filed_revision(command):
            problems.append(f'{command}: the current release has no REVISION, so updates cannot compare it with main')
        if (RELEASES / command / '.failed').is_file():
            problems.append(f'{command}: the last update failed (collect.py status shows why)')
        path = ROOT / 'bin' / command
        if path.is_symlink() or not path.is_file() or path.read_text() != launcher_text(command, entry):
            problems.append(f'{command}: bin/{command} is not the generated launcher (run collect.py to rewrite it)')
        for version in (RELEASES / command).iterdir() if (RELEASES / command).is_dir() else []:
            if version.is_dir() and not version.is_symlink() and not (version / 'SHA256SUMS').is_file():
                problems.append(f'{command}: releases/{command}/{version.name} has no SHA256SUMS')
    for path in sorted((ROOT / 'bin').iterdir()) if (ROOT / 'bin').is_dir() else []:
        if path.name not in commands:
            problems.append(f'bin/{path.name}: not a command in commands.json')
    for path in sorted(RELEASES.iterdir()) if RELEASES.is_dir() else []:
        if path.is_dir() and path.name not in commands:
            problems.append(f'releases/{path.name}: not a command in commands.json')
    for path in sorted(ROOT.iterdir()):
        if path.suffix == '.AppImage' and not (path.is_symlink() and RELEASES in path.resolve().parents):
            problems.append(f'{path.name}: a build outside releases/; move it to incoming/ as <command>-<version>.AppImage')
    for path in sorted(INCOMING.glob('*')) if INCOMING.is_dir() else []:
        problems.append(f'incoming/{path.name}: not filed (run collect.py to see why)')
    for line in problems + waits:
        print(line)
    if not problems:
        print(f'{len(commands)} commands, all in the standard layout'
              + (f'; {len(waits)} waiting for approval' if waits else ''))
    return 1 if problems else 0


def watch():
    raise ValueError('this deck has no timer and no watcher: the workshop plugin starts every build')


def notify(notes):
    lines = [note for note in notes if 'now runs' in note or 'NOT updated' in note or 'NOT built' in note]
    if lines and shutil.which('notify-send'):
        subprocess.run(['notify-send', '-a', 'workshop deck', 'workshop deck', '\n'.join(lines)], check=False)


def main(argv):
    if not argv:
        for note in collect():
            print(note)
    elif argv[0] == 'update' and set(argv[1:]) <= {'--notify'}:
        notes, _, _ = update()
        for note in notes:
            print(note)
        if '--notify' in argv:
            notify(notes)
        return 1 if any('NOT updated' in note for note in notes) else 0
    elif argv[0] == 'build' and (len(argv) == 2 or (len(argv) == 4 and argv[2] == '--ref')
                                 or (len(argv) == 6 and argv[2] == '--ref' and argv[4] == '--recipe')):
        recipe = None
        if len(argv) == 6:  # the recipe the project carries at that commit, from the workshop
            recipe = handed_recipe(argv[1], argv[5])
        elif argv[1] not in listed():
            raise ValueError(f'{argv[1]} is not in commands.json')
        # --ref builds a branch or commit instead of main: for trying a change before it is merged.
        notes, _, held = update(only=argv[1], force=True, ref=argv[3] if len(argv) >= 4 else None, recipe=recipe)
        for note in notes:
            print(note)
        # 3: nothing was built because the commit waits for the owner's approval.
        return 1 if any('NOT updated' in note for note in notes) else 3 if held else 0
    elif argv == ['status']:
        status()
    elif argv == ['check']:
        return check()
    elif len(argv) == 4 and argv[0] == 'record' and argv[2] == '--recipe':
        # An accepted recipe becomes the command's entry: what a version without its own RECIPE.json runs with.
        recipe = handed_recipe(argv[1], argv[3])

        def record():
            commands = listed()
            known = commands.get(argv[1])
            if known and os.path.realpath(known.get('project', '')) != os.path.realpath(recipe['project']):
                raise ValueError(f'{argv[1]} is built from {known.get("project")}; {recipe["project"]} cannot change it')
            if known != recipe:
                write_listed({**commands, argv[1]: recipe})
                print(f'{argv[1]}: commands.json now holds the recipe accepted from {recipe["project"]}')
        locked(record)
    elif len(argv) == 4 and argv[0] == 'launch':
        _, command, version, revision = argv
        if not COMMAND_NAME.fullmatch(command) or version == 'current' or not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._-]*', version):
            raise ValueError('invalid command or filed version')
        folder = RELEASES / command / version
        if folder.is_symlink() or not version_entry(folder) or (folder / 'REVISION').read_text().strip() != revision:
            raise ValueError('filed version does not match the requested revision')
        entry = entry_for(command, version)
        if not entry:
            raise ValueError('no recipe for the filed version')
        os.execv('/bin/sh', ['sh', '-c', launcher_text(command, entry, version), str(ROOT / 'bin' / command)])
    elif len(argv) == 3 and argv[0] == 'use':
        # Not under the deck lock, as before: a rollback must not wait for another command's build.
        # write_launcher reads the version that runs right before writing, and again if it changed.
        select(argv[1], argv[2])
        write_launcher(argv[1])
        print(f'{argv[1]}: now runs {argv[2]}')
    elif argv == ['watch']:
        watch()
    elif argv == ['selftest']:
        selftest()
    elif argv == ['adopt']:
        for note in adopt():
            print(note)
    elif argv[0] == 'appearance' and len(argv) <= 3:
        theme, ink = appearance.read()
        for word in argv[1:]:
            if word in ('--ink', '--no-ink'):
                ink = word == '--ink'
            elif word == 'default' or word in appearance.THEMES:
                theme = '' if word == 'default' else word
            else:
                raise ValueError(f'appearance: {word!r} is not default, {", ".join(appearance.THEMES)}, --ink or --no-ink')
        if argv[1:]:
            appearance.write(theme, ink)
        print(f'every command starts with {theme or "its own look"}, ink {"on" if ink else "off"}'
              f' ({appearance.path()}); a window already open keeps its look until it restarts')
    elif argv[0] == 'runtime' and len(argv) <= 2:
        return subprocess.call([sys.executable, '-B', str(CODE / 'runtime.py'), *argv[1:]],
                               env={**os.environ, 'COMMAND_DECK': str(ROOT)})
    else:
        print(__doc__)
        return 2
    return 0


if __name__ == '__main__':
    try:
        raise SystemExit(main(sys.argv[1:]))
    except (ValueError, KeyError, OSError, SyntaxError, subprocess.CalledProcessError) as error:
        raise SystemExit(f'collect: {error!r}' if isinstance(error, (KeyError, SyntaxError)) else f'collect: {error}')
