"""python3 build.py -> deck.html (present this) and guide.html (study this). Edit content.py, never the output."""
import base64, html, re
from pathlib import Path
from content import SLIDES
here = Path(__file__).parent
read = lambda name: (here / name).read_text()
seconds = lambda text: sum(int(part) * unit for part, unit in zip(text.split(":"), (60, 1)))
clock = lambda total: f"{total // 60}:{total % 60:02d}"
plain = lambda text: re.sub(r"<[^>]+>", " ", text)

deck = read("engine.html")
sections = []
for number, slide in enumerate(SLIDES, 1):
    cue = f"<p><b>Cue: {slide['cue']}</b></p>" if slide.get("cue") else ""
    foot = "" if slide["label"] in ("Title", "Conclusion") else f' data-sec="{slide["who"].split()[0]}"'
    sections.append(f'<section class="slide" aria-label="{slide["label"]}" data-time="{slide["time"]}"{foot}{" data-extra" if slide.get("extra") else ""}>{slide["html"]}\n<aside class="notes"><p><b>{slide["who"]}</b></p>{cue}<p>{slide["say"]}</p></aside></section>')
data = lambda name: f"data:image/{'png' if name.endswith('png') else 'jpeg'};base64," + base64.b64encode((here / name).read_bytes()).decode()
deck = re.sub(r"<link [^>]*>\n|<!-- FONTS.*?-->\n", "", deck)
deck = deck.replace("<title>Deck title</title>", "<title>Everdawn: a security-first harness for AI coding agents</title>\n<meta name=\"claude:search\" content=\"Final slide deck about Everdawn by Brahim Chahba and Al Yassoul Siham, supervised by M. Behri Abdelkhalek. Covers the security problem of AI coding agents, what a harness is, history, state of the art, architecture, policy gate, sandbox, event log, checks, live demo, results and limits. Arrow keys move, N shows speaker notes. Also: slides, talk, defence.\">")
start, end = deck.index("/* DESIGN BRIEF"), deck.index("/* ===== 2. FIXED")
deck = deck[:start] + read("fonts.css") + read("theme.css") + deck[end:]
deck = deck.replace("</style>", read("extra.css") + "</style>", 1)
start, end = deck.index("<!-- 01 TITLE -->"), deck.index('</div></div>\n<div id="notes"')
deck = deck[:start] + "\n\n".join(sections) + "\n\n" + deck[end:]
for mark, name in (("@@SHOT@@", "mission-control.jpg"), ("@@ENSAH@@", "ENSAH_logo.png"), ("@@UNIV@@", "Universite_logo.png")): deck = deck.replace(mark, data(name))
deck = deck.replace("constructor(){", "constructor(){\n    if(new URLSearchParams(location.search).has('short'))document.querySelectorAll('.slide[data-extra]').forEach(s=>s.remove());", 1)
deck = deck[:start] + re.sub(r"(?<=\w)'(?=(?:s|t|re|ve|m|ll)\b)", "’", deck[start:])
deck = re.sub(r"@@LOGO:([\w-]+)@@", lambda m: "data:image/svg+xml;base64," + base64.b64encode((here / "logos" / f"{m[1]}.svg").read_bytes()).decode(), deck)
assert deck.count('<section class="slide"') == len(SLIDES)
(here / "deck.html").write_text(deck)

at, short, rows, parts = 0, 0, [], []
for number, slide in enumerate(SLIDES, 1):
    length = seconds(slide["time"])
    title = " ".join(html.unescape(plain(re.search(r"<h[12][^>]*>(.*?)</h[12]>", slide["html"], re.S).group(1))).split())
    who = slide["who"].split()[0].lower()
    short += 0 if slide.get("extra") else length
    words = len(plain(slide["say"]).split())
    print(f"{number:2} {clock(at)} {slide['time']} {words:4} words {words / (length or 1) * 60:4.0f}/min  {title}")
    rows.append(f'<tr><td>{clock(at)}</td><td><a href="#s{number}">{number}. {title}</a></td><td>{slide["who"]}</td><td>{slide["time"]}</td><td>{"" if slide.get("extra") else "yes"}</td></tr>')
    ask = "".join(f"<dt>{q}</dt><dd>{a}</dd>" for q, a in slide["ask"])
    cue = f'<p class="cue">{slide["cue"]}</p>' if slide.get("cue") else ""
    parts.append(f'<article id="s{number}" class="{who}"><header><h3>{number}. {title}</h3><p class="meta">{slide["who"]}, {slide["time"]} from {clock(at)}</p></header>{cue}<div class="two"><div><h4>Say</h4><p class="say">{slide["say"]}</p></div><div><h4>Understand</h4><p>{slide["know"]}</p>{ask and f"<h4>If they ask</h4><dl>{ask}</dl>"}</div></div></article>')
    at += length
print("total", clock(at), "short", clock(short)); assert short <= 600
page = read("guide.template.html").replace("@@ROWS@@", "".join(rows)).replace("@@PARTS@@", "".join(parts)).replace("@@TOTAL@@", clock(at)).replace("@@SHORT@@", clock(short)).replace("@@FONTS@@", read("fonts.css"))
(here / "guide.html").write_text(page)
