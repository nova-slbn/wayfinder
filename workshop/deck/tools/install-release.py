#!/usr/bin/env python3
"""Store an AppImage and make it current; never selects or downloads releases itself."""
import argparse, hashlib, os, re, shutil, tempfile
from pathlib import Path
p=argparse.ArgumentParser(description=__doc__)
p.add_argument('command'); p.add_argument('version'); p.add_argument('artifact',type=Path)
p.add_argument('--root',type=Path,default=Path(__file__).resolve().parent.parent)
p.add_argument('--sha256',required=True)
a=p.parse_args()
for value in (a.command,a.version):
 if not re.fullmatch(r'[a-z0-9]+(?:[.-][a-z0-9]+)*',value): p.error('Use lowercase letters, numbers, dots and hyphens')
data=a.artifact.read_bytes()
if hashlib.sha256(data).hexdigest()!=a.sha256: p.error('SHA-256 mismatch; nothing installed')
root=a.root.resolve(); releases=root/'releases'/a.command; dest=releases/a.version
if dest.exists():
 if not (dest/'app.AppImage').is_file() or hashlib.sha256((dest/'app.AppImage').read_bytes()).hexdigest()!=a.sha256: p.error('Version already exists with different contents')
else:
 releases.mkdir(parents=True,exist_ok=True)
 tmp=Path(tempfile.mkdtemp(prefix='.install-',dir=releases))
 try:
  (tmp/'app.AppImage').write_bytes(data); (tmp/'app.AppImage').chmod(0o755)
  (tmp/'SHA256SUMS').write_text(a.sha256+'  app.AppImage\n')
  tmp.rename(dest)
 finally:
  if tmp.exists(): shutil.rmtree(tmp)
current=releases/'current'
if current.exists() and not current.is_symlink(): p.error('current is not a symlink; refusing replacement')
link=releases/('.current-'+str(os.getpid()))
try:
 link.symlink_to(a.version); os.replace(link,current)
finally:
 if link.is_symlink(): link.unlink()
print(dest)
