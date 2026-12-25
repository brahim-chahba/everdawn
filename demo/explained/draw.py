# Small helpers, so every diagram shares one geometry: 4 px grid, right-angle connectors, masked labels.
W, P, R, T = "var(--writer)", "var(--planner)", "var(--reviewer)", "var(--tester)"
def box(x, y, w, h, name, sub="", stroke="var(--ink)", fill="var(--card)", dash="", bold=1.5):
    cy = y + h / 2
    d = f' stroke-dasharray="{dash}"' if dash else ""
    subs = sub.split("|") if sub else []
    top = cy + 6 - 10 * len(subs)
    s = f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="8" fill="{fill}" stroke="{stroke}" stroke-width="{bold}"{d}/>'
    s += f'<text x="{x + w / 2}" y="{top}" class="n" text-anchor="middle">{name}</text>'
    for i, line in enumerate(subs): s += f'<text x="{x + w / 2}" y="{top + 21 + 18 * i}" class="s" text-anchor="middle">{line}</text>'
    return s
def zone(x, y, w, h, name, stroke="var(--planner)", fill="var(--zone)", dash="7 5"):
    return f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="10" fill="{fill}" stroke="{stroke}" stroke-width="1.5" stroke-dasharray="{dash}"/><text x="{x + 18}" y="{y + 27}" class="z" fill="{stroke}">{name}</text>'
def line(d, kind="", dash=False):
    colour = "var(--writer)" if kind == "hot" else "var(--soft)"
    dashes = ' stroke-dasharray="6 5"' if dash else ""
    return f'<path d="{d}" fill="none" stroke="{colour}" stroke-width="{2 if kind == "hot" else 1.6}"{dashes} marker-end="url(#{"hot" if kind == "hot" else "arr"})"/>'
def label(x, y, text, anchor="middle", hot=False, bg="var(--zone)"):
    w = len(text) * 7.6 + 10
    left = x - w / 2 if anchor == "middle" else x - 5 if anchor == "start" else x - w + 5
    fill = ' fill="var(--writer)"' if hot else ""
    return f'<rect x="{left:.0f}" y="{y - 14}" width="{w:.0f}" height="19" fill="{bg}"/><text x="{x}" y="{y}" class="l"{fill} text-anchor="{anchor}">{text}</text>'
def figure(slug, w, h, title, desc, body, caption):
    head = "".join(f'<marker id="{i}-{slug}" markerWidth="9" markerHeight="8" refX="8" refY="4" orient="auto"><path d="M0 0L9 4L0 8z" fill="{c}"/></marker>' for i, c in (("arr", "var(--soft)"), ("hot", "var(--writer)")))
    body = body.replace("url(#arr)", f"url(#arr-{slug})").replace("url(#hot)", f"url(#hot-{slug})")
    return f'<figure><div class="pan" tabindex="0" role="region" aria-label="Diagram: {title}"><svg viewBox="0 0 {w} {h}" width="{w}" height="{h}" style="min-width:{w * .8:.0f}px" role="img" aria-labelledby="{slug}-title {slug}-desc"><title id="{slug}-title">{title}</title><desc id="{slug}-desc">{desc}</desc><defs>{head}</defs>{body}</svg></div><figcaption>{caption}</figcaption></figure>'

# 1. Model, agent, harness: each contains the one before.
a = ""
for x, y, head in ((4, 84, "Model"), (236, 84, "Agent"), (572, 36, "Harness")): a += f'<text x="{x}" y="{y}" class="h">{head}</text>'
a += box(4, 100, 200, 152, "Model", "text in, text out")
a += line("M364 160 H412") + line("M412 188 H364") + box(252, 132, 112, 84, "Model") + box(412, 132, 112, 84, "Tools", "read, write,|run") + '<rect x="236" y="100" width="304" height="152" rx="10" fill="none" stroke="var(--writer)" stroke-width="2"/>'
a += '<rect x="572" y="52" width="424" height="260" rx="12" fill="var(--zone)" stroke="var(--planner)" stroke-width="2"/>'
a += '<rect x="632" y="100" width="304" height="108" rx="10" fill="var(--ground)" stroke="var(--writer)" stroke-width="2"/>' + line("M760 142 H808") + line("M808 168 H760") + box(648, 116, 112, 76, "Model") + box(808, 116, 112, 76, "Tools")
for i, t in enumerate(("Rules", "Sandbox", "Log", "Checks")): a += box(588 + i * 100, 240, 92, 48, t, stroke="var(--planner)", fill="var(--ground)")
AGENT = figure("agent", 1000, 320, "Model, agent and harness", "A model only writes text. An agent is a model that uses tools in a loop. A harness surrounds the agent with rules, a sandbox, a log and checks.", a, "Each one contains the one before. Everdawn is the outer box: a harness.")

