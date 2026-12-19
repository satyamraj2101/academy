# What a video render costs on Modal, and where the money goes

Measured on 2026-12-19 for the workspace `satyamraj620` (apps `academy-video`, `academy-studio-tts`, `academy-llm`). Read-only: `modal billing report`
and read-only D1 queries on the dev database. Nothing was rendered, deployed or called to produce this page.

**Legend.** *Measured* = a number read from the billing report or a job record. *Estimate* = my arithmetic on measured numbers; every estimate says how it was made.

## 1. The week (measured)

`modal billing report --start "7 days ago" --resolution h --show-resources --json`, 2026-12-12 to 2026-12-19:

| App | Resource | USD | Share |
|---|---|---:|---:|
| academy-studio-tts (voice) | L4 GPU | 3.95 | 29% |
| | A10G GPU (Modal bills the "NVIDIA A10" the voice step logs as A10G) | 2.46 | 18% |
| | T4 GPU | 0.68 | 5% |
| | CPU + memory + egress | 0.34 | 3% |
| **academy-studio-tts total** | | **7.42** | **55%** |
| academy-video (coordinator, frame workers) | CPU | 2.93 | 22% |
| | Memory | 2.32 | 17% |
| | Network egress | 0.10 | 1% |
| **academy-video total** | | **5.35** | **40%** |
| academy-llm | H200 (one day, 12-12, a one-off test) | 0.63 | 5% |
| **Workspace** | | **13.40** | |

Per day (measured): 12-14 $2.13, 12-15 $0.87, 12-16 $0.29, 12-17 $2.60, 12-18 $3.43, 12-19 $3.40. Days with no render cost $0.03 (that is the scheduled functions, §4).

The voice app is the biggest line, as the owner saw, and the GPU line is nearly all of it.

## 2. Where one voice render's money goes (the 12-19 render, 94 lines, 379 s of video)

Job record (measured): `voice_gpus: 10`, ten batches of 9 to 10 lines, every one on an L4, each loading the model for 15.5 to 17 s and then speaking for 99 to 183 s.

| Part of the voice bill | Seconds | Estimate (USD) | How |
|---|---:|---:|---|
| Speaking the lines (GPU busy after the model loaded) | 1,210 | 0.25 | sum of (batch seconds − load seconds) × $0.000206/s (L4) |
| Loading the model, once per container | 164 | 0.03 | 10 loads × 16.4 s × $0.000206 |
| **Waiting for the next job**: `scaledown_window=120` after every batch | 1,200 | **0.25** | 10 containers × 120 s × $0.000206 |
| **Voice total** | | **0.53** | the billing report says $0.50 to $0.70 a video |

So **47% of the voice money is the two-minute idle wait**, and it buys nothing: the model is loaded *inside* `speak()` on every call (`ChatterboxTTS.from_pretrained`), so a warm container
still pays the 10 to 16 s load, and the next render of a lesson starts minutes after the last one, past the window anyway. Only 47% is the lines themselves, and ten
containers load the model ten times for 9 to 10 lines each.

Check on the model: for the six renders of 12-14 to 12-19 with a full day of billing, (busy + 120 s idle) modelled from the job records gave $0.42 (billed day $0.51), $1.72 ($1.59), $1.78 ($2.22);
the days with a failed render (which pays the voice, leaves no record of its batches) are higher in the bill, e.g. 12-19 modelled $1.01 + one lost render ≈ $0.5 against $1.92 billed. Good enough to point at the right line; not an invoice.

Speed per GPU type, from all 14 renders with batch data (1,001 lines, 135 batches; measured):

| GPU | batches | model load | seconds a line (after load) | price/s (modal.com/pricing, 2026-12-19) | **USD a line** |
|---|---:|---:|---:|---:|---:|
| T4 | 22 | 15.4 s | 9.34 | 0.000150 | **0.00140** |
| A10 (billed as A10G) | 62 | 11.0 s (A10) / 12.8 s (A10G) | 6.55 / 7.85 | 0.000275 | 0.00180 / 0.00216 |
| L4 | 51 | 16.7 s | 10.49 | 0.000206 | 0.00216 |

The T4 is the cheapest per line (22% under an A10, 35% under an L4); it is also 1.4x slower than an A10, which only matters for how long the voice step lasts.
Caveat: the lines of different batches are not the same lines, and a line that is made again (the pace check) takes longer, so these are averages over about 1,000 lines, not a benchmark.

## 3. Where one frame step's money goes

128 pieces, each on its own container with **1 core and 6 GiB** (`render_stage_frames`). Piece time (measured, `frame_seconds` in the job record) has a median of 31 s on 12-15 and **93 s on the 12-19 render**: the frames got heavier.

