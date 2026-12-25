"""python3 build.py -> index.html. Text lives in page.html, diagrams in draw.py."""
import base64, hashlib, json, re
from pathlib import Path
import draw
here = Path(__file__).parent
texts = ["Read docs/pricing.md", "Changed src/price.js", "Ran the tests: passed", "Reviewer accepted"]
hashes, previous = [], "0" * 64
for text in texts:
    previous = hashlib.sha256((previous + text).encode()).hexdigest(); hashes.append(previous)
chain = "".join(f'<div class="link"><label for="e{i}">Entry {i + 1}</label><input id="e{i}" value="{t}" autocomplete="off"><p>Before it: <code>{(hashes[i - 1] if i else "0" * 64)[:10]}</code></p><p>Sealed as: <code>{hashes[i][:10]}</code></p><p>Now gives: <code class="is">{hashes[i][:10]}</code></p></div>' for i, t in enumerate(texts))
page = (here / "page.html").read_text()
for name in ("AGENT", "ARCH", "SANDBOX", "TEAM", "FIT", "VISION"): page = page.replace(f"@@{name}@@", getattr(draw, name))
page = page.replace("@@CHAIN@@", chain).replace("@@TEXTS@@", json.dumps(texts)).replace("@@HASHES@@", json.dumps(hashes)).replace("@@FONTS@@", (here.parent / "presentation/fonts.css").read_text())
page = page.replace("@@SHOT@@", "data:image/jpeg;base64," + base64.b64encode((here.parent / "presentation/mission-control.jpg").read_bytes()).decode())
assert "@@" not in re.sub(r"base64,[^)\"]+", "", page)
(here / "index.html").write_text(page)