# 2. Architecture
b = zone(228, 24, 512, 496, "Everdawn")
b += line("M172 108 H256") + label(200, 94, "TASK", bg="var(--ground)")
b += line("M456 92 H788") + label(622, 78, "WHAT IT NEEDS TO KNOW") + line("M788 128 H456", "hot") + label(622, 150, "ONE PROPOSED ACTION", hot=True)
b += line("M400 148 V212", "hot") + label(412, 184, "MAY I?", "start", True) + line("M312 212 V148", dash=True) + label(300, 184, "NO", "end")
b += line("M356 288 V380") + label(368, 340, "YES", "start")
b += line("M456 250 H528") + line("M456 420 H528") + line("M172 420 H256") + label(200, 406, "COPY", bg="var(--ground)")
b += box(12, 72, 160, 72, "You", "give the task,|decide at the end") + box(12, 384, 160, 72, "Your project", "never changed")
b += box(256, 72, 200, 76, "Agent loop", "asks, acts, tries again") + box(256, 212, 200, 76, "Gate", "is this allowed?", W, "var(--hot)", bold=2.5)
b += box(256, 380, 200, 84, "Sandbox", "works on a private copy,|no internet", T, dash="7 5") + box(528, 212, 188, 76, "Log", "every step, sealed") + box(528, 380, 188, 84, "Checks", "your tests, then|fresh agents", R)
b += box(788, 72, 160, 76, "AI model", "Claude, Codex,|or another")
ARCH = figure("arch", 960, 536, "Everdawn's parts", "You give a task to Everdawn. Its agent loop asks an AI model, which proposes one action. A gate allows or refuses it. Allowed commands run in a sandbox on a private copy. A log records every step and checks judge the finished work.", b, "The AI model is outside the box. It can only propose; everything it wants passes the gate.")

# 3. Sandbox: what a command can see
c = '<rect x="4" y="4" width="952" height="352" rx="12" fill="none" stroke="var(--line)" stroke-width="2"/><text x="24" y="34" class="z" fill="var(--soft)">Your computer</text>'
for i, (n, s) in enumerate((("Your files", "home folder, photos"), ("Passwords, keys", "never passed in"), ("The internet", "no connection"), ("Other programs", "not visible"))):
    y = 56 + i * 72
    c += box(28, y, 208, 56, n, s, "var(--line)")
    c += f'<path d="M340 {y + 28} H248" fill="none" stroke="var(--soft)" stroke-width="1.6" stroke-dasharray="6 5"/><g stroke="var(--writer)" stroke-width="4" stroke-linecap="round"><path d="M284 {y + 18}l20 20M304 {y + 18}l-20 20"/></g>'
c += f'<rect x="352" y="32" width="576" height="300" rx="12" fill="var(--cool)" stroke="{T}" stroke-width="3"/><text x="376" y="66" class="z" fill="{T}">Sandbox: a closed room, made new for each command</text>'
c += box(376, 92, 248, 88, "A copy of the project", "in memory, with a size limit") + box(656, 92, 248, 88, "Basic programs", "to use, not to change")
c += box(376, 204, 248, 104, "The command", "for example: run the tests", W, bold=2.5) + box(656, 204, 248, 104, "Limits", "60 seconds, 2 GB memory,|256 processes")
SANDBOX = figure("sandbox", 960, 360, "What a command can see", "A command runs in a closed room with a copy of the project and basic programs. Your files, passwords, the internet and other programs are out of reach.", c, "The four things on the left do not exist inside the room, so a command can't even ask for them.")

