"""How a video render is split over workers. Pure functions (no Modal, no network), so they are tested on their own.

A render has two long steps, and on the first measured render (a 3.8-minute video, 59 spoken lines, 17 minutes in all) they were 97% of the time:
  - speaking the lines: 542 s (53%), every line one after another on ONE GPU;
  - drawing the frames: 451 s (44%), on 12 CPU workers.
Both are the same work done many times over, so both can be split: the lines over a few GPUs, the frames over more CPU workers. The cost is about the same (the
same work is paid for) plus a model load for each extra GPU.
"""
import math

VOICE_LINES_PER_GPU = 10      # fewer lines than this are not worth another GPU (each one loads the voice model first)
VOICE_MAX_GPUS = 5            # two renders at once use all 10 GPUs a Modal workspace may run (a third waits for one to finish)
FRAMES_PER_SEGMENT = 90       # a segment is at least this many frames (three seconds of video)
FRAME_MAX_WORKERS = 64        # CPU workers for the frames of one video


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


def frame_ranges(frames: int, per_segment: int = FRAMES_PER_SEGMENT, max_workers: int = FRAME_MAX_WORKERS) -> list:
    """[(start, end), ...] covering frames 0 to `frames` exactly once, in order, in at most `max_workers` pieces of at least `per_segment` frames where it can."""
    frames = max(0, int(frames))
    if frames == 0:
        return []
    n = min(max(1, max_workers), max(1, math.ceil(frames / max(1, per_segment))))
    per = math.ceil(frames / n)
    return [(i * per, min(frames, (i + 1) * per)) for i in range(n) if i * per < frames]
