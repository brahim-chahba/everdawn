# Evaluation

[README](../README.md) · [Commands](commands.md) · [Configuration](configuration.md) · [How it works](how-it-works.md) · [Threat model](threat-model.md) · [Extensions](extensions.md) · [Evaluation](evaluation.md)

`everdawn eval` proves that each task in `evals/corpus.js` (`--set hard`: `evals/hard.js`; `--set large`: `evals/large/`, four small projects; `--set expert`: `evals/expert/`, six projects with misleading reports and many rules that depend on each other) fails as given and passes with its reference solution, without a model. `--live` measures an agent with hidden acceptance checks and **spends tokens**, so it needs a total cap. Modes: `baseline` (first error ends the run), `recover`, `verified` (add `--verify-provider` to review with another model), `team`.

Each report scores the stages separately: `answers` (hidden check, with a 95% interval), `completion` (including false claims of success), `selfCorrection` (attempts solved despite errors), `verification` (every review verdict checked against the truth: defects caught or missed, false alarms) and `performance` (tokens per solved task, steps, seconds). `--concurrency N` runs several attempts at once. A stopped evaluation continues with `eval --live --resume report.json --max-tokens N`, only on unchanged code. `eval compare a.json b.json` says whether a difference is reliable or could be luck.
