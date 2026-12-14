# Prompt for a research assistant (Claude duet): free ways to build the best reviewer and a stronger AI engine

Copy everything below the line into the assistant. It contains no keys or private data.

---

You are a research partner for a small team. Research with web search and OFFICIAL documentation first. Today is mid-December 2026: look for the newest information, not 2024 to 2025 articles, and date-stamp every fact you report.

## Who we are and what we build
SpotCLM Academy is an online academy that sells courses on contract lifecycle management (CLM). Our engine turns each lesson's text into a narrated video lesson:
1. PLAN: one AI call plans 8 to 16 scenes (kinds: hook, define, steps, anatomy, timeline, story, quiz, bridge, recap) and 2 to 8 learning objectives.
2. WRITE: one AI call per scene, strict JSON (narration, card data, cues); each scene is checked by code (about 40 deterministic rules) and retried.
3. REVIEW: a different AI model scores every scene 1 to 5 on five dimensions (accuracy, clarity, concreteness, flow, focus) in JSON with one fix instruction, and one call reviews the whole lesson (repeats, order, objective coverage). A combined fix is applied and re-checked once.
4. A person reads the script and approves it; then the video is made (voices with Chatterbox TTS on a rented GPU, frames drawn in parallel).
Scale: about 10 to 60 scripts a day at most. A script is about 25 AI calls (plan 1, scenes 12 to 17, review 4 to 8). Lesson texts are short (700 to 3,000 characters).

## The hard constraint: free
We want to spend about nothing. Pay-as-you-go at cents per script is acceptable only as a last resort. Our own GPU model (gpt-oss-120b on a rented H200, about $4.50 an hour) is the dearest fallback. Infrastructure: Cloudflare Pages, D1 and Workers; Modal serverless workers; a Node engine that routes each call by "role" to a list of models and moves on when one is limited.

## What is connected today and what we MEASURED (do not redo these)
| Provider | Real limits we measured or read from the provider | Notes |
|---|---|---|
| Google Gemini API, two projects (two keys) | Flash Lite 3.1 and 3.5: about 500 requests a day, 15 a minute per project. Flash models (3.5, 3.6, 3, 3.7, 3.8, 2.5): about 20 requests a day, 5 a minute per project. Gemma 4 26B and 31B: 14,400 a day but only 16,000 tokens a minute and slow or unreliable (timeouts at 40 to 140 s) | Frequent "503 high demand" spikes. 3.7 and 3.8 Flash took about 150 s for a one-word answer. 2.5 Flash Lite, 2.5 Pro and Gemini 4 Argon are closed to new users. Gemini 3.1 Pro, 4 Carbon and 4 Neon have no free quota. Gemini 3 models accept thinking levels (minimal rejected by 3.7 and 3.8). Free-tier content may be used by Google for training |
| Groq | gpt-oss-120b: 100 requests a day, 8,000 tokens a minute (from response headers) | One account only (their policy) |
| Cloudflare Workers AI | Free daily allowance in "neurons"; we hit it within one busy day (about 110 calls of gpt-oss-120b over 14 days, with the daily limit reached) | gpt-oss-120b takes about 17 s a call there |
| Modal, our own gpt-oss-120b | No limit, about $4.50 an hour of GPU, cold start about 3 minutes | last resort only |
| No key yet | Meta Muse, DeepInfra (pay as you go: about $0.037 in and $0.17 out per million tokens for gpt-oss-120b, third-party figures), Mistral, NVIDIA | |

What we learned: in a real script the review was 91% of the time because thinking Gemini Flash models take 30 s or more a call. Lowering the thinking level cut one call from 4.2 s to 1.0 s. A scene reviewer on Flash Lite found almost no weak scenes (too lenient); gpt-oss-120b and Gemini 3.5 Flash agree reasonably. Two runs of the same reviewer setting agree on which scenes are weak only about 94% of the time (our noise floor). 72% of our early drafts were never reviewed because reviewer capacity ran out. We know the research on LLM judges (panel of diverse smaller judges, ensembling plus criteria, self-preference bias, position bias in rubric order, kappa against human labels). We already tried: Kaggle as a live server (rules unclear, session limits), DeepInfra (needs a prepaid balance).
Our test set: 8 real lessons with saved plans and scenes, and a runner that replays the reviewer with a baseline and a noise-floor run.

## What to research (answer each, with sources)
R1. Every FREE LLM inference option available now: Mistral (La Plateforme free tier), NVIDIA build.nvidia.com / NIM, OpenRouter free models, Cerebras, SambaNova, Together, Fireworks, Hugging Face Inference Providers, GitHub Models, Cohere trial, AI21, Cloudflare Workers AI (full model list and neuron costs), Google AI Studio (full limits per model), Groq (all models), Scaleway and OVH free tiers, and anything newer. For EACH: which models; the real free limits (requests a day, tokens a minute, context length); OpenAI-compatible API or not; JSON or structured output support; data policy (does the free tier train on our prompts?); commercial use allowed; rules about several keys or accounts; reliability; how to get a key.
R2. The best reviewers / judges for rubric scoring of short educational video scripts, from model FAMILIES other than Gemini and gpt-oss (for example Mistral, Llama, Qwen, DeepSeek, GLM, Kimi, Nemotron). Evidence from RewardBench 2, JudgeBench or similar, and which of them are reachable for free.
R3. A concrete reviewer PANEL using only free resources: which three or four judges, how to aggregate (median, vote, escalate on disagreement), how to shuffle the rubric order, how to calibrate against human decisions (Cohen's kappa), and the capacity math: how many scripts a day it supports, given each limit above.
R4. The best free WRITER chain for strict JSON scene writing, compared with Gemini Flash Lite, with a fallback order and how to survive 429 and 503 errors.
R5. Free or very cheap GPU options for OFFLINE batch jobs (reviewing many scripts at once): Kaggle, Colab, Modal free monthly credits, Hugging Face ZeroGPU, Lightning AI and others. State each one's rules and whether a batch reviewer is allowed.
R6. (Optional) Voices: free or cheap alternatives or improvements to Chatterbox TTS for English and 20 or more other languages, with licences.
R7. Engine design: the best known techniques for LLM routing, hedged requests, caching, circuit breakers, model health scoring, structured output, token budgeting, evals with golden sets, and observability, using free tools. Say which of them matter at our scale and which are over-engineering.

## Rules for you
- Official documentation first. Label every fact: VERIFIED in official docs, THIRD-PARTY, or UNVERIFIED. Never invent a number; if you cannot find a limit, say so.
- Do not suggest creating many accounts to get around limits, scraping, or anything against a provider's terms.
- Do not ask us for keys. Do not put any key anywhere.
- Prefer options that are likely to stay free. Note when a free tier looks temporary.

## What to deliver
1. A master table: provider | models worth using | real free limits | JSON support | data policy | commercial use | key rules | source link | date checked.
2. A recommended reviewer panel (3 or 4 families), the writer chain and the fallbacks, with capacity math for 10, 30 and 60 scripts a day.
3. The top 10 engine enhancements ordered by impact and effort, each with the evidence for it.
4. A test plan that uses our 8-lesson test set: what to measure, what counts as a win, and how to read the noise floor.
5. Open questions you could not answer and who could answer them.
6. A one-page summary at the top.
