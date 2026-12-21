"""Write client/fonts/embedded.ts from slbn's fonts, so the Line screen can load them without a network.

Usage: python3 tools/embed-fonts.py /path/to/slbn
"""
import base64
import shutil
import sys
from pathlib import Path

slbn = Path(sys.argv[1] if len(sys.argv) > 1 else "../slbn") / "src/fonts"
here = Path(__file__).resolve().parents[1] / "client/fonts"
encode = lambda name: base64.b64encode((slbn / name).read_bytes()).decode()
shutil.copyfile(slbn / "OFL.txt", here / "OFL.txt")
(here / "embedded.ts").write_text(
    "// Generated from slbn's src/fonts (Marcellus-Regular.woff2, EBGaramond-wght.woff2), whole and unmodified.\n"
    "// SIL Open Font License 1.1: client/fonts/OFL.txt. Regenerate with tools/embed-fonts.py when slbn's fonts change.\n"
    f'export const MARCELLUS = "{encode("Marcellus-Regular.woff2")}";\n'
    f'export const EB_GARAMOND = "{encode("EBGaramond-wght.woff2")}";\n'
)
