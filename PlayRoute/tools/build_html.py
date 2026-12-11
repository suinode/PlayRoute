"""Build a self-contained, offline PlayRoute HTML from the six local bundles."""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
def read(path):
    return (ROOT / path).read_text(encoding="utf-8")

def build():
    manifest = json.loads(read("data/manifest.json"))
    regions = {}
    for region in manifest["regions"]:
        files = region["files"]
        regions[region["id"]] = {
            key: json.loads(read(Path("data") / files[key])) for key in ("places", "graph")
        }
    payload = json.dumps({"manifest": manifest, "regions": regions}, ensure_ascii=False,
                         separators=(",", ":")).replace("<", r"\u003c")
    page = read("src/page.html").replace("/*__CSS__*/", read("src/style.css"))
    page = page.replace("/*__DATA__*/", "const PLAYROUTE = " + payload + ";")
    page = page.replace("/*__PLANNER__*/", read("src/planner.js") + "\n" + read("src/origin.js"))
    page = page.replace("/*__UI__*/", read("src/map.js") + "\n" + read("src/ui.js"))
    (ROOT / "PlayRoute_v3.html").write_text(page, encoding="utf-8")

if __name__ == "__main__":
    build()
