# Course 1: reading the blueprint as a day-one student

Written from the learner's seat: someone new to law, new to CLM, possibly new to project work. Companion to BLUEPRINT.md (draft 3). Everything here is a proposal for Satyam to accept or reject.

## 1. What I learned while "studying" the project side

I read what is publicly written about how CLM projects run. Most of it is vendor marketing, so I treat it as directional.

- **Phases are named differently by everyone.** One guide uses five phases: discovery, configuration and migration, integration and testing, training and pilot, go-live and optimisation. ContractPodAi (now Leah) describes Kick Off, Design, Configure, Deploy (with UAT) and Hypercare. A student will meet both vocabularies on the job. Sources: [Spellbook](https://spellbook.com/learn/clm-implementation-steps-timeline), [Leah/ContractPodAi](https://contractpodai.com/implementations).
- **Almost no source names standard documents.** They list activities, not deliverables. The nearest named outputs were a "design sign-off" covering integration design and documented configuration requirements, a CLM "existing process worksheet" from a research firm, and a go/no-go package with UAT results from a US state IT template. Sources: [Infotech](https://www.infotech.com/research/prepare-your-organization-for-a-successful-clm-project), [Maryland SDLC template](https://doit.maryland.gov:443/SDLC/Documents/SDLC%20Phase%2008%20Implementation%20Phase%20Single%20COTS.pdf).
- **I found no public source for a "CLM design workbook" or a standard approval-matrix template.** These are real working documents, but their names and shapes are each firm's own. The course must teach them as "common practice, often called different things", never as an industry standard.
- **Timelines quoted:** two to four months for a mid-size rollout, one to six months for simple setups, over a year for complex enterprises. All vendor-sourced, so the course says "typically, according to vendors".
- **Discovery** is described as: interview stakeholders, map the current process, document it, then write requirements; compare the ideal future state with today to find gaps. Sources: [ServiceNow community](https://www.servicenow.com/community/new-customer-onboarding-blog/tell-me-a-story-requirements-gathering-part-2/ba-p/3012494), [Sirion readiness guide](https://www.sirion.ai/library/clm-platform/clm-readiness-assessment/).
- **UAT** is general software practice, not CLM-specific: business owners write scripts that test requirements (not technology); exit criteria are set by defect severity; written business sign-off follows a pass/fail report. Source: [Oracle test guide](https://docs.oracle.com/cd/F26413_61/books/TestGuide/c-Execute-Acceptance-Tests-aeb136568.html).
- **Migration:** move executed contracts with active obligations first; expired ones can be metadata only; extraction of dates and parties from old documents is slow or needs AI; deciding which version governs is a human judgment. Sources: [Ironclad](https://ironcladapp.com/journal/contract-data/contract-migration), [SpotDraft](https://www.spotdraft.com/blog/legacy-contract-migration).
- **Gaps I could not fill from public sources:** SAP integration detail, e-signature integration depth, any standard CLM design document. These need an experienced consultant's input (Satyam or Aditya) before they are taught.

## 2. Where I get lost as a beginner

1. **The course opens with "the CLM career map" (roles) before I know what CLM is.** I do not yet care about roles. I want to see one contract live its life first.
2. **Words arrive before they are explained.** In the draft map I meet *counterparty, SLA, metadata, workflow, playbook, redline, delegation of authority, UAT, RACI, sandbox, integration, OCR, NLP* before most are defined. Unit 4 uses "playbook" a lesson before it is taught.
3. **Technology words are assumed.** The plan teaches legal vocabulary but not tech vocabulary: *field, record, rule, workflow engine, role and permission, API, integration, SSO, environment (dev, test, production)*. A lawyer-turned-career-changer and a software person each have a different half missing.
4. **Project-management words are assumed too.** *Stakeholder, scope, requirement, change request, sign-off, RACI, KPI.*
5. **Switching industries every unit would blur.** Lily in a different industry each time is great for breadth, but I lose track of who the client is and what they need. I need a fixed "case file" card at the top of each lesson.
6. **Twelve mini projects before I have seen one finished.** I can't write a good discovery plan until I have seen a good one. Each project needs a complete worked example first.
7. **I never touch a CLM.** I read about approval rules and fields but never set one. Even a simple practice step would make everything real.
8. **150 terms is too many to hold.** Without recall, the first 40 will be gone by Unit 6.
9. **"Certified" is ambiguous.** I would assume it means I am certified on a product. It must say plainly that it is a knowledge certificate, not a vendor certification.
10. **Real time is longer than "5 minutes".** Video plus exercise plus quiz is 15 to 20 minutes. I need honest time estimates.
11. **Unit 9 is eight documents back to back.** That is the heaviest part, placed where I am tired.

## 3. Questions a beginner will ask on day one (the course should answer them in lesson 1)

- Do I need to be a lawyer? Do I need to code?
- Which tool will I learn? (Answer honestly: none; the ideas carry across tools.)
- Will this get me a job? (We cannot promise this. Say what the course gives: vocabulary, understanding and a portfolio.)
- How long will it take, and can I skip parts?
- What do I do if I already work in legal, procurement, sales or IT?

## 4. Proposed changes

| # | Change | Why |
|---|---|---|
| 1 | **Lesson 1 becomes "One contract's life in five minutes"**: a jargon-free story from request to renewal. Roles move to Unit 8/9. | Gives the picture before the detail. |
| 2 | **Define every term at first use**, in line, and list it in the lesson's "new terms" card. Rule for writers: no term is used before it is defined. | Fixes the main confusion. |
| 3 | **Build tap-to-define glossary terms in the lesson text** (tap a term, see its meaning in the player). | Lets beginners stay in the flow. Needs building. |
| 4 | **Add a "Tech and project words" lesson** (fields, records, rules, workflows, roles, integrations, environments; stakeholder, scope, requirement, sign-off, RACI). Placed in Unit 3 before the lifecycle. | The missing half for lawyers and career-changers. |
| 5 | **Recall cards**: every lesson starts with 2 quick questions from earlier units. | Keeps 150 terms from fading. |
| 6 | **Case file card** at the top of each lesson: industry, who the client is, what they need, what term or document this lesson covers. | Stops industry switching from blurring. |
| 7 | **A completed worked example before every mini project**, shown as a full filled-in document. | I can't imitate what I haven't seen. |
| 8 | **A rule-builder exercise** ("if value is over X and type is Y, route to Z") and a **fill-the-table exercise**. | Lets learners practise configuring without a real tool. |
| 9 | **Document-name crosswalk** (for example "discovery report, current-state assessment and readiness assessment can be the same thing; design workbook, solution design and configuration specification overlap"). | Prepares learners for different employers' names. |
| 10 | **Portfolio**: each mini project output is saved to a "My portfolio" page the learner can download. | Real value for career-changers. |
| 11 | **Honest time and clear certificate wording** (knowledge certificate, not a vendor certification). | Trust, and protects SpotCLM. |
| 12 | **Move the heaviest content around**: split Unit 9 so a mini project follows every two documents, and put an energy-raising case at its start. | Fatigue. |
| 13 | **Subject-matter check before teaching**: Satyam or Aditya reviews anything about real project documents, SAP and e-signature integration, approval matrices. | Public sources do not cover it. |

## 5. What I would want at the end

A finished portfolio with a discovery plan, a future-state process flow, requirements with an approval matrix and a UAT outline; the vocabulary to follow a client meeting; and the confidence to read a contract and say which parts become fields, rules and approvals.
