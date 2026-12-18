# Click-through checklist: the course creation system on dev

About 20 minutes. Everything here is on **dev only**: https://spotclm-academy.pages.dev (sign in with your email code).
Nothing below needs a render or a paid model. Where a step could change real data, it says so.

Use the course **Contract Lifecycle Management - Introduction** or **Introduction to CLM** (the one made from a plan). Open it from
Academy, then Courses, then Discovery, and pick its plan. All the plan screens are tabs at the top of that page.

---

## 1. Changes tab (2 min)

1. Open the plan. Click the tab **Course status** (it shows the course against the plan).
2. Click **Update the plan from the course**. A preview opens. Click to confirm.
   - Correct: a message says it was **sent for approval**, and nothing changes in the plan yet.
   - If it says "nothing to change", the plan and course already match: edit a lesson title in the course builder first, then try again.
3. Click the tab **Changes** (it should show a number).
   - Correct: a card shows each item with **It was** and **It will become** side by side, and a yellow box lists what would go out of date (text, scripts, videos, quizzes).
4. Untick one item, type a reason, click **Approve**. Then open the **Changes** tab again.
   - Correct: only the ticked items were applied; the change log at the bottom has a line with your name and the reason.
5. Try **Reject** on another proposal.
   - Correct: it goes to the log with the reason, and the plan is unchanged.

## 2. Lesson board (3 min)

1. Click the tab **Lesson board**.
   - Correct: a line like "Text: 0 of 64 reviewed · Scripts: 1 approved · Videos: 1 of 64 live", and a table of lessons with Text, Video and Next columns.
2. Click the buttons **Videos**, **Lesson text**, **Plan**, **Everything**.
   - Correct: the same lessons each time, with different columns; **Videos** hides lessons that want no video.
3. Change **Show** to **Waiting on me**, pick a module, type in the search box.
   - Correct: the list narrows; the counter ("12 of 64 lessons") changes.
4. Click a lesson title.
   - Correct: a panel shows its plan, text start and video state side by side, with arrows for the previous and next lesson, and **History of this lesson** (click it to open).
5. Leave the page and come back.
   - Correct: it reopens on the same view, filter and lesson.
6. If you see **Order check: N things**, open it.
   - Correct: sentences like "X uses Y, which Z teaches later" or "A and B cover almost the same ground".

## 3. Memory tab and the reject chips (4 min)

1. Click the tab **Memory**.
   - Correct: sections **Rules**, **Suggested rules** (only after two lessons got the same reason), **From learners**, **Lessons learned**.
2. Type a rule (for example "Always give an everyday example for each new term") and click **Add rule**. Then **Edit** it, then **Retire** it, then open "1 retired rule" and **Restore** it.
   - Correct: each click shows a message and the list updates.
3. In the course builder, open **AI Studio / Scripts and videos**, and open a script waiting for review (for example *Every relationship is a contract*).
   - **Do not press Approve and make the video**: that starts a render and costs money.
4. Scroll to **A note for the whole script**.
   - Correct: above the note box there are grey chips: *Wrong or invented facts, Sounds like legal advice, Hard to follow, Repeats itself, ...*. Tap two of them; they turn red.
   - Only press **Reject** if you really want to reject that script. If you do, check the **Memory** tab: the reason appears under **Lessons learned**.
5. In a review, click **This is expected** on a flag.
   - Correct: a box asks **why**; leaving it empty does not dismiss the flag.

## 4. Publish tab and asset pack (5 min)

1. Open the course builder (Courses, then the course) and click the tab **Publish**.
   - Correct: **Publish to production**, a red box "N things to fix before this can be published", a grey "notes" box, and the **Asset pack** section.
   - The **Publish version 1** button is greyed out while anything is red. That is right for the real courses today (no captions, starter text, unreviewed lessons).
2. A line says "Prod is not connected from this site yet". That is expected: nothing is sent to prod.
3. In **Asset pack**, click **Draw and draft**.
   - Correct: after a moment, a cover and a share image appear (navy background, the course title, "SpotCLM"), and text boxes for Description, Learning outcomes, SEO title, Meta description, Tagline, Tags, Instructor bio, each marked **Draft**.
   - This writes drafts and image files on dev only.
4. Click **Edit** on the SEO title, make it longer than 60 characters, and **Save**.
   - Correct: a red note says it is over 60 characters, and **Approve** will refuse until fixed.
5. Do **not** approve the asset pack on a real course unless you want its description and cover changed (approving writes them onto the course).
6. Click **Preview as a learner**.
   - Correct: the public course page opens in a new tab.

## 5. Failures tab and the pause switch (4 min)

1. Click the tab **Failures** on the plan page.
   - Correct: **This course: running**, a "Last 24 hours" line, **While you were away**, **What stopped or is waiting** (each item: what stopped, why, **Next:** one step), and notes like "Rendered 4 times".
   - Waiting for free quota should read **Waiting for free AI capacity ... It resumes about ...**, not "failed".
2. Click **Pause this course**, type a reason, and confirm.
   - Correct: it now says **paused** and offers **Switch it back on**. Other courses keep running.
   - **Click Switch it back on straight away.** Do not use the whole-engine pause on dev while anyone is rendering.
3. If the feed shows "N new", click **Mark as read**.
   - Correct: the red count on the tab disappears.

## 6. AI Engine page (2 min)

1. Open **AI Engine** in the left menu.
   - Correct: at the top, the same **Failures** panel for the whole engine, with **The whole engine: running** and a **Spending: zero** box.
2. In **Spending: zero**, click **Allow paid use...** and press Cancel on the question.
   - Correct: nothing changes. Do not switch paid use on.
3. Look at the **Run on** account picker on the page.
   - Correct: it is here, and no longer shown inside the script review, languages, scripts, or video editing screens.

---

## If something looks wrong

Write down: the tab, what you clicked, what you expected, what happened, and a screenshot. Add it to the tracker sheet.

Known and expected today (not bugs):
- Publish is blocked for the real courses (they have no captions on 15 videos, starter text, unreviewed lessons).
- Nothing reaches prod: prod is not connected and `deploy:prod` is off.
- The Memory tab's **Suggested rules** is empty until two different lessons are rejected for the same reason.
- E-mail notifications do not exist yet; the feed is inside the app only.
