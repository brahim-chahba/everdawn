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
    foot = "" if number in (1, len(SLIDES)) else f' data-sec="{slide["who"].split()[0]}"'
    sections.append(f'<section class="slide" aria-label="{slide["label"]}" data-time="{slide["time"]}"{foot}>{slide["html"]}\n<aside class="notes"><p><b>{slide["who"]}</b></p>{cue}<p>{slide["say"]}</p></aside></section>')
shot = "data:image/jpeg;base64," + base64.b64encode((here / "mission-control.jpg").read_bytes()).decode()
deck = re.sub(r"<link [^>]*>\n|<!-- FONTS.*?-->\n", "", deck)
deck = deck.replace("<title>Deck title</title>", "<title>Everdawn: “Finished,” says the AI. Is it?</title>\n<meta name=\"claude:search\" content=\"Slide deck for a 10-minute team presentation of Everdawn, a control layer that checks AI coding agents. Twelve playful slides with sticky notes and named cursors cover the problem, key concepts, state of the art, how it works, results, limits and a live demo. Arrow keys move, N shows speaker notes. Also: slides, talk, pitch.\">")
start, end = deck.index("/* DESIGN BRIEF"), deck.index("/* ===== 2. FIXED")
deck = deck[:start] + read("fonts.css") + read("theme.css") + deck[end:]
deck = deck.replace("</style>", read("extra.css") + "</style>", 1)
start, end = deck.index("<!-- 01 TITLE -->"), deck.index('</div></div>\n<div id="notes"')
deck = deck[:start] + "\n\n".join(sections) + "\n\n" + deck[end:]
deck = deck.replace("@@SHOT@@", shot)
deck = deck[:start] + re.sub(r"(?<=\w)'(?=(?:s|t|re|ve|m|ll)\b)", "’", deck[start:])
assert deck.count('<section class="slide"') == len(SLIDES)
(here / "deck.html").write_text(deck)

at, rows, parts = 0, [], []
for number, slide in enumerate(SLIDES, 1):
    length = seconds(slide["time"])
    title = " ".join(html.unescape(plain(re.search(r"<h[12][^>]*>(.*?)</h[12]>", slide["html"], re.S).group(1))).split())
    who = slide["who"].split()[0].lower()
    words = len(plain(slide["say"]).split())
    print(f"{number:2} {clock(at)} {slide['time']} {words:4} words {words / length * 60:4.0f}/min  {title}")
    rows.append(f'<tr><td>{clock(at)}</td><td><a href="#s{number}">{number}. {title}</a></td><td>{slide["who"]}</td><td>{slide["time"]}</td></tr>')
    ask = "".join(f"<dt>{q}</dt><dd>{a}</dd>" for q, a in slide["ask"])
    cue = f'<p class="cue">{slide["cue"]}</p>' if slide.get("cue") else ""
    parts.append(f'<article id="s{number}" class="{who}"><header><h3>{number}. {title}</h3><p class="meta">{slide["who"]}, {slide["time"]} from {clock(at)}</p></header>{cue}<div class="two"><div><h4>Say</h4><p class="say">{slide["say"]}</p></div><div><h4>Understand</h4><p>{slide["know"]}</p><h4>If they ask</h4><dl>{ask}</dl></div></div></article>')
    at += length
print("total", clock(at)); assert at <= 600
page = read("guide.template.html").replace("@@ROWS@@", "".join(rows)).replace("@@PARTS@@", "".join(parts)).replace("@@TOTAL@@", clock(at)).replace("@@FONTS@@", read("fonts.css"))
(here / "guide.html").write_text(page)
