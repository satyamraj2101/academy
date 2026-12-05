# SpotCLM Academy — Launch Plan

**Written:** 2026-11-25
**Supersedes:** the infrastructure sections of `SPOTCLM_ACADEMY_MASTER_PLAN.md` and `STRUCTURAL_REMEDIATION_PLAN.md`, both of which describe defects that have since been fixed. Where they disagree with this document, verify against the code before trusting either.

---

## 0. Decisions locked

| Area | Decision | Why |
|---|---|---|
| Hosting | Cloudflare free plan + Oracle Always Free as a job runner | I/O wait does not count toward the 10 ms Worker CPU limit, so heavy work can be proxied out |
| Student auth | **Clerk** (no MFA — accepted) | Removes a class of auth defects; free to 50,000 MRU |
| Admin auth | **Cloudflare Access** (unchanged) | Free to 50 seats, enforced at the edge, already working |
| AI | Primary use is **course creation**, not student tutoring | Gemini via AI Gateway for authoring; Workers AI for embeddings |
| Authoring | **Internal only.** No external instructors at launch | Instructor subsystem gets hidden, not deleted |
| Assessment | **Rules will be enforced** | Precondition for certificates meaning anything |
| Placement | Scaffold now, build later | Flagged "for future" |

### Oracle's role
Oracle runs **only** work that is bursty, slow, or CPU-heavy: course generation from source documents, document parsing, PDF rendering, bulk imports, scheduled digests. It is deliberately **not** in the student request path. If the Oracle node dies, jobs queue; students notice nothing.

---

## 1. What already exists (do not rebuild)

Verified against the code on 2026-11-25:

- **MCP server** — `mcp-server/` is a working `spotclm-academy-mcp` package. Thin wrapper over `/api/admin/academy/...`, authenticated with an `sk_...` service key. **Extend it.**
- **Certificates are real** — `signCertificate()`, `issueCertificateIfEligible()`, a public verify endpoint at `/api/certificates/verify/[credentialId]`, and a download endpoint. Signed with `CERTIFICATE_SECRET`. The master plan calling these "schema-only" is **out of date**.
- **`max_attempts` is enforced** — `quizzes/[id]/start.ts:31`. Also out of date in the master plan.
- **Zip import exists** — `import-zip.ts` (233 lines). Export does not.
- **AI Studio exists** — `AiStudioTab.tsx` (463 lines) plus a full course-builder suite.
- **Referral v2 is mature** — migration 0028 added configurable commission rates, fraud flagging and clawback; 0029 made credits spendable. The "fake ₹1000 base price" fraud bug is gone.

---

## 2. Known defects

| # | Defect | Severity |
|---|---|---|
| D1 | `auth/middleware.ts:90` writes to KV on **every authenticated request**. Caps the free plan at ~1,000 requests/day; also breaches KV's 1-write-per-second-per-key limit; non-atomic and eventually consistent, so it does not reliably rate-limit even on paid | **Critical** |
| D2 | Production is behind the repo — migrations 0025–0029 unapplied, phases 4–7 never deployed | **High** |
| D3 | Zero automated tests. Auth, payments, grading and certificates are all unverified | **High** |
| D4 | `academy_refresh_tokens` (migration 0013) exists but no code uses it — sessions live only in KV | Moot after Clerk |
| D5 | `time_limit_minutes` is read at quiz start but enforcement on **submit** is unverified | Medium |
| D6 | Academy code is a fork of the marketing site — fixes do not propagate between them | Medium |
| D7 | Two Cloudflare accounts (Academy in Aditya's, marketing in Satyam's). No Git connection on the Pages project | Medium |

---

## 3. Phases

### Phase 0 — Foundations
*Nothing else is safe until this is done.*

1. Fix **D1** — replace the KV rate limiter with Cloudflare's native edge Rate Limiting, or a Durable Object for atomic counting. Remove the per-request KV write entirely.
2. Apply migrations 0025–0029 to production, deploy current `main`, and record the deployed commit.
3. Create the GitHub org, move the repo in, connect the Pages project to Git so deploys stop being manual.
4. Consolidate Cloudflare accounts — one company-owned account, both people as members.
5. Write tests for the critical paths: register → login → enrol → pay → complete → certificate. These are the safety net for every later phase.
6. Rotate the Stripe and Gemini keys currently in `.dev.vars`.

**Exit criteria:** prod matches `main`, rate limiter fixed and verified, critical-path tests green.

---

### Phase 1 — AI course engine *(launch-critical)*

No courses, no launch. This is the path to real content.

**Three input modes, one pipeline:**

| Mode | Input | Pipeline |
|---|---|---|
| Prompt | Topic + audience + depth | LLM → outline → modules → lessons → quizzes |
| Source documents | PDF / PPTX / DOCX | Oracle parses → chunks → LLM structures → course |
| Transcript | Recording or text of you teaching | Oracle segments → LLM structures into lessons |

**Architecture:**
```
Admin UI → Worker (enqueue, <10ms) → Cloudflare Queue
                                          ↓
                            Oracle job runner (parse, LLM, assemble)
                                          ↓
                      Admin REST API via service key → D1
                                          ↓
                            Progress polled by admin UI
```
The Oracle runner reuses the **existing service-key auth** built for MCP — no new auth surface.

**Tasks:**
1. Define the job contract (job types, payload, status, progress, failure semantics).
2. Build the Oracle runner: Node service, Docker, cloudflared tunnel, queue consumer.
3. Document parsing for PDF / PPTX / DOCX.
4. Course assembly: outline → modules → lessons → quizzes, written through the admin API.
5. Extend AI Studio: generate, **edit**, regenerate a section, monitor job progress.
6. Route LLM calls through **AI Gateway** for caching, analytics and provider fallback.
7. **Zip export** to pair with the existing import. Same schema both ways, round-trip tested.
8. Extend the MCP server with the new authoring tools.

