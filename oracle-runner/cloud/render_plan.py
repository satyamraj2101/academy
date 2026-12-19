"""How a video render is split over workers. Pure functions (no Modal, no network), so they are tested on their own.

A render has two long steps, and on the first measured render (a 3.8-minute video, 59 spoken lines, 17 minutes in all) they were 97% of the time:
  - speaking the lines: 542 s (53%), every line one after another on ONE GPU;
  - drawing the frames: 451 s (44%), on 12 CPU workers.
Both are the same work done many times over, so both can be split: the lines over a few GPUs, the frames over more CPU workers. The cost is about the same (the
same work is paid for) plus a model load for each extra GPU.

(Update 2026-12-19: the ten-GPU layout measured below cost more than it saved: ten model loads and ten idle waits for 9 to 10 lines each, see VOICE_LINES_PER_GPU.)
The second measured render (252 s video, 60 lines) showed what is left: the voice model loads in only 16 s, so a GPU's time is its lines, and the five GPUs, given the
same 12 lines each, took from 92 to 168 s (a line that is made again takes longer); the frame pieces took from 38 to 114 s for the same number of frames (some scenes
are heavier). The step lasts as long as its slowest piece, so the pieces are made smaller: more GPUs with fewer lines each, and more frame pieces than workers, so a
worker that finishes early takes another piece.
"""
import math

# GPUs for the voice are paid by the second, and every extra one pays a model load (10 to 17 s) plus its idle wait before it stops, while the lines themselves cost the
# same wherever they are spoken. So the cheapest layout is the fewest GPUs that still finish in a few minutes: about 24 lines each (about 4 minutes at the measured
# 6.5 to 10.5 s a line), at most 4 (a long lesson of 150 lines then takes about 6 minutes: still fine). See docs/render-cost.md section 2 and 5.
VOICE_LINES_PER_GPU = 24
VOICE_MAX_GPUS = 4
FRAMES_PER_SEGMENT = 48       # a piece is at least this many frames (a little over a second and a half of video)
FRAME_MAX_PIECES = 128        # pieces of one video: twice the workers, so a worker that finishes early takes another piece
FRAME_MAX_WORKERS = 64        # CPU workers (containers) for the frames of one video: render_stage_frames allows this many at once


def voice_groups(items: list, lines_per_gpu: int = VOICE_LINES_PER_GPU, max_gpus: int = VOICE_MAX_GPUS) -> list:
    """The lines to speak, dealt out to GPUs like cards: line 0 to the first, line 1 to the second ... then round again.

    Dealing (not cutting the list in blocks) gives every GPU a similar mix of long and short lines, so they finish together, and the median stretch that a very short
    line borrows from the lines around it (see studio_tts.py) is about the same on every GPU. Never an empty group; no lines, no groups.
    """
    n = len(items)
    if n == 0:
        return []
    k = min(max(1, max_gpus), max(1, math.ceil(n / max(1, lines_per_gpu))))
    return [items[i::k] for i in range(k)]


def frame_ranges(frames: int, per_segment: int = FRAMES_PER_SEGMENT, max_pieces: int = FRAME_MAX_PIECES) -> list:
    """[(start, end), ...] covering frames 0 to `frames` exactly once, in order, in at most `max_pieces` pieces of at least `per_segment` frames where it can."""
    frames = max(0, int(frames))
    if frames == 0:
        return []
    n = min(max(1, max_pieces), max(1, math.ceil(frames / max(1, per_segment))))
    per = math.ceil(frames / n)
    return [(i * per, min(frames, (i + 1) * per)) for i in range(n) if i * per < frames]