# 4. Team
d = line("M176 180 H256") + label(216, 166, "PLAN", bg="var(--ground)") + line("M456 180 H528") + label(492, 166, "DONE", bg="var(--ground)")
d += line("M632 144 V104 Q632 96 640 96 H700") + line("M632 216 V256 Q632 264 640 264 H700")
d += line("M884 84 H916 Q924 84 924 92 V140") + line("M884 276 H916 Q924 276 924 268 V220")
d += line("M964 180 H976 Q984 180 984 188 V344 Q984 352 976 352 H364 Q356 352 356 344 V228", "hot", True) + label(576, 340, "REJECTED: REPAIR IT, AT MOST TWICE", hot=True, bg="var(--ground)")
d += box(8, 144, 168, 72, "Planner", "reads, makes a plan", P) + box(256, 136, 200, 88, "Writer", "the only one who can|change the code", W, "var(--hot)", bold=2.5)
d += box(528, 144, 140, 72, "Your tests", "run first") + box(700, 52, 184, 88, "Reviewer", "checks every|written rule", R) + box(700, 220, 184, 88, "Tester", "runs it and tries|to break it", T)
d += f'<text x="924" y="176" class="n" text-anchor="middle">Both</text><text x="924" y="198" class="n" text-anchor="middle">accept?</text>'
TEAM = figure("team", 992, 372, "The team of agents", "The planner hands a plan to the writer. Your tests run, then the reviewer and tester judge the work separately. Rejected work returns to the writer at most twice.", d, "Reviewer and tester start fresh. They see the task and the result, never the writer's explanations. If both accept, the result comes to you.")

# 5. Where it fits
q = '<path d="M80 388 V28" stroke="var(--ink)" stroke-width="1.6" marker-end="url(#arr)"/><path d="M80 388 H940" stroke="var(--ink)" stroke-width="1.6" marker-end="url(#arr)"/><path d="M508 40 V388M80 212 H924" stroke="var(--line)" stroke-width="1.5"/>'
q += '<rect x="512" y="40" width="412" height="168" rx="8" fill="var(--good)"/><text x="532" y="68" class="z" fill="var(--reviewer)">Use Everdawn</text><text x="100" y="68" class="z" fill="var(--soft)">Write the rules first</text><text x="100" y="240" class="z" fill="var(--soft)">Any AI chat will do</text><text x="532" y="240" class="z" fill="var(--soft)">A simple agent is enough</text>'
for x, y, t, f in ((560, 104, "Fix a price rule that is written down", 1), (560, 140, "Tidy up code that handles money", 1), (560, 176, "Work where someone asks for proof", 1), (120, 120, "“Make the login better”", 0), (120, 156, "A big redesign with open questions", 0), (120, 292, "Try out an idea for an afternoon", 0), (560, 292, "Rename a button, fix a typo", 0)):
    q += f'<circle cx="{x}" cy="{y - 5}" r="6" fill="{R if f else "var(--soft)"}"/><text x="{x + 16}" y="{y}" class="s2">{t}</text>'
q += '<text x="80" y="18" class="l" text-anchor="middle">COST OF A MISTAKE</text><text x="932" y="414" class="l" text-anchor="end">HOW CLEARLY THE TASK IS DESCRIBED</text>'
FIT = figure("fit", 960, 424, "Where Everdawn fits", "Everdawn is worth it when the task is clearly described and a mistake is expensive.", q, "Our own judgement, not a measurement. Checking costs time and tokens, so it pays where a mistake costs more.")

# 6. Vision: optimal state
v = zone(180, 24, 576, 400, "Everdawn")
v += line("M148 200 H208") + line("M320 200 H344 Q352 200 352 192 V112 Q352 104 360 104 H384") + line("M320 212 H384") + line("M320 224 H344 Q352 224 352 232 V312 Q352 320 360 320 H384")
v += line("M544 104 H568 Q576 104 576 112 V192 Q576 200 584 200 H604") + line("M544 212 H604") + line("M544 320 H568 Q576 320 576 312 V232 Q576 224 584 224 H604")
v += line("M732 212 H796") + line("M876 260 V456 Q876 464 868 464 H272 Q264 464 264 456 V264", "hot", True) + label(570, 452, "WHAT PEOPLE CHANGED TEACHES THE NEXT RUN", hot=True, bg="var(--ground)")
v += box(4, 160, 144, 88, "Many wishes", "issues, ideas,|bug reports") + box(208, 164, 112, 96, "Split", "into separate|tasks", P)
for y, n in ((68, "Team 1"), (176, "Team 2"), (284, "Team 3")): v += box(384, y, 160, 72, n, "writes and checks", W, bold=2)
v += box(604, 164, 128, 96, "Combine", "merge and|test again", R) + box(796, 164, 156, 96, "A person", "reads the evidence,|decides", "var(--ink)", "var(--good)", bold=2.5)
VISION = figure("vision", 960, 484, "The vision", "Many wishes are split into tasks. Several teams write and check in parallel. Everdawn combines and tests the results. A person decides, and that decision teaches the next run.", v, "The goal we work towards. Today, one team works on one task, and a person moves the result by hand.")
