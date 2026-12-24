"""Build the private offline reader from a pinned workshop checkout."""
import json
import subprocess
import sys
from pathlib import Path

folder = Path(__file__).resolve().parent
repo = folder.parents[1]
data = json.loads((folder / "routes.json").read_text())
for station in data["nodes"].values():
    station["excerpts"] = []
    for path, symbol, start, end in station.pop("refs"):
        lines = subprocess.check_output(
            ["git", "-C", repo, "show", f"{data['revision']}:{path}"], text=True
        ).splitlines()
        assert 1 <= start <= end <= len(lines)
        station["excerpts"].append(dict(path=path, symbol=symbol, start=start, end=end,
                                        code="\n".join(lines[start-1:end])))
    for _, target in station["links"]:
        assert target in data["nodes"]
stations = [key for section in data["sections"] for key in section["stations"]]
assert sorted(stations) == sorted(data["nodes"])
site = Path(sys.argv[1])
palette = json.loads((site / "design/palette.json").read_text())
tokens = {"ground": palette["background"], **palette["colors"]}
data["layout"] = json.loads((folder / "layout.json").read_text())

for view in data["layout"]["views"]:
    for start, end, *_ in view["edges"]:
        assert start in view["stations"] and end in view["stations"]
        assert end in {target for _, target in data["nodes"][start]["links"]}
assert set(data["nodes"]) == set().union(*(view["stations"] for view in data["layout"]["views"]))
encoded = json.dumps(data, ensure_ascii=False).replace("<", r"\u003c")
reader = (folder / "reader.html").read_text().replace("/*DATA*/", encoded)
reader = reader.replace("/*PALETTE*/", ";".join(f"--{key}:{value}" for key, value in tokens.items()))
output = Path(sys.argv[2]) if len(sys.argv) > 2 else repo / "docs/project-map.html"
output.write_text(reader)
