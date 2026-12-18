# Google Colab batches

Spec items C6 to C8. An admin can send script writing, script reviews and approved video renders to **Google Colab** instead of Modal, with the
**Run on** choice (AI engine page and the video studio). Modal stays the default.

- **One Colab account, started by hand.** Open `academy_batch.ipynb` in Colab on a T4 runtime and press Run all. It takes the Colab jobs one at a
  time, sends the results back through the admin API, and stops when the queue is empty, when you press Stop, or after 11 hours.
- **Pull only.** The notebook never listens for requests, never serves files, and never runs as a standing worker.
- **Its own key.** Make a service key with "For the Google Colab notebook" ticked. That key can only claim Colab jobs. Keep it in Colab's
  Secrets panel, never in a cell or in this repository.
- **Nothing is lost.** Colab jobs wait in the same queue as every other job. The AI engine page shows how many wait and has a "Move them to
  Modal" button. A job cut off by Stop goes back to the queue for the next Colab run.

`academy_colab.py` runs the engine's own steps (`oracle-runner/src`) and the engine's own voice code (`oracle-runner/cloud/studio_tts.py`) on the
Colab GPU, and draws the frames on the Colab cores. It does not change or deploy anything on Modal.

Expected pace on a T4 runtime (2 cores, frames are the slow part): about 1 to 2 rendered lessons an hour, about 50 to 120 a month. Script
writing and review are limited by the free AI quotas, not by Colab.

Tests: `python3 -m unittest discover -s colab`
