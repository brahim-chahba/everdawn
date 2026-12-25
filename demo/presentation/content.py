# The one source of the talk: slides, what we say, and what the team should know.
P, W, R, T = "#7446F0", "#E2401B", "#14803C", "#0B74AE"  # planner, writer, reviewer, tester

def cursor(name, colour, x, y, d=2, extra=""):
    return (f'<div class="cur reveal" style="--c:{colour};left:{x}px;top:{y}px;--d:{d}" {extra}><svg width="34" height="38" viewBox="0 0 34 38"><path d="M3 3L31 17L18 21L12 34Z" fill="{colour}" stroke="#fff" stroke-width="2.5" stroke-linejoin="round"/></svg><b>{name}</b></div>')

def flag(name, colour):
    return f'<span class="flag" style="--c:{colour}">{name}</span>'

MARK = '<defs><marker id="ah{0}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="{1}"/></marker></defs>'
HANDLES = '<i></i><i></i><i></i><i></i>'

SLIDES = [
dict(label="Title", who="Siham", time="0:20", html=f'''
  <div class="frame center">
    <h1 class="reveal">“Finished,”<br>says the AI.<br><span class="accent">Is it?</span></h1>
    <p class="lead reveal" style="--d:2;margin-top:24px">Everdawn lets AI agents write code, and checks what they did.</p>
    <p class="reveal" style="--d:3;font-size:30px;color:var(--ink)"><b>Siham</b> and <b>Brahim</b></p>
  </div>
  <div class="note big-note reveal" style="--d:3;left:1210px;top:300px;--r:3deg;background:#FDE68A"><div class="select">{HANDLES}Finished!</div></div>
  {cursor("Writer", W, 1590, 520, 5)}{cursor("Reviewer", R, 1130, 700, 8)}''',
 say="Good morning. An AI agent just wrote some code for us, and it left this note: “Finished.” Our whole project is about one question. Is it? I'm Siham, this is Brahim, and we built Everdawn.",
 know="Everdawn is a control layer around AI coding agents. It doesn't replace Claude or Codex. It runs them under rules, checks their work and keeps a record.",
 ask=[("What does the name mean?", "It is the project's name, not a technical term. Say so and move on.")]),

dict(label="The problem: trust", who="Siham", time="0:40", html='''
  <div class="frame">
    <h2 class="reveal">More developers distrust AI's answers than trust them</h2>
    <div class="grid-2" style="grid-template-columns:1fr 1fr">
      <div class="reveal" style="--d:1"><div class="big" data-count="46" data-suffix="%">46%</div><p style="font-size:38px;margin-top:34px"><b>distrust</b> the accuracy of AI tools</p></div>
      <div class="reveal" style="--d:3"><div class="big" style="color:var(--ink);font-size:180px" data-count="33" data-suffix="%">33%</div><p style="font-size:38px;margin-top:34px"><b>trust</b> it</p></div>
    </div>
    <p class="src reveal" style="--d:4">Stack Overflow Developer Survey 2025, question on the accuracy of AI output</p>
  </div>''',
 say="Developers use AI every day, but look at this. In the Stack Overflow survey, forty-six percent distrust the accuracy of AI tools. Only thirty-three percent trust it. The code often looks right, and that's exactly the problem. Someone still has to find out whether it is right, and today that someone is you.",
 know="The two numbers don't add up to 100 because the rest neither trust nor distrust it. This is the 2025 survey, with about 33,000 answers to this question. We say “distrust the accuracy”, not “refuse to use AI”.",
 ask=[("Is there a newer survey?", "Yes, 2026. We did not find this same distrust figure in it, so we quote 2025.")]),

dict(label="The problem: three failures", who="Siham", time="0:50", html=f'''
  <div class="frame">
    <h2 class="reveal">An agent can fail us in three ways</h2>
    <div class="notes3">
      <div class="note" data-step="1" style="--r:-2deg;background:#FDE68A"><h3>It says “finished” too early</h3><p>In one of our tests, the first “finished” was wrong 3 times out of 3.</p></div>
      <div class="note" data-step="2" style="--r:1.5deg;background:#FBCFC2"><h3>It reaches too far</h3><p>In July 2026, researchers got out of the sandboxes of four well-known coding agents.</p></div>
      <div class="note" data-step="3" style="--r:-1deg;background:#C9E8FB"><h3>It leaves no proof</h3><p>Its own summary is a claim. It isn't evidence.</p></div>
    </div>
    <p class="src reveal" style="--d:2">Our template test, Claude Haiku 5.5, 24 Dec 2026. Pillar Security, 20 July 2026: Cursor, Codex, Gemini CLI, Antigravity</p>
  </div>''',
 say="And an agent doesn't only talk. It acts, and it can fail us in three ways. One: it says “finished” too early. In one of our tests, that was wrong three times out of three. Two: it reaches too far. This July, researchers got out of the sandboxes of four well-known coding agents. Three: it leaves no proof. Its own summary is a claim, not evidence.",
 know="These three failures are the backbone of the talk: checking answers the first, the gate and sandbox answer the second, and the log answers the third. The July escapes worked because the agent wrote a harmless-looking file that a trusted program outside the sandbox later ran. Several were fixed by the vendors. We found and closed a hole of the same kind in Everdawn.",
 ask=[("Which test was 3 out of 3?", "Building a small template language from written rules, with Claude Haiku 5.5. Three attempts. The reviewer rejected four wrong versions in total, because one attempt needed two repairs."),
      ("Are those four products unsafe?", "We don't claim that. Several holes were fixed. The lesson is that any agent can find a way around, so you need more than one barrier.")]),

dict(label="Concepts", who="Siham", time="0:50", html=f'''
  <div class="frame">
    <h2 class="reveal">The model proposes. The harness decides.</h2>
    <div class="grid-2" style="grid-template-columns:900px 1fr;gap:70px">
      <svg viewBox="0 0 900 600" width="900" height="600" aria-label="A harness surrounds the model, its loop and the sandbox">{MARK.format("c", W)}
        <g data-step="3"><rect x="14" y="14" width="872" height="572" rx="30" fill="#F1EDFF" stroke="{P}" stroke-width="4"/><text x="50" y="76" class="t1" fill="{P}">Harness</text></g>
        <g data-step="4"><rect x="500" y="130" width="340" height="400" rx="24" fill="#E3F3FC" stroke="{T}" stroke-width="4" stroke-dasharray="14 10"/><text x="670" y="186" class="t1" text-anchor="middle" fill="{T}">Sandbox</text></g>
        <g data-step="1"><circle cx="230" cy="330" r="130" fill="#fff" stroke="#111" stroke-width="4"/><text x="230" y="344" class="t1" text-anchor="middle">Model</text></g>
        <g data-step="2"><rect x="550" y="260" width="240" height="140" rx="20" fill="#fff" stroke="#111" stroke-width="4"/><text x="670" y="344" class="t1" text-anchor="middle">Tools</text>
          <path d="M320 225 C400 160 500 190 560 250" fill="none" stroke="{W}" stroke-width="6" marker-end="url(#ahc)"/><path d="M560 412 C500 480 400 500 326 428" fill="none" stroke="{W}" stroke-width="6" marker-end="url(#ahc)"/>
          <text x="425" y="150" class="t2" text-anchor="middle" fill="{W}">acts</text><text x="365" y="540" class="t2" text-anchor="middle" fill="{W}">sees the result</text></g>
      </svg>
      <dl class="terms">
        <div data-step="1"><dt>Model</dt><dd>Writes text. It can't do anything alone.</dd></div>
        <div data-step="2"><dt style="color:{W}">Agent</dt><dd>A model in a loop: act, look, try again.</dd></div>
        <div data-step="3"><dt style="color:{P}">Harness</dt><dd>Everything around it: rules, tools, memory, checks.</dd></div>
        <div data-step="4"><dt style="color:{T}">Sandbox</dt><dd>A closed room where its commands run.</dd></div>
      </dl>
    </div>
  </div>''',
 say="Four words and you'll understand everything today. A model only writes text. Put it in a loop with tools, so it acts, looks at the result and tries again, and you have an agent. Everything around that agent is the harness: the rules, the tools, the memory, the checks. And the sandbox is a closed room where its commands run. Everdawn is a harness. The model proposes. The harness decides.",
 know="A useful picture: the model is a talented new intern, the harness is the company around them. The intern may suggest anything. The company decides who gets a key, and checks the work before it ships. A tool call is a request, not an order that the computer must obey.",
 ask=[("Is Claude Code a harness too?", "Yes. Claude Code and Codex each have their own harness. Everdawn adds one set of rules above different models, so the same limits and checks apply whichever one you use."),
      ("Is the sandbox a virtual machine?", "No. It uses Linux namespaces, without root rights. That is lighter, but a flaw in the Linux kernel could break it.")]),

dict(label="State of the art", who="Siham", time="0:45", html=f'''
  <div class="frame">
    <h2 class="reveal" style="max-width:28ch">Agents got stronger. More agents isn't automatically better.</h2>
    <div class="line">
      <div data-step="1"><b class="yr">2022</b><i style="background:{P}"></i><h3>ReAct</h3><p>Models learn to think, act and look, in turns.</p></div>
      <div data-step="2"><b class="yr">2024</b><i style="background:{T}"></i><h3>SWE-agent</h3><p>Better tools around the model give better code.</p></div>
      <div data-step="3"><b class="yr">2026</b><i style="background:{R}"></i><h3>Agent teams</h3><p>Claude Code can run several agents that share a task list. Still experimental.</p></div>
      <div data-step="4"><b class="yr">Oct 2026</b><i style="background:{W}"></i><h3 class="accent">1.8 to 5.1× the cost</h3><p>Teams in a 50-app test. Clearly better in 1 of 4 comparisons.</p></div>
    </div>
    <p class="src reveal" style="--d:2">arXiv 2210.03629 and 2405.15793 · Claude Code documentation · Vals AI, “Do Agent Teams Pay Off?”, 9 Oct 2026</p>
  </div>''',
 say="Where is the field? In 2022, ReAct taught models to think, act and look. In 2024, SWE-agent showed that better tools around the model give better code. Now we have teams of agents. But in October, Vals AI tested teams on fifty apps. They cost up to five times more, and were clearly better in only one of four comparisons. So we didn't ask “how many agents?” We asked “who checks them?” Brahim?",
 know="Position us honestly: big products are ahead of us in apps, integrations and experience. We now have parallel writers and pull requests too, but have not measured the parallel writers yet. Our focus is control and evidence. “Clearly better” on the slide means statistically significant.",
 ask=[("What is different from Claude Code or Codex?", "We can run them inside Everdawn. We add the same rules for every model, a check by a fresh agent, a record that shows tampering, and switching models in the middle of a task."),
      ("Can it do what Claude Code teams and Devin do?", "Partly. Claude Code has agent teams with a shared task list, still experimental. Devin runs many sessions in parallel and turns Linear and Jira tickets into pull requests. Everdawn now has 2 to 4 parallel writers, splits and merges the work, and goes from a GitHub issue to a pull request. It has no Linear or Jira, and theirs are more mature."),
      ("Why didn't you compare with them?", "We haven't yet. It is our next measurement. We only compared Everdawn with itself.")]),

dict(label="How Everdawn works", who="Brahim", time="0:55", html=f'''
  <div class="frame">
    <h2 class="reveal">Every action goes through one gate</h2>
    <svg viewBox="0 0 1664 640" width="1664" height="640" aria-label="The model proposes, the gate decides, the sandbox runs, the log records, and the result returns to the model">{MARK.format("d", "#111")}{MARK.format("e", W)}
      <g><circle cx="170" cy="240" r="140" fill="#FFF1ED" stroke="{W}" stroke-width="5"/><text x="170" y="232" class="t1" text-anchor="middle">AI model</text><text x="170" y="282" class="t2" text-anchor="middle">proposes</text></g>
      <g data-step="1"><path d="M322 240 H448" stroke="#111" stroke-width="5" marker-end="url(#ahd)"/><path d="M620 80 L780 240 L620 400 L460 240Z" fill="#F1EDFF" stroke="{P}" stroke-width="5" stroke-linejoin="round"/><text x="620" y="232" class="t1" text-anchor="middle">Gate</text><text x="620" y="282" class="t2" text-anchor="middle">allowed?</text></g>
      <g data-step="2"><path d="M792 240 H908" stroke="#111" stroke-width="5" marker-end="url(#ahd)"/><rect x="920" y="110" width="300" height="260" rx="28" fill="#E3F3FC" stroke="{T}" stroke-width="5" stroke-dasharray="16 11"/><text x="1070" y="206" class="t1" text-anchor="middle">Sandbox</text><text x="1070" y="258" class="t2" text-anchor="middle">a copy of the code,</text><text x="1070" y="298" class="t2" text-anchor="middle">no internet</text></g>
      <g data-step="3"><path d="M1232 240 H1338" stroke="#111" stroke-width="5" marker-end="url(#ahd)"/><g fill="#E6F6EB" stroke="{R}" stroke-width="5"><rect x="1350" y="120" width="290" height="70" rx="14"/><rect x="1350" y="205" width="290" height="70" rx="14"/><rect x="1350" y="290" width="290" height="70" rx="14"/></g><text x="1495" y="167" class="t2" text-anchor="middle">step 1, sealed</text><text x="1495" y="252" class="t2" text-anchor="middle">step 2, sealed</text><text x="1495" y="337" class="t2" text-anchor="middle">step 3, sealed</text><text x="1495" y="88" class="t1" text-anchor="middle">Log</text></g>
      <g data-step="4"><path d="M1070 384 V500 Q1070 540 1030 540 H210 Q170 540 170 500 V396" fill="none" stroke="{W}" stroke-width="5" marker-end="url(#ahe)"/><text x="620" y="600" class="t2" text-anchor="middle" fill="{W}">result or error goes back, so it can correct itself</text></g>
    </svg>
  </div>''',
 say="Thank you, Siham. Here is Everdawn in one picture. The model can only propose one action at a time. The gate asks: is this allowed for this task? If yes, a command runs in the sandbox, on a copy of your code, without internet. Every step goes into a log, and each entry seals the one before, so a later change shows. Then the result, or the error, goes back to the model so it can correct itself. Your original code is never touched.",
 know="The gate is ordinary code, not an AI, so nobody can talk it out of its rules. There are four permission levels: read-only, edit, test and network-approved. An agent working on its own never gets internet access. “Sealed” means each log entry contains a fingerprint (hash) of the previous one, like links in a chain.",
 ask=[("Can someone fake the log?", "A changed entry is detected. Someone who controls the whole computer could rebuild the entire chain, so we say “tamper-evident”, not “tamper-proof”."),
      ("How does the AI get its answers without internet?", "Everdawn talks to the AI provider. The commands the agent runs are what have no internet.")]),

dict(label="The team", who="Brahim", time="0:40", html=f'''
  <div class="frame">
    <h2 class="reveal">Four agents, and normally only one may write</h2>
    <svg viewBox="0 0 1664 640" width="1664" height="640" aria-label="Planner to writer, then reviewer and tester check, and rejected work returns to the writer">{MARK.format("f", "#111")}{MARK.format("g", W)}
      <g data-step="1"><rect x="10" y="220" width="330" height="190" rx="26" fill="#F1EDFF"/><text x="175" y="300" class="t1" text-anchor="middle" fill="{P}">Planner</text><text x="175" y="354" class="t2" text-anchor="middle">reads, then plans</text></g>
      <g data-step="2"><path d="M352 315 H468" stroke="#111" stroke-width="5" marker-end="url(#ahf)"/><rect x="480" y="195" width="370" height="240" rx="26" fill="#FFE4DC" stroke="{W}" stroke-width="6"/><text x="665" y="300" class="t1" text-anchor="middle" fill="{W}">Writer</text><text x="665" y="354" class="t2" text-anchor="middle">the only one who can</text><text x="665" y="394" class="t2" text-anchor="middle">change the code</text></g>
      <g data-step="3"><path d="M862 270 C930 240 950 170 1018 148" fill="none" stroke="#111" stroke-width="5" marker-end="url(#ahf)"/><path d="M862 360 C930 390 950 460 1018 482" fill="none" stroke="#111" stroke-width="5" marker-end="url(#ahf)"/>
        <rect x="1030" y="50" width="390" height="190" rx="26" fill="#E6F6EB"/><text x="1225" y="130" class="t1" text-anchor="middle" fill="{R}">Reviewer</text><text x="1225" y="184" class="t2" text-anchor="middle">checks every rule</text>
        <rect x="1030" y="390" width="390" height="190" rx="26" fill="#E3F3FC"/><text x="1225" y="470" class="t1" text-anchor="middle" fill="{T}">Tester</text><text x="1225" y="524" class="t2" text-anchor="middle">runs it to break it</text></g>
      <g data-step="4"><path d="M1090 252 V300 Q1090 315 1070 315 H866" fill="none" stroke="{W}" stroke-width="5" stroke-dasharray="14 10" marker-end="url(#ahg)"/><text x="1115" y="326" class="t2" fill="{W}">rejected: repair it, at most twice</text></g>
    </svg>
  </div>''',
 say="Inside that gate, four agents can work together. The planner reads and plans. The writer is the only one who can change the code. Then the reviewer checks it against every written rule, and the tester tries to break it. They start fresh: they never see the writer's excuses. If one of them says no, the work goes back, at most twice. After that, Everdawn reports failure honestly.",
 know="Your own test command runs before the two checkers. Reviewer and tester work at the same time, each on a throwaway copy, and both must accept. Having one writer avoids two agents overwriting each other. That is the normal case. For large tasks, --parallel gives 2 to 4 writers their own copies and merges the parts; we have not measured yet whether it pays.",
 ask=[("Can several agents write at once?", "Not yet. Splitting work between writers and merging it is on our list, after a pilot."),
      ("Why do the checkers not see the plan?", "So they don't inherit its mistakes. They see the task and the result, nothing else.")]),

dict(label="Tools and method", who="Brahim", time="0:30", html=f'''
  <div class="frame">
    <h2 class="reveal">A small toolbox and three strict habits</h2>
    <div class="grid-2" style="align-items:start;grid-template-columns:1fr 1fr;gap:90px;margin-top:110px">
      <div class="reveal" style="--d:1"><h3 style="margin-bottom:30px">What we used</h3><div class="chips"><span>JavaScript on Node.js</span><span>Git</span><span>Linux namespaces</span><span>Claude and Codex SDKs</span><span>Cloud AI APIs</span><span>Obsidian for notes</span></div></div>
      <ol class="habits">
        <li data-step="1"><b>Attack it first.</b> We reproduce a threat, then fix it, then add a test.</li>
        <li data-step="2"><b>Measure before and after.</b> Hidden checks decide, not the agent.</li>
        <li data-step="3"><b>Keep only what pays off.</b> A feature without proof stays optional.</li>
      </ol>
    </div>
  </div>''',
 say="The toolbox is small: JavaScript, Git, and the isolation that Linux already has. The method matters more. We attack our own system first, then fix it. We measure before and after, with hidden checks the agent never sees. And a feature that doesn't prove itself stays optional.",
 know="Why JavaScript? The Claude and Codex packages exist for it, so one language covers the program. Our research recommended TypeScript; we chose plain JavaScript to avoid a build step, and moving to TypeScript is an option. The source is about 2,800 lines, with 123 automated tests. We track 28 threats and gaps: 1 is open and 1 risk is accepted.",
 ask=[("Why not Python or Rust?", "Python would work too. Rust is safer and faster, but slower to build with. The sandbox part could move to Rust later."),
      ("Does it only work on JavaScript projects?", "No, on any Git project whose checks can run in the sandbox. Checks that need installed packages in ignored folders, such as node_modules, don't work yet.")]),

dict(label="Results", who="Brahim", time="0:50", cue="Siham starts the live run now (runbook, step 2)", html=f'''
  <div class="frame">
    <h2 class="reveal" style="max-width:30ch">Seeing its own errors took the agent from 14 to 23 solved, out of 24</h2>
    <div class="grid-2" style="grid-template-columns:1060px 1fr;gap:80px">
      <div class="bars">
        <div class="bar reveal" style="--d:1"><span>Stops at the first error</span><div class="t"><i style="--w:58.3%;background:#B9B9C2"></i></div><b>14</b></div>
        <div class="bar reveal" style="--d:2"><span><b>Sees its errors</b></span><div class="t"><i style="--w:95.8%"></i></div><b class="accent">23</b></div>
        <div class="bar reveal" style="--d:3"><span>Plus a reviewer</span><div class="t"><i style="--w:100%;background:{R}"></i></div><b>24</b></div>
      </div>
      <div class="note" data-step="1" style="position:relative;--r:2deg;background:#CDEFD6;width:100%"><p style="font:800 96px/1 var(--f-disp);color:{R}">44 of 48</p><p style="margin-top:18px">planted bugs caught by the reviewer. It wrongly rejected 2 of 24 correct changes.</p></div>
    </div>
    <p class="src reveal" style="--d:4">Our own small tasks, 23 and 24 Dec 2026, model SubQ. 8 tasks × 3 attempts. 14 vs 23: p = 0.004. 23 vs 24 is one attempt, so no proof.</p>
  </div>''',
 say="Does it help? We gave an agent eight tasks, three times each. When it stopped at its first error, it solved fourteen of twenty-four. When Everdawn showed it the error and let it try again, twenty-three. That is very unlikely to be luck. Then we planted forty-eight bugs, and the reviewer caught forty-four. And remember the test where “finished” was wrong three times? The reviewer caught every wrong version, and the writer repaired it.",
 know="The jump from 14 to 23 is our strongest result. The step from 23 to 24 proves nothing: it is a single attempt. The reviewer's instructions were tuned on the same planted bugs, so new bugs are needed to confirm 44 of 48. “p = 0.004” means: if both ways were equally good, a gap this large would appear about 4 times in 1,000.",
 ask=[("How do you know a task is solved?", "A hidden test decides. The agent never sees it."),
      ("Which model?", "SubQ for these numbers. The three wrong “finished” claims came from Claude Haiku 5.5.")]),

dict(label="Limits", who="Siham", time="0:25", html=f'''
  <div class="frame">
    <h2 class="reveal">What we can't claim yet</h2>
    <div class="grid-3" style="margin-top:50px">
      <div class="card reveal" style="--d:1"><h3>A team beats one agent</h3><p>Both solved everything we compared. The team used about 32% more tokens.</p></div>
      <div class="card reveal" style="--d:2"><h3>We beat other tools</h3><p>So far we have compared Everdawn only with itself.</p></div>
      <div class="card reveal" style="--d:3"><h3>It holds on big projects</h3><p>Our tests are small. A two-week pilot on a real project comes next.</p></div>
    </div>
    <p class="take reveal" style="--d:5">So one agent plus a reviewer is our advice today. The full team is optional.</p>
  </div>''',
 say="Now what we can't claim. A team is not better than one agent yet: it used a third more tokens for the same result. We haven't compared ourselves with other tools. And our tests are small. So our advice today is one agent plus a reviewer. But enough slides. Let's watch it.",
 know="Saying this ourselves is a strength: we ask people to check claims, so we check our own. The team comparison covers two larger tasks. On one harder task, one agent alone also solved 3 of 3, for fewer tokens than with a reviewer.",
 ask=[("Then why build the team at all?", "To find out. The reviewer proved useful as a checker. The rest stays optional until a test shows that it earns its cost.")]),

dict(label="Live demo", who="Brahim drives, Siham explains", time="2:10", html=f'''
  <div class="frame">
    <h2 class="reveal"><span class="accent">Demo:</span> a shop charges the wrong price, and all its tests pass</h2>
    <div class="grid-2" style="grid-template-columns:600px 1fr;gap:70px">
      <ol class="habits">
        <li class="reveal" style="--d:1"><b>Watch</b> four agents repair the shop.</li>
        <li class="reveal" style="--d:2"><b>Attack</b> it: steal, spy, overwrite.</li>
        <li class="reveal" style="--d:3"><b>Rewrite history</b> by changing one word in the log.</li>
      </ol>
      <figure class="reveal shot" style="--d:2"><img src="@@SHOT@@" alt="Mission Control showing four agents, the plan, live events and code changes"><figcaption>Mission Control, from a real run on 24 December 2026</figcaption></figure>
    </div>
  </div>''',
 say="<b>Siham:</b> This shop charges wrong prices, but all its tests pass. The rules are in a document nobody checked. Four agents have been repairing it since Brahim showed the results. Here you see each one: the plan, every step, and the code changing.<br><b>Brahim:</b> While they work, let's be the attacker. I send data to the internet: blocked. I read a file outside the project: blocked. I look into my home folder: blocked. I change code with read-only rights: blocked.<br><b>Siham:</b> Can he hide it? He changes one word in the log. Detected.<br><b>Brahim:</b> Back to our agents. The tests pass, and the checkers have given their verdict. The original shop is untouched. A person decides what to take over.",
 know="The shop's rules are in docs/pricing.md. The planted mistakes: the quantity discount starts at 11 pieces instead of 10, prices are rounded too early, coupons reduce gift items and end a day early. Each live run differs: the reviewer may accept at once or send the work back first. Both are good to show.",
 ask=[("Why are plan steps not ticked?", "The writer often forgets to tick them. The tests and the checkers decide, not the list."),
      ("Is this really live?", "Yes, the agents and the attacks. If we use a finished run, we say so."),
      ("What if the run fails in front of everyone?", "Then Everdawn says that it failed, which is the point. Show the finished run from the list.")]),

dict(label="Closing", who="Both", time="0:15", html=f'''
  <div class="frame center">
    <h1 class="reveal">“Finished.”<br><span style="color:{R}">Now you can check.</span></h1>
    <p class="lead reveal" style="--d:2;margin-top:30px">We're looking for one real project for a two-week pilot.</p>
    <p class="reveal" style="--d:3;font-size:30px;color:var(--ink)"><b>Siham</b> and <b>Brahim</b> · Questions?</p>
  </div>
  <div class="note big-note reveal" style="--d:3;left:1300px;top:600px;--r:-3deg;background:#CDEFD6;"><div class="select" style="--sel:{R}">{HANDLES}Checked!</div></div>
  {cursor("Reviewer", R, 1680, 810, 5)}''',
 say="<b>Siham:</b> We started with one word: “Finished.” <b>Brahim:</b> Now you can check it. We're looking for one real project for a two-week pilot. Thank you. Your questions?",
 know="In the pilot we would measure three numbers: changes accepted without rework, wrong “finished” claims stopped, and cost per accepted change.",
 ask=[("What comes after the pilot?", "Issues, pull requests and parallel writers are built. Next we try them on real issues and measure whether parallel writing pays.")]),
]
