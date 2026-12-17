# Course rules: the plan's own rules for every script

A course plan says what its videos may and may not do ("Must avoid", "Real examples", "Facts to rely on", the brief's tone and minutes per lesson, the glossary,
and each lesson's "New terms" note). The engine reads those into one rule set (`src/stage/course-rules.mjs`) and both the script writer and the review obey it.

## Where the rules come from

`GET /academy/lesson-record` sends the engine the parts of the plan it needs (`plan`: brief, requirements, glossary, every lesson with its notes).
`fetchLesson` attaches it as `lesson.coursePlan`; `rulesFromPlan(plan, { lessonId })` turns it into a plain JSON rule set. Nothing is stored apart from the
plan itself, so editing the plan changes the rules on the next script. A course with no plan, or a plan that names no rule, gets no rules and the engine
behaves as it always did.

| Plan says (any wording that matches) | Rule |
|---|---|
| "exclamation marks" (Must avoid or tone) | no `!` anywhere: narration, cards, quiz, Indoo, Lily, hints |
| "marketing or promotional language" | a list of marketing words is refused |
| "naming, ranking or making claims about any ... product or vendor" | vendor and product names, ranking phrases |
| "legal advice for a specific country" | named countries or statutes with legal words, "the law requires" |
| "real prices" / "real dates" | currency amounts / calendar dates the lesson text does not itself give |
| "real company names" and the "made-up companies: A (about), B (about) ..." list | only those companies, or names the lesson text gives |
| "Running example for Modules 5 to 7: ..." | a note when a lesson in those modules uses other companies |
| "real contract wording" / "copying text" | legal-ese such as "hereinafter", "whereas" |
| "using a term before the lesson that teaches it" | term-order check (below) |
| "platform features that are not built, such as a, b or c" | those phrases, when said about the course platform |
| brief "Lessons run 8 to 12 minutes" | length check; the writer is asked for longer scenes |
| Facts to rely on | in every prompt (writer, planner, reviewers) as claims never to contradict |

## What happens when a rule is broken

* **No model call:** exclamation marks become full stops, and the opening card's sample date and price become neutral (`applyScene`). The engine's own
  prompts, the classroom scene and the quiz line ("Quiz time.") follow the course too (`forCourse`, `castScene(id, rules)`, `script.courseRules`).
* **Scene rewrite:** every other break is a problem on its scene (`checkScene`), sent back to the writer with the plain reason, using the existing
  scene-level rewrite (`writeScene`, then up to two rounds on the finished script). Only the broken scenes are written again.
* **Blocked:** what is still broken after the rewrites is a blocking flag with the plain reason ("scene 2 (s2-define): the product or vendor name ..."), so a
  person must fix the scene or dismiss the flag with a reason before the script can be approved.
* **Queued review of a saved draft** (`review-draft.mjs`) runs the same checks on the saved script and adds the result to `review.rules` and the flags.

## Term order

`New terms:` in a lesson's notes says which lesson teaches which term. A script for lesson N may not use a term that a later lesson teaches. A multi-word term or
an acronym is a problem ("the term X is taught later, in lesson 5.4 Checking the draft"); a single word may be a plain word, so it is only a note. A term that is
in the lesson's own text is the plan's business and is only a note ("the plan may need reordering").

## Length

`lengthReport(script, rules)` uses the same estimate as the batch pack (`estimateMinutes`) and warns in plain words when a script is under or over the course's
minutes. The writer is asked for longer scenes (`lengthScale`); the floor on a scene's words is unchanged, so a short lesson text gives a short video plus a
warning, never invented filler.

## The course's world

A plan holds an example world: companies (name, what they are), recurring people (name, role), the asking character (Lily by default), a running example per
module range and a blocklist. It is read from "Real examples" (`Name (what it is)` lists, `Recurring people: Name (role)`, `Never use: a, b`) and an admin may set it
as fields (`doc.world`, saved through the normal plan edit), which win over the text. The writer gets it as hard context and must reuse the same companies in the
same role; the invented-name check allows exactly that list and still refuses stock names, real companies (a built-in list) and anything on the blocklist.
Soomy and Indoo are fixed. Wherever the prompts say Lily, the asking character's configured name is meant (`world.asker`); the checks use it too.

What is tied to the name Lily today:
* Only a name and text: the prompts (`show.mjs`, `write-chunked.mjs`, `write-script.mjs`), the audit and schema messages, the label under her face on the story card
  ("Lily · CLM analyst", `cards.mjs`), the cast card's third person and the `lily` field names in scripts.
* Her look: `stage/lily.mjs` draws her from the Open Peeps kit (CC0) with fixed parameters (hair, skin, clothes, glasses) and a set of faces; another look from the same
  kit is a parameter change, no new artwork. The face names (`LILY_FACES`) are the kit's.
* Her voice: none. Soomy reads her question aloud (`voice.mjs`), so a new asker needs no new voice. `cloud/studio_tts.py` still has an unused reference-voice path
  (`assets/studio/lily_ref.wav`); a separate voice for another asker would need a new reference clip.
* Needs drawing: a presenter other than Soomy and Indoo, or an asker that is not an Open Peeps person (a robot, an animal), needs new artwork and poses.