Estimate for the 12-19 render: 128 × ~95 s × (1 × $0.0000131 + 6 × $0.00000222 = $0.0000264/s) = **about $0.32**; for a 12-17 render (median 35 s) about $0.12.
**Memory is half of this** (6 GiB × $0.00000222 = $0.0000133/s, the same as the core). In the week the billing report charges academy-video $2.93 for CPU and $2.32 for memory. Whether the pieces really need 6 GiB is **not measured** (a Modal container's peak memory is shown in the dashboard, not in the billing report), so I did not shrink it; see the owner decisions in the pull request.

## 4. The rest of academy-video

* The coordinator (`drain_video_jobs`, 1 core, 2 GiB, for the 240 to 570 s a render lasts): about $0.01 a render (estimate: 470 s × $0.0000175).
* `wake_deferred` every 30 minutes (0.25 core, 512 MiB): the two quiet days (12-12, 12-13) cost $0.03 a day, **about 2 minutes billed for every run** (CPU $0.0004 and memory $0.00014 a run = 120 s). A run that only asks the Academy "is any job due?" should take seconds, so it looks as if each run waits for its 120 s timeout or for something slow. About **$0.9 a month**: small, but all waste. (Cause not proven: I cannot run it.)
* `prune_scene_cache` weekly: seconds of a core; negligible.
* A render that fails at the publish step (12-19 13:24 UTC, `POST /academy/lesson-videos -> 404`, the video to replace was not in the lesson) pays the whole render and throws it away: that single failure was about $0.85 of the day's $3.40.

## 5. What was changed, and what each change saves (estimates)

For the 94-line render above, fresh (no line in the cache), $0.53 for the voice becomes:

| Change | Voice USD/render | Why |
|---|---:|---|
| Today | 0.53 | |
| Idle window 120 s → 10 s | 0.31 | no idle wait; −$0.22 |
| + 4 full GPUs instead of 10 | 0.26 | 4 model loads instead of 10, 4 × 10 s idle; −$0.05 |
| + T4 first in the list (T4 / L4 / A10G by price) | **0.15 (T4) to 0.23 (L4)** | $0.0014 a line instead of $0.0022 |
| Re-render of an unchanged script (voice line cache) | **≈ 0** | every line from the cache |
| Small revision (e.g. 5 of 94 lines changed) | ≈ 0.02 | only the changed lines are spoken, on one GPU |

So a first render saves about **$0.30 to $0.38 of the voice bill (57% to 72%)**, and a re-render or a retry saves almost all of it. The video step still costs about $0.12 to $0.32 a render, so a whole render goes from about $0.85 to **about $0.35 to $0.55** when fresh and **about $0.15 to $0.35** when only the frames are drawn again. The numbers for the video step are untouched by this work.

The expected saving can be checked with two renders (commands in the pull request) against the numbers here.

## 6. Items looked at and left alone (and why)

| Item | Decision |
|---|---|
| Model weights in the image / memory or GPU snapshot | Not done. The load is 10 to 17 s per container (about $0.003 each); with 3 to 4 containers a render it is under $0.015 a render. A GPU snapshot is an alpha Modal feature that cannot be tried without running. Revisit only if lessons grow past ~150 lines. |
| `min_containers` / `max_containers` | Voice: none set, nothing kept warm (good). Frames `max_containers=64` with 128 pieces, `render_item` 16, coordinator 2: unchanged. |
| Frame workers 1 core / 6 GiB | Not changed: **memory is half of the frame bill** ($2.32 of $5.35 in the week) but the real peak per piece is not in the billing report. Read it from the Modal dashboard (function `render_stage_frames`, memory graph) on the next render; if the peak is under 2.5 GiB, `memory=3072` saves about $0.07 to $0.15 a render (estimate). Left for the owner because a too-small value fails renders. |
| Other-language voice re-voicing the same text | Idle window and GPU order changed. A cache for it is not built (rare path, one GPU, about $0.10 a lesson); the same `voice_cache` code can take it by adding the language and the pinned model `chatterbox-tts==0.1.7` to the key. |
| Speech check (Cloudflare Whisper) on the GPU | Unchanged: it runs on the GPU container's time (8 threads), so each line waits on it. A cheaper layout would call it from the coordinator, but that changes how the line is checked. |

## 7. Verify with two renders (no render was made for this page)

Both renders are of the same approved lesson script, one after the other, on workspace `satyamraj620` after the Modal apps are redeployed from this branch (`academy-video` and `academy-studio-tts`; the site change for the stale video id is deployed with the site).

1. **Render A (fresh, empty cache).** Queue one `lesson_video_render` for a lesson that was never voiced on this code. Expect in the job result: `voice_lines: {cached: 0, spoken: N, stored: N}`, `voice_gpus` 3 or 4, `voice_batches` listing T4 (or L4) GPUs, each with `load_s` 10 to 17 s and `lines` about 19 to 24.
2. **Render B (same script).** Queue the same job again (a retry of the same approved draft). Expect `voice_lines: {cached: N, spoken: 0}`, `voice_gpus: 0`, `voice_batches: []`, and the voice step ("Speaking the lines") taking a few seconds.
3. **Read the billing report** the day after (or the same evening for whole hours):

   ```
   modal billing report --start <day> --end <next day> --resolution h --show-resources --json
   ```

   Sum `academy-studio-tts` by hour: render A's hour should be about **$0.15 to $0.25** (it was $0.50 to $0.70), render B's hour about **$0.00**. `academy-video` for render B should be the frames only (about $0.12 to $0.32 by length). Do not run other renders in the same hours, or the report cannot be split.
4. Listen to the two videos: they must sound the same line for line (B uses A's stored audio, byte for byte).
5. Optional third check (free): in the Modal dashboard, `academy-studio-tts` containers should stop 10 s after their batch, not 120 s.

Expected: render A about **$0.35 to $0.55** all in (from about $0.94), render B about **$0.15 to $0.35**.
Once measured, put the real number in `RENDER.usd` (`functions/api/admin/academy/_aiEngine.ts`).
