# Which AI runs where (checked 2026-12-13)

Routes live in `oracle-runner/src/ai.mjs` (`ROLE_DEFAULTS`); an environment variable `AI_<ROLE>` overrides one. A call goes to the first entry that is
configured and not limited; one entry expands to one per account (two Google keys = two allowances). Everything below that says "free" is a free tier.

## On the Modal workers
| Step | Role | Models, in order | Notes |
|---|---|---|---|
| Plan the video, write every scene, rewrite sent-back scenes, translate | `script` | Gemini 3.1 Flash Lite, Gemini 3.5 Flash Lite, Groq gpt-oss-120b, Meta Muse, DeepInfra gpt-oss | about 450 a day per Google key on each Flash Lite |
| Retry 3 of a scene that keeps failing its checks | `script_strong` | Groq gpt-oss-120b, **Gemini 3.6 Flash, Gemini 3.5 Flash**, Meta, DeepInfra | Gemini entries added 2026-12-13 so a scene can still be escalated when Groq is out |
| Shorten text | `small` | Gemini 3.5 Flash Lite, 3.1 Flash Lite, Cloudflare gpt-oss, Gemma 4 26B | |
| **Review** (scores, repeats, order, coverage) | `judge` | Cloudflare gpt-oss-120b, Groq gpt-oss-120b, Meta, DeepInfra, then **Gemini 3.5 Flash, 3.6 Flash, 3 Flash preview, 3.7 Flash, 3.8 Flash, 2.5 Flash** | see the stages below |
| Last stage of a review | `judge_paid` | our own gpt-oss-120b on Modal | rented GPU time: only when every free reviewer is used up |
| **Review panel** (optional, `AI_REVIEW_PANEL=on`) | `panel` | Groq gpt-oss-120b, Gemini 3.5 Flash, Cloudflare Llama 3.3 70B, Mistral small (when a key is added), Cloudflare gpt-oss as a spare | one model of each family; two score each group of scenes and a third only when they disagree; the writer's family is left out |
| Outline drafting: read documents / design modules | `analyze` / `outline` | Gemini 3.1 / 3.5 Flash Lite, Cloudflare, Groq, Meta, DeepInfra | |
| Older engine drafts, video edits, course from a prompt | `draft` | Gemini 2.5 Flash | |
| English narration | Chatterbox TTS | Modal GPU app `academy-studio-tts` | no text AI |
| Other languages | Chatterbox Multilingual | Modal GPU app `academy-studio-tts-lang` | |

## Review stages (`judgeWithFallback` in `stage/review.mjs`)
1. **Independent**: another family than the writer. A Gemini-written script is reviewed by Cloudflare, Groq, Meta or DeepInfra first, because a judge favours its own family.
2. **Same family, free**: when stage 1 is used up for the day, the whole free chain: a Gemini Flash model other than the writer's Flash Lite. The review notes say "reviewed by the same model family as the writer (less independent)".
3. **Paid**: only when stage 2 is used up too, our own model on Modal. The notes say so.
Each stage is skipped silently when its keys are missing. When all are used up the script is still made and flagged "not reviewed".

## Gemini models on our key (listed by Google 2026-12-13) and what we do with them
| Model | Free quota | Seen | Used for |
|---|---|---|---|
| 3.1 Flash Lite, 3.5 Flash Lite | about 500 a day, 15 a minute | fast | writers (never reviewers) |
| 3.5 Flash | about 20 a day, 5 a minute | review of 8 scenes in 28 s | reviewer 1, escalation |
| 3.6 Flash | about 20 a day | 34 s | reviewer 2, escalation |
| 3 Flash preview | about 20 a day | 57 s | reviewer 3 |
| 3.7 Flash | about 20 a day | 113 s | reviewer 4 |
| 3.8 Flash | about 20 a day | 167 s | reviewer 5 (very slow) |
| 2.5 Flash | about 20 a day | 7 s but lenient (found 1 weak scene where the others found 4 to 6) | last reviewer, `draft` |
| Gemma 4 26B / 31B | 14.4K a day, 16K tokens a minute | timed out (60 to 137 s) | not a reviewer; `small` and `fast` last resort |
| 4 Hydrogen | | timed out at 60 s | none |
| 3.1 Pro, 4 Carbon, 4 Neon | no free quota (429) | | none |
| 2.5 Flash Lite, 2.5 Pro, 4 Argon | closed to new users (404) | | none |
| image, TTS, Live, transcribe, Lyria, Veo-style, robotics, computer use, deep research, antigravity, embeddings | other jobs | | not used by the engine |

Numbers marked "about" come from the AI Studio rate-limit page and the engine's own limits; a 429 teaches the engine the real limit for the day.
The benchmark ran the engine's real reviewer on one real 8-scene draft with a short source text: a guide, not proof of which model is more accurate.