**Model choice:** Gemini 2.5 Flash for authoring — quality matters more than cost at low volume. Workers AI (free, 10,000 Neurons/day) for embeddings.

---

### Phase 2 — Clerk migration

1. Clerk app, India-appropriate social providers, email/password.
2. Add `clerk_user_id` to `academy_users`. **Keep the table** — every FK (enrollments, referrals, certificates, gamification, discussions) stays intact.
3. Clerk webhook → create/update the `academy_users` row on signup.
4. Replace 11 auth endpoints: login, register, logout, refresh, me, forgot-password, reset-password, change-password, setup-2fa, verify-2fa, middleware.
5. Replace frontend: `Login.tsx`, `Signup.tsx`, `Settings.tsx`, `ProtectedRoute`.
6. **Benchmark RS256 verification against the 10 ms CPU budget before committing.** Clerk's JWTs cost more CPU than the current HS256. Cache JWKS aggressively.
7. Retire the TOTP code paths and the KV session store.

**Risk:** if RS256 verification plus a D1 query exceeds 10 ms on common routes, the free plan stops being viable and this becomes the trigger to pay the $5.

---

### Phase 3 — Student experience

1. **Full-width layout.** 16 width constraints across student pages: 9 × `max-w-4xl`, 4 × `max-w-7xl`, 3 × `max-w-6xl`. Decide per surface — reading content genuinely benefits from a measure limit, so full-width should mean the *player and dashboard*, not article text.
2. Course view optimisation for students — curriculum clarity, progress visibility, resume-where-you-left-off, mobile.
3. Course player polish: fewer clicks between lessons, visible completion state.
4. Hide the instructor subsystem — routes, nav entries and any "apply to teach" CTA. Keep the code dormant.

---

### Phase 4 — Assessment enforcement and certificates

**Enforcement first. The certificate is only as credible as the exam behind it.**

1. Verify and fix `time_limit_minutes` enforcement on submit, not just at start.
2. Question banks with per-attempt shuffling.
3. Server-side attempt invalidation on timeout.
4. Confirm quiz submission checks enrolment on POST.

**Then credentialing:**

5. Migrate the existing signed certificate to **[Open Badges 3.0](https://www.imsglobal.org/node/208021)** (1EdTech, built on W3C Verifiable Credentials). You already sign credentials — this makes the format standard and externally verifiable.
6. Public verification page, human-readable, with the credential ID.
7. **Name them accurately: "SpotCLM Certificate of Completion."** Not "industry-recognised certification" — we stripped exactly that claim off the marketing site, and re-introducing it here would be the same problem in a new place.

Honest limit: Open Badges makes a credential *verifiable*, not *accredited*. Employer and ATS consumption is still the weak point industry-wide. Treat it as proof of completion, cryptographically backed.

---

### Phase 5 — Referral refactor

Referral v2 is functional, so this is a refactor, not a rebuild.

1. **Decide the model.** The current system is built around instructor/partner referrals (`apply-partner.ts`). With no external instructors, the live use case is **student-to-student**. Confirm which before refactoring.
2. `referred_by` stores a referral *code* as a string, not a user-ID FK — no referential integrity. Fix.
3. Self-referral and sockpuppet prevention. A `turnstile_enabled` setting exists in `system_settings`, seeded `false` and never read — wire it up.
4. Replace the string-interpolated SQL in `tree.ts`, and stop leaking `error.stack` to clients.
5. Reconcile commission accounting against real payments now that checkout is live.

---

### Phase 6 — Placement (scaffold)

Students find jobs. Build the spine now, flesh out later.

1. Schema: `academy_jobs` (title, company, description, location, type, experience, apply URL or email, posted/expiry, status).
2. Admin CRUD in the superadmin panel.
3. Student-facing list and detail, filterable.
4. **Eligibility gating** — tie visibility to course completion or certification. This is the natural link between Phases 4 and 6, and it gives the certificate real utility.
5. Defer: applications, resumes, employer accounts, matching.

---

## 4. Sequencing

```
Phase 0 ──┬── Phase 1 (AI engine) ──┐
          └── Phase 2 (Clerk) ──────┼── Phase 3 (student UX) ── LAUNCH
                                    └── Phase 4 (assessment + certs)

post-launch: Phase 5 (referral) ── Phase 6 (placement)
```

Phases 1 and 2 are independent and can run in parallel — one is admin-side, the other student-side.

**Launch MVP:** working Clerk auth, real courses, Razorpay live, a student can learn → complete → be certified, and admin can manage content.

---

## 5. Open risks

1. **10 ms CPU discipline.** Every route must stay inside it, permanently. Measure with `wrangler tail`. The instructor dashboard and large course payloads are the likely first casualties.
2. **Clerk RS256 cost** — see Phase 2. Benchmark before committing.
3. **Oracle idle reclamation** — reclaimed only if 7-day p95 CPU *and* network *and* memory are all under 20%. A job runner holding Postgres/Node memory should stay above it, but monitor.
4. **Single Oracle node** — no redundancy. Acceptable because nothing student-facing depends on it. Do not let that change without revisiting.
5. **Fork divergence (D6)** — the Academy and marketing site share a lineage but not fixes. Decide whether to reconcile or formally split.
6. **Video hosting is undecided.** R2 (cheapest, no adaptive bitrate), Bunny Stream (~10-20× cheaper than Cloudflare Stream, full features), or Cloudflare Stream. Decide before uploading real course video, not after.
