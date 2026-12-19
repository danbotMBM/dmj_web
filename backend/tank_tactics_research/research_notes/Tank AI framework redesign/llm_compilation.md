# LLM compilation of natural-language tactics into executable behaviour specs

Research date: 2026-12-19. Budget: about 15 tool calls, so some numbers come from abstracts or search snippets and are marked that way. "Measured" means a number the paper reports from an experiment. "Claim" means a statement the authors make without a measurement.

## DSL design for LLM targets (constrained decoding, schemas, closed vocabularies vs expression languages, intermediate representations)

### Takeaway
Constrained decoding (grammar or JSON-schema) removes syntax errors almost entirely, but it does not make programs semantically correct. Strict token-level JSON constraints can also hurt reasoning unless the model reasons first in free text. Small, compositional, unordered vocabularies are much easier for LLMs to target than ordered, nested conditional logic. One practical point for Tank Tactics: Claude structured outputs reject recursive schemas and numeric min/max constraints, so a flat, closed-vocabulary spec can be schema-enforced, but today's recursive expression language cannot.

### Cited Findings
- **Grammar Prompting (Wang et al., NeurIPS 2023).** Each few-shot example is paired with a minimal BNF sub-grammar that is just enough for that output. At inference the LLM first predicts a grammar for the new input, then generates the program under it. The authors report the method is "competitive" on semantic parsing (SMCalFlow, Overnight, GeoQuery), PDDL planning and SMILES generation. They also propose a constrained decoding algorithm that guarantees syntactic validity while minimising API calls. I did not retrieve the exact accuracy tables. — [arXiv 2305.19234](https://arxiv.org/abs/2305.19234); [NeurIPS 2023](https://proceedings.neurips.cc/paper_files/paper/2023/hash/cd40d0d65bfebb894ccc9ea822b47fa8-Abstract-Conference.html)
- **Synchromesh (Poesia et al., Microsoft, ICLR 2022).** Two parts:
  - Target Similarity Tuning (TST) selects few-shot examples by similarity of the *target program*, not of the surface wording.
  - Constrained Semantic Decoding (CSD) enforces syntax plus semantic constraints such as scoping and types during sampling, with no retraining.
  - Claim: TST "significantly boosts" GPT-3 and Codex, and CSD removes whole classes of runtime errors. Exact numbers not retrieved. — [Microsoft Research](https://www.microsoft.com/en-us/research/publication/synchromesh-reliable-code-generation-from-pre-trained-language-models/); [arXiv 2201.11227](https://arxiv.org/abs/2201.11227)
- **SynCode (Ugare et al., 2024; TMLR 2025).** Grammar-guided decoding with an offline DFA mask store. Measured:
  - 0 JSON syntax errors on 100 zero-shot prompts, for Llama-2-7B-chat and Gemma2-2B-it.
  - 96.07% average reduction in syntax errors on HumanEval/MBXP for Python and Go.
  - The authors caution that fewer syntax errors does not mean correct programs. — [arXiv 2403.01632](https://arxiv.org/abs/2403.01632)
- **"Let Me Speak Freely?" (Tam et al., EMNLP 2024 Industry).** Measured on GSM8K, Last Letter and Shuffled Objects:
  - Format restrictions lower reasoning performance, and stricter constraints (JSON-mode constrained decoding) degrade it most.
  - Looser formats improve reasoning and reduce variance.
  - Format constraints can *help* classification accuracy.
  - Implication: let the model reason in free text first, then emit the constrained JSON. — [arXiv 2408.02442](https://arxiv.org/abs/2408.02442); [ACL Anthology](https://aclanthology.org/2024.emnlp-industry.91)
- **Claude structured outputs (Anthropic docs, current as of Dec 2026).**
  - JSON outputs (`output_config.format`) and strict tool use compile the schema into a grammar and guarantee schema-valid JSON. Exceptions: `max_tokens` cut-offs, refusals, and enum/const values that can come back with different capitalisation.
  - Supported on Haiku 4.5 and Haiku 5.5, among other models.
  - The schema applies only to the final output. "Claude can think freely and still produce structured output", because grammar state resets between thinking and output.
  - Changing `output_config.format` invalidates the prompt cache. — [Structured outputs](https://platform.claude.com/docs/en/build-with-claude/structured-outputs)
- **Claude structured-output schema rules.**
  - Unsupported: recursive schemas, `oneOf`, `not`, numeric `minimum`/`maximum`/`multipleOf`, string length limits, array constraints beyond `minItems` 0 or 1.
  - Supported: `enum`, `anyOf`, `$ref`/`$defs`.
  - Explicit limits per request: 24 optional parameters in total, 16 union-typed parameters, 20 strict tools.
  - There is also an internal grammar-size limit ("Schema is too complex for compilation") and a 180 s compile timeout.
  - Compiled grammars are cached for 24 h after last use, and the first request with a new schema has extra latency.
  - Required properties are emitted first, in schema order. This lets you force a reasoning or "intent" field to come before the parameters. — [Schema rules](https://platform.claude.com/docs/en/build-with-claude/structured-outputs/schema-rules)
- **Drake & Dong, "Real-Time World Crafting" (Exeter, arXiv Oct 2025).** This is the closest analogue to Tank Tactics. Players type free text, an LLM emits a constrained JSON DSL, and an ECS executes it. The LLM never writes general-purpose code.
  - Two DSLs were compared:
    - An *unordered set of composable components* (spells).
    - *Ordered, nested conditional rules* (cellular-automata materials).
  - Measured validity: spells were about 100% syntactically valid, while the ordered-rule DSL dropped to about 76–82% for the weakest model and prompt combinations.
  - The authors say the component DSL "was more forgiving for LLMs than strictly ordered logic".
  - CoT (map user phrases to DSL components before the JSON) improved Creative Alignment and Emergence. Few-shot examples mattered mainly for the complex DSL.
  - Validation checks types and parameter ranges, fills defaults for minor errors, and maps unusable scripts to a harmless "fizzle" rather than a crash. — [arXiv 2510.16952](https://arxiv.org/html/2510.16952v1)
- **PORTAL (arXiv 2503.13356, Mar 2025).** The LLM acts as a "policy architect":
  - It writes behaviour trees in an indentation-based DSL (selector, sequence, condition, task, negation), and those trees are compiled to code so no LLM runs during play.
  - The authors chose a DSL for readability, targeted subtree edits and zero runtime latency. — [arXiv 2503.13356](https://arxiv.org/html/2503.13356v1)

### Inferences
- The current Tank Tactics format (ordered condition-to-action list plus a recursive expression language) has exactly the shape the Exeter study found hardest for LLMs: ordered, nested conditional logic. A spec made of unordered, independently scored components (utility considerations plus personality parameters) is a more forgiving target.
- Recommended pipeline shape:
  1. Free-text reasoning or an "intent extraction" step: thinking, or a required leading string field.
  2. A schema-enforced JSON spec that uses enums for every vocabulary item.
  3. A server-side validator for the numeric ranges that the schema cannot express, clamping rather than rejecting.
- Keep the schema flat and closed. Use enums for sensors, actions and curve types. Use fixed-arity response curves (for example `{input: enum, curve: enum, k, m, weight}`) instead of free expression trees. This avoids recursion, which Claude's structured outputs reject, and keeps the spec under the 24-optional-parameter limit. Make fields required and give them neutral defaults, rather than making them optional.
- Synchromesh's TST idea fits example selection: retrieve few-shot examples whose *target spec* resembles the likely output (for example, keyed by archetype) rather than examples whose prose looks similar.

### Gaps
- No exact accuracy numbers retrieved for Grammar Prompting or Synchromesh TST/CSD.
- No study found that directly measures Claude Haiku's faithfulness with versus without structured outputs on a game DSL.

## Parameterised behaviour vs generated logic

### Takeaway
The best evidence favours having the LLM fill parameters or weights of a fixed, expressive architecture and letting a deterministic optimiser or executor do the rest, over having it write control logic directly. Language to Rewards measured 90% vs 50% task success for this approach against a Code-as-Policies-style baseline. Generated logic works best when there is an iterate-with-feedback loop (Eureka, PORTAL, Voyager), which a single-call compiler lacks.

### Cited Findings
- **Language to Rewards (Yu et al., Google, Jun 2023).** The LLM writes *reward parameters* for a fixed MuJoCo MPC controller instead of primitive action calls. Measured on 17 simulated quadruped and dexterous-hand tasks: 90% task completion vs 50% for a Code-as-Policies primitive-skill baseline. — [arXiv 2306.08647](https://arxiv.org/abs/2306.08647)
- **Eureka (Ma et al., ICLR 2024).** GPT-4 writes reward code from environment source, then runs an evolutionary loop: it samples batches of candidates, trains on them, and feeds results back. Measured: beats expert human rewards on 83% of 29 environments, with a 52% average normalised improvement. This relies on many sampled candidates and simulation feedback, not one call. — [arXiv 2310.12931](https://arxiv.org/abs/2310.12931)
- **Code as Policies (Liang et al., Google, 2022).** The LLM writes Python policies that call perception and control APIs, demonstrated on real robots. Hierarchical code generation solved 39.8% of HumanEval. I did not retrieve its robot success rates. — [arXiv 2209.07753](https://arxiv.org/abs/2209.07753); [project page](https://code-as-policies.github.io)
- **Voyager (Wang et al., 2023).** GPT-4 writes, executes and stores JavaScript skills against the Mineflayer API, building a reusable skill library. A secondary source reports 3.3x more unique items than baselines, which I could not confirm from the primary source. — [aiwiki summary](https://aiwiki.ai/wiki/voyager_minecraft)
- **PORTAL.**
  - Breadth-first sampling of candidate behaviour trees, keeping the best each iteration.
  - Game metrics (kills, deaths, objectives) are turned into text feedback, and a VLM rates mini-map renders on 5 tactical dimensions.
  - Task nodes can be backed by tiny neural nets.
  - Results are figure-based only, with no headline numbers. The "weeks to minutes" development-time claim is unmeasured. — [arXiv 2503.13356](https://arxiv.org/html/2503.13356v1)
- **Game agent from free-form text command (Univ. Tokyo, arXiv 2402.07442; demo 2405.11835).** An LLM turns player commands into "behavior branches", a behaviour-tree-like knowledge representation, in a Pokémon-like battle game. Code generation used llama-v2-34b-code. A multi-participant study is mentioned, but I did not retrieve its numbers. — [arXiv 2402.07442](https://arxiv.org/pdf/2402.07442); [demo 2405.11835](https://arxiv.org/html/2405.11835v1)

### Inferences
- For a one-call, budget-bounded compile with a small model, Language to Rewards is the strongest precedent. Give the LLM a rich fixed architecture (utility considerations, response curves, personality traits, channel weights) and have it set the parameters.
- The executor's design determines expressiveness. Diversity must come from parameter space being large and behaviourally sensitive, not from the LLM inventing structure.
- Eureka and PORTAL show that generated logic becomes competitive only with simulation-in-the-loop. A cheap version is possible: run a few headless deterministic sims of the compiled spec against reference bots, then feed behavioural stats back for one repair round. This is optional, because it adds latency.
- Allowing a *small* number of LLM-authored, bounded "special rules" (reflexes or overrides) on top of the parametric core keeps some generative power without making the whole program generated.

### Gaps
- No head-to-head study found that compares parameter-filling against rule-writing for *game* NPCs specifically. The 90% vs 50% figure comes from robotics.

## Faithfulness (back-translation, critique/repair, test scenarios, LLM-as-judge, readable summaries)

### Takeaway
Round-trip (back-translation) checks are a validated, label-free way to detect meaning loss. Showing users a systematic natural-language rendering of what the code actually does measurably improved their understanding in a CHI 2023 study. LLM judges are useful but only moderately aligned with humans. Use them as a filter, not as ground truth.

### Cited Findings
- **Round-Trip Correctness (Allamanis et al., Google, ICML 2024).** Have the LLM describe code, then regenerate code from the description, and compare. RTC "strongly correlates" with performance on existing benchmarks without needing human labels. Caveats: the result depends on the similarity function, and a forward model can "recite its input". — [arXiv 2402.08699](https://arxiv.org/abs/2402.08699); [PMLR](https://proceedings.mlr.press/v235/allamanis24a.html)
- **Exeter LLM-ECS study.** Round-trip fidelity was much better for technical descriptions than for narrative ones, and short narrative descriptions did worst. Other measured results:
  - The LLM judge (GPT-4.1) separated good from bad scripts with AUC 0.70–0.96.
  - Correlation with 6 human raters was weak: ρ = .37 for creative alignment and ρ = .34 for instruction following.
  - Humans were more lenient than the judge.
  - The authors note that players may need more precise phrasing for predictable results, which conflicts with the goal of intuitive input. — [arXiv 2510.16952](https://arxiv.org/html/2510.16952v1)
- **"What It Wants Me To Say" (Liu et al., Microsoft, CHI 2023, honourable mention).** Generated code is translated back into a systematic, predictable NL utterance ("grounded abstraction matching") and shown to the user. In a 24-participant between-subjects study, this improved users' understanding of the system's scope and of how to phrase requests, compared with an ungrounded baseline. — [arXiv 2304.06597](https://arxiv.org/abs/2304.06597)
- **PORTAL.** Behavioural feedback (metrics plus a VLM critique of mini-maps) drove revisions and improved all 5 rated tactical dimensions. Results are qualitative or figure-based. — [arXiv 2503.13356](https://arxiv.org/html/2503.13356v1)

### Inferences
- Recommended faithfulness loop, within budget:
  1. Have the compiler emit a required leading field: a list of *intent atoms* extracted from the player's text, each quoting the source phrase, plus a strength (soft preference vs hard rule).
  2. Have it emit parameters that cite which atom set them. This makes "keep shells in reserve" map to a *soft* bias (a utility penalty on firing at low ammo) rather than a hard cap, unless the text says "never".
  3. Render the spec back to English deterministically, with templates and no LLM call, so it is cheap and cannot drift. This is the grounded-abstraction-matching pattern.
  4. Optionally make one cheap LLM check that compares the original text with the back-rendered English and flags dropped or exaggerated intents. Feed those flags into the existing repair round.
- Show players the deterministic English summary plus trait sliders. Liu et al. suggest this teaches players which phrasings move the needle, and it partly fixes the "players never see the result" problem.
- Scenario tests: a handful of fixed micro-situations (low HP and enemy close, out of ammo, enemy behind cover, and so on), evaluated deterministically on the spec, show "what my tank does when..." and can catch degenerate specs, such as one that never fires.

### Gaps
- No study found that specifically measures how much faithfulness improves for single-call compilers using intent-atom extraction. This is an inference.
- No evidence retrieved on LLM-judge self-preference bias for Claude models specifically.

## Diversity (avoiding mode collapse)

### Takeaway
Aligned LLMs collapse toward typical outputs, partly because human preference data favours familiar text. Prompting methods such as Verbalized Sampling measurably restore diversity. For a compiler, though, the bigger lever is architectural: a behaviour space that is large and sensitive, plus explicit "distinctiveness" pressure toward the player's unusual phrases.

### Cited Findings
- **Verbalized Sampling (Zhang et al., ICML 2026).** Mode collapse is attributed to typicality bias in preference data, which persists "even with a perfect reward model". The fix is to prompt the model to produce several candidates with verbalised probabilities. Measured: diversity up 1.6–2.1x in creative writing, with no loss of factuality or safety. More capable models benefit more. — [arXiv 2510.01171](https://arxiv.org/abs/2510.01171); [PMLR v306](https://proceedings.mlr.press/v306/zhang26hy.html)
- The same paper cites Padmakumar & He (2024) and West & Potts (2025) as finding that aligned models show reduced output diversity compared with base models. — [arXiv 2510.01171](https://arxiv.org/html/2510.01171v2)
- **QDAIF (Bradley et al., ICLR 2024).** MAP-Elites with LLM mutation and LLM-judged quality and diversity covers more of a specified space with high-quality samples than non-QD controls. A limitation: qualitative behaviour changes do not map uniformly onto logit-based diversity bins. — [arXiv 2310.13032](https://arxiv.org/abs/2310.13032)
- **Exeter study.** Model choice was the strongest predictor of output quality (p < .001). The smallest model (Gemma 3 4B, about 3.4 s) was fastest but worst, while Gemini 2.5 Flash (about 12.2 s) was better. — [arXiv 2510.16952](https://arxiv.org/html/2510.16952v1)

### Inferences
- Likely causes of "different paragraphs compile to similar programs":
  - The few-shot examples act as attractors.
  - The model defaults to typical "sensible tank" values.
  - The ordered-rule format with first-match execution flattens differences into the same top few rules.
- Mitigations, all compatible with determinism because they happen at compile time:
  - Ask for parameters as *deviations from a neutral baseline*, with justification quoted from the text, so silence means neutral and every non-neutral value has a source phrase.
  - Rotate or retrieve few-shot examples by archetype instead of using a fixed set, and include contrasting pairs.
  - Add a required "signature" field: the 1–3 most distinctive intents in this text, which must influence parameters strongly.
  - Measure diversity offline. Compile a corpus of varied paragraphs and compute pairwise distances between specs or between behavioural stats from sims. Track this metric across prompt changes, which is a QDAIF-style coverage check.
- Verbalized-sampling-style "propose 3 interpretations, then pick the one most faithful *and* distinctive" is possible, but it costs tokens. It is better suited to an offline evaluation harness than to the live path.

### Gaps
- No study found on mode collapse specifically in NL-to-DSL compilation for game agents.

## Cost and latency for small models (few-shot, prompt caching, schema size)

### Takeaway
On Haiku 4.5, caching a large static prefix (DSL docs plus examples, at least 4,096 tokens) cuts its input cost to 10%. Structured-output grammars are cached for 24 h. Changing the output schema invalidates the prompt cache, so keep the schema stable and version it deliberately.

### Cited Findings
- **Haiku 4.5 prompt caching.** Minimum cacheable prefix is 4,096 tokens; shorter prefixes are not cached. Pricing is $1/MTok input, $0.10/MTok cache read, $1.25/MTok 5-minute cache write, $2/MTok 1-hour write. Multipliers are writes 1.25x (5 min) or 2x (1 h) and reads 0.1x. Older Haiku 3/3.5 minimums were 2,048. — [Anthropic prompt caching docs](https://platform.claude.com/docs/en/build-with-claude/prompt-caching); [pi.dev model card](https://pi.dev/models/anthropic/claude-haiku-4-5-20251001)
- **Structured outputs.**
  - The first request with a new schema has grammar-compile latency, and the compiled grammar is cached for 24 h after last use.
  - An automatic extra system prompt adds a few input tokens.
  - Changing `output_config.format` invalidates the prompt cache.
  - Batch processing gives a 50% discount, which suits offline evaluation corpora. — [Structured outputs](https://platform.claude.com/docs/en/build-with-claude/structured-outputs); [Schema rules](https://platform.claude.com/docs/en/build-with-claude/structured-outputs/schema-rules)
- **Exeter study.** Few-shot examples mattered mainly for the complex, ordered DSL. CoT helped alignment. A state-of-the-art model was needed to handle a novel DSL without fine-tuning. — [arXiv 2510.16952](https://arxiv.org/html/2510.16952v1)

### Inferences
- Put the DSL reference, the vocabulary glossary (what each sensor or trait means in game terms) and 4–8 contrasting examples in a cached system prefix that clears the 4,096-token minimum. Only the player's text (up to about 1,000 words, roughly 1,300 tokens) is uncached.
- A simpler, flatter DSL needs fewer examples, which saves tokens and reduces anchoring on example values, a diversity issue.
- Keep one stable schema per DSL version, so that both the grammar cache and the prompt cache stay warm.

### Gaps
- Haiku 5.5 minimum-cache figure (one blog says 512 tokens) was not verified against Anthropic docs.
- No measured latency figures found for Haiku with structured outputs on a schema of this size.

## Shipped games / demos where players describe agent behaviour in NL that gets compiled

### Takeaway
I found no commercial game where players' NL descriptions are compiled into persistent combat AI. The closest work is research demos (Exeter spell/material DSL, Tokyo text-command battle agents, PORTAL behaviour-tree generation) and NL companion commands (Tencent). Tank Tactics is in largely unexplored design space.

### Cited Findings
- **Exeter "Latent Space" / LLM-ECS.** Battle Mode is a turn-based artillery game with player-described spells compiled to a JSON DSL, and Alchemy Mode does the same for player-described materials. — [arXiv 2510.16952](https://arxiv.org/html/2510.16952v1)
- **Univ. Tokyo.** A monster-battle game where agents fight according to their player's language commands, compiled to behaviour branches. — [arXiv 2405.11835](https://arxiv.org/html/2405.11835v1)
- **PORTAL.** LLM-generated behaviour trees across a 3x3 grid of 9 FPS games. — [arXiv 2503.13356](https://arxiv.org/html/2503.13356v1)
- **Other related work** surfaced in search: Tencent's F.A.C.U.L. (NL commands to AI companions in Arena Breakout: Infinite), and HIVE (player NL strategy turned into a plan in a simple DSL for multi-agent control). I did not verify details beyond the search snippets. — [arXiv 2412.11761 (HIVE)](https://arxiv.org/html/2412.11761v1)
- **LLM-based NPC systematic mapping study (arXiv 2611.05427).** It lists behaviour trees, FSM, GOAP and utility AI as the baselines that LLM-NPC work compares against. — [arXiv 2611.05427](https://arxiv.org/pdf/2611.05427)

### Inferences
- The consistent pattern across demos: LLM at authoring time, a constrained human-readable DSL, a deterministic executor, and graceful degradation (fizzle or defaults) instead of hard failures. This matches Tank Tactics' constraints of determinism and a bounded budget.

### Gaps
- Did not research Inworld, AI Dungeon or Generative Agents in depth. These are runtime-LLM dialogue or simulation systems, not compile-once behaviour, so they are less relevant to a deterministic tank DSL.
- Did not find player-retention or satisfaction data for any NL-to-behaviour game.
