#!/usr/bin/env python3
"""Create one offline HTML proof that boots a supplied x86 Linux guest in v86."""
import argparse
import base64
import json
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--v86", type=Path, required=True, help="extracted v86 package (tested with 0.5.494)")
parser.add_argument("--bios", type=Path, required=True, help="SeaBIOS binary")
parser.add_argument("--vga-bios", type=Path, required=True, help="compatible VGA BIOS")
parser.add_argument("--kernel", type=Path, required=True, help="32-bit x86 bzImage with a root filesystem or supplied initrd")
parser.add_argument("--initrd", type=Path)
parser.add_argument("--disk", type=Path, help="optional raw disk with the app and its sample data")
parser.add_argument("--serial", action="store_true", help="show a terminal for a command-line app")
parser.add_argument("--poster", type=Path, help="opening view of the app, a PNG up to 128 KiB")
parser.add_argument("--cmdline", help="kernel arguments (defaults to the chosen display)")
parser.add_argument("--output", type=Path, required=True)
args = parser.parse_args()

assets = {"wasm": args.v86 / "build/v86.wasm", "bios": args.bios,
          "vga_bios": args.vga_bios, "bzimage": args.kernel}
for key, path in (("initrd", args.initrd), ("hda", args.disk)):
    if path:
        assets[key] = path
encoded = {key: base64.b64encode(path.read_bytes()).decode("ascii") for key, path in assets.items()}
library = (args.v86 / "build/libv86.js").read_text().replace("</script", "<\\/script")
license_text = (args.v86 / "LICENSE").read_text().replace("--", "—")
page = """<!doctype html><html lang="en"><meta charset="utf-8"><title>Linux guest</title>
<style>body{font:16px system-ui;margin:12px}textarea{box-sizing:border-box;width:100%;height:18em;font:14px monospace}
canvas{max-width:100%}.screen{white-space:pre;font:14px monospace}button{padding:8px}</style>
<strong id="status" role="status">Starting app…</strong>
<div id="screen"><div class="screen"></div><canvas style="display:none"></canvas></div>
SERIAL_VIEW
<script>""" + library + """</script><script>
const assets=ASSETS;
function bytes(name){return Uint8Array.from(atob(assets[name]),c=>c.charCodeAt(0)).buffer}
{
  const options={autostart:true,memory_size:(assets.initrd ? 128 : 64)*1024*1024,disable_speaker:true,
    screen_container:document.querySelector('#screen'),
    cmdline:CMDLINE,wasm_fn:async imports=>(await WebAssembly.instantiate(bytes('wasm'),imports)).instance.exports};
  for(const name of Object.keys(assets))if(name!=='wasm')options[name]={buffer:bytes(name)};
  const serial=document.querySelector('#serial');
  if(serial) options.serial_container=serial;
  const emulator=new V86(options);
  emulator.add_listener('emulator-started',()=>{document.querySelector('#status').hidden=true;serial?.focus()});
}
</script></html>""".replace("ASSETS", json.dumps(encoded)).replace("CMDLINE", json.dumps(args.cmdline or ("console=ttyS0 quiet" if args.serial else "console=tty0 quiet")).replace("<", "\\u003c"))
page = page.replace("SERIAL_VIEW", '<label>Serial console<textarea id="serial" spellcheck="false"></textarea></label>' if args.serial else "")
if args.poster:
    poster = args.poster.read_bytes()
    if len(poster) > 128 * 1024 or not poster.startswith(b"\x89PNG\r\n\x1a\n"):
        parser.error("--poster needs a PNG up to 128 KiB")
    content = base64.b64encode(poster).decode("ascii")
    page = page.replace("<title>", f'<meta name="assembly-poster" content="data:image/png;base64,{content}"><title>', 1)
page += "\n<!-- v86 license\n" + license_text + "\n-->\n"
if len(page.encode()) > 64 * 1024 * 1024:
    parser.error("the embedded guest exceeds the assembly proof size limit (64 MiB)")
args.output.write_text(page)
