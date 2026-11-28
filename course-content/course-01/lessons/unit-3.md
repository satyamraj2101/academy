# Lesson 13: The words of technology and projects
minutes: 10

## Lesson text

Before we define CLM, you need a few everyday technology words. They appear in every CLM meeting. None of them is hard.

### Technology words

- **Software.** Programs that run on a computer, a phone or the internet.
- **Cloud.** Software that runs on a company's computers on the internet, so you open it in a browser. You do not install it yourself.
- **Database.** An organised store of information, like a very large, very fast spreadsheet. A CLM tool keeps its records in one.
- **Field.** One piece of information in a record, such as "start date".
- **Record.** All the fields for one thing. One contract has one record.
- **Workflow.** A set of steps that moves a task from one person to the next, with rules about who does what.
- **Integration.** A connection between two tools, so they share information. A CLM tool might connect to a sales tool, so a signed deal appears in both.
- **API.** The way two tools talk to each other. You do not need to build one. You only need to know it exists when someone says "there is an API for that".
- **Permissions.** Who is allowed to see or change what.
- **Audit trail.** A record of who did what, and when. It cannot be quietly changed.

### Project words

A CLM tool does not start working by itself. A team sets it up in a **project**.

- **Requirement.** A clear statement of something the tool must do. "Send an alert 60 days before each renewal."
- **Stakeholder.** Someone who cares how the tool works.
- **Scope.** What the project will do, and what it will not.
- **Configuration.** Choosing settings in a tool, without writing code.
- **Go-live.** The day the tool starts being used for real work.
- **UAT.** User acceptance testing. Real users try the tool and say whether it does what they need. (More in Part D.)

### In a client conversation

You will hear: "We need the tool to connect to our finance system." That is an **integration**. "We need only legal to see this field." That is a **permission**. "We need to show who approved what." That is an **audit trail**.

### What you do

You translate each sentence into one of these words. That makes it possible to write a clear requirement.

## Key terms
- **Cloud**: software you use over the internet, without installing it.
- **Database**: an organised store of information.
- **Integration**: a connection that lets two tools share information.
- **Permissions**: the rules for who can see or change what.
- **Audit trail**: a record of who did what, and when.
- **Requirement**: a clear statement of something a tool must do.
- **Configuration**: choosing settings in a tool without writing code.
- **Go-live**: the day a tool starts being used for real.

## Exercise
```json
{"kind":"match","title":"Say it in the right word","prompt":"Match each client sentence to the word it describes.","explanation":"Turning a sentence into the right word is the first step in writing a requirement.","required":false,"pairs":[
{"id":"p1","situation":"\"Our finance system should get the contract value automatically.\"","answer":"Integration","why":"Two tools share information."},
{"id":"p2","situation":"\"Only the legal team may edit this field.\"","answer":"Permissions","why":"It controls who can change what."},
{"id":"p3","situation":"\"We must be able to show who approved the deal, and when.\"","answer":"Audit trail","why":"It is a record of who did what and when."},
{"id":"p4","situation":"\"Send an alert 60 days before each renewal.\"","answer":"Requirement","why":"It is a clear statement of what the tool must do."},
{"id":"p5","situation":"\"We start using the tool with real contracts on 1 October.\"","answer":"Go-live","why":"Go-live is the day real use begins."}],"distractors":["Database","Cloud"]}
```

## Check
Q: What is a record in a CLM tool?
- All the fields for one contract *
- A video
- A signature
Why: A record holds the fields for one thing, such as one contract.

Q: A client wants their sales tool and CLM tool to share information. What is this called?
- Integration *
- Audit trail
- Go-live
Why: Connecting tools so they share information is an integration.

Q: What is configuration?
- Choosing settings in a tool without writing code *
- Writing a contract
- Signing a contract
Why: Most CLM work is configuration, not coding.

# Lesson 14: CLM, defined
minutes: 10

## Lesson text

You now know what a contract is, how it is built and why it needs care. You also know the vocabulary. Here is the full definition.

### The definition

**Contract Lifecycle Management (CLM)** is the practice, and the software, for managing every contract from the first request to its end, so that the company can find it, follow its rules and learn from it.

Break it into three parts.

1. **Practice.** A company decides how contracts are requested, written, approved and tracked.
2. **Software.** A tool helps people follow that practice, and keeps the records.
3. **Result.** The company can **find** contracts, **follow** their promises and **learn** from the whole set.

### Why a tool, and not only a spreadsheet

A spreadsheet can list contracts. But it does not send alerts by itself, move an approval to the next person, keep the text beside the data, or show who changed what. A CLM tool does all of this in one place.

### What a CLM tool usually includes

- A **repository** of all contracts.
- **Workflows** for requests and approvals.
- **Templates and clause libraries** for approved wording.
- **Alerts** for important dates.
- **Reports** across all contracts.
- **Connections** to other tools, such as sales and finance.

### Real tools, in one paragraph

CLM tools exist from many companies. Names you will hear include DocuSign CLM, Ironclad, Icertis, Sirion and Leah. They differ in size, price and focus, but each is built around the same ideas you are learning here. This course teaches the ideas. It does not rank or tour any product. Once you know the ideas, any tool is easier to learn.

### In a client conversation

"We keep everything in a shared folder. Why do we need a tool?" You answer with the three results: find, follow, learn. "Show me the last time we could not find a contract. What did it cost?"

### What you do

You do not sell the tool. You help the client say what they need, then match it to the ideas in this course.

### Lily's one-sentence answer

Asked at a client meeting what CLM is, Lily says: "It is the way we keep every promise a company makes in a contract visible, on time, and easy to find."

## Key terms
- **CLM**: contract lifecycle management, the practice and software for managing contracts from request to end.
- **Practice**: the way a company has decided to work.
- **Reports**: summaries across all contracts, such as renewals by month.
- **Clause library**: a collection of approved clauses to reuse.
- **Template**: a ready-made contract with approved wording.

## Check
Q: Which three results does CLM aim for?
- Find, follow and learn *
- Print, fold and file
- Buy, sell and hold
Why: Companies want to find contracts, follow their promises and learn from them.

Q: Why is a spreadsheet not enough?
- It does not send alerts, route approvals or keep text with data *
- It cannot hold numbers
- It is always free
Why: A tool combines storage, workflow and alerts in one place.

Q: In this course, how are real CLM tools treated?
- As examples of the same ideas, without ranking or touring them *
- As the only correct way
- Not mentioned at all
Why: The course teaches ideas that apply to any tool.

# Lesson 15: The eight stages, and the signature line
minutes: 14

## Lesson text

The welcome unit told the journey of one contract as a story. Now we name each stage properly, and look at where CLM helps. We also draw one line that matters: the **signature line**.

### The eight stages

| # | Stage | What happens | What CLM adds |
|---|---|---|---|
| 1 | **Request** | Someone asks for a contract | A form that collects what is needed |
| 2 | **Author** | A draft is written | Templates and approved clauses |
| 3 | **Negotiate** | Both sides agree on wording | Tracked changes and version history |
| 4 | **Approve** | Internal people say yes | Automatic routing to the right approvers |
| 5 | **Sign** | Both sides sign | Electronic signature |
| 6 | **Store** | The signed contract is kept | A searchable repository |
| 7 | **Manage** | Promises and dates are tracked | Alerts and obligation tracking |
| 8 | **Renew or end** | A decision is made | Reports that show what is coming up |

### The signature line

Draw a line between stage 5 and stage 6. Everything above it happens **before** the contract is binding. Everything below happens **after**.

- **Above the line**, the goal is to reach a good deal quickly and safely.
- **Below the line**, the goal is to keep the promises that were made.

Many companies spend most of their effort above the line. But the money is lost below it: missed dates, missed discounts, unwatched duties. That is why a good CLM project looks at both sides.

### Industry panel

- **Software sales:** a lot of effort above the line, to close deals quickly.
- **Manufacturing supply:** a lot of effort below the line, to track delivery and quality over years.
- **Healthcare:** heavy approval above the line, and heavy tracking of rules below it.

### In a client conversation

"We spend ages getting contracts signed, and then forget them." That sentence tells you the client needs help **below** the line.

### What you do

You map the client's real steps onto the eight stages. You mark where it hurts. Then you write the requirements for those stages first.

## Key terms
- **Stage**: one step in the contract lifecycle.
- **Author**: to write the first version of a contract.
- **Negotiate**: to agree wording with the other side.
- **Obligation**: something a party has promised to do.
- **Signature line**: the point after which a contract is binding. Stages above it build the deal. Stages below it keep the deal.
- **Version history**: a record of each version of a document and what changed.

## Exercise
```json
{"kind":"match","title":"Which stage does this help?","prompt":"Match what CLM adds to the stage it helps.","explanation":"Each CLM feature belongs to a stage. Knowing the stage tells you which requirement to write.","required":false,"pairs":[
{"id":"p1","situation":"A form that collects what is needed for a contract.","answer":"Request","why":"This is how requests are collected."},
{"id":"p2","situation":"Approved clauses to reuse in a draft.","answer":"Author","why":"Libraries help when writing a draft."},
{"id":"p3","situation":"Tracked changes between two sides.","answer":"Negotiate","why":"Tracked changes show what each side wants."},
{"id":"p4","situation":"Routing the contract to the finance director.","answer":"Approve","why":"Approval routing moves the contract to the right person."},
{"id":"p5","situation":"An alert 60 days before a renewal.","answer":"Manage","why":"Alerts help keep promises after signing."}],"distractors":["Sign","Store"]}
```

## Check
Q: Which stages are above the signature line?
- Request, author, negotiate, approve and sign *
- Store, manage and renew
- Only sign
Why: Stages 1 to 5 build the deal. Stages 6 to 8 keep it.

Q: A client says, "We forget contracts after signing." Where do they need help?
- Below the signature line *
- Above the signature line
- Nowhere
Why: Tracking and renewal happen after signing.

Q: Which stage uses version history?
- Negotiate *
- Store
- Renew
Why: Version history shows how wording changed during negotiation.

# Lesson 16: The contract record
minutes: 12

## Lesson text

At the heart of every CLM tool is the **contract record**. If you can design a good record, you understand most of CLM.

### What is in a record

A record holds three kinds of information.

1. **The document.** The contract itself, as a file. It can be searched.
2. **The facts.** The fields pulled out of the contract, such as parties, value and dates. This is **metadata**.
3. **The story.** The history: who requested, who approved, who changed what, and when.

### Common fields

| Field | Why it matters |
|---|---|
| Contract title | To tell contracts apart |
| Contract type | Decides fields and approvals |
| Parties | Who made the promise |
| Start date | When the contract begins |
| End date | When it stops |
| Renewal type | Automatic, manual, or none |
| Notice period | How early to tell the other side |
| Value and currency | How much is at stake |
| Owner | The person responsible |
| Status | Draft, in approval, active, expired and so on |

### Fields you type, and fields the tool reads

Some fields are typed by a person. Others can be **extracted** from the text by software. Extraction saves time but can be wrong, so a person should check the important ones.

### Keep records clean

- Use **picklists** (a fixed list of choices) where you can, so people do not spell the same thing three ways.
- Make important fields **required**, so a record is never half empty.
- Decide the **format** for dates and money, and keep to it.

### In a client conversation

"Every team uses different words for the status." The fix is a single picklist with agreed choices.

### What you do

You work with the client to choose the smallest set of fields that answers their real questions. More fields do not make a better record. They make it harder to keep up to date.

### Lily's rule

"Before I add a field, I ask: who will use this, and what question will it answer?"

## Key terms
- **Contract record**: everything a tool keeps about one contract: the document, the facts and the history.
- **Extraction**: using software to read facts out of a document.
- **Picklist**: a fixed list of choices for a field.
- **Required field**: a field that must be filled in.
- **Owner**: the person responsible for a contract.
- **Status**: where a contract is in its life, such as draft or active.

## Exercise
```json
{"kind":"order","title":"Design a record, step by step","prompt":"Put the steps for designing a good contract record in order.","explanation":"Start from the questions people ask. The fields come last.","required":false,"items":[
{"id":"i1","text":"Ask which questions people need answered","why":"Fields exist to answer questions."},
{"id":"i2","text":"List the facts needed to answer them","why":"This turns questions into data."},
{"id":"i3","text":"Decide which facts are typed and which are read from the text","why":"This decides the work needed."},
{"id":"i4","text":"Choose picklists and required fields","why":"This keeps records clean."},
{"id":"i5","text":"Test with a few real contracts","why":"A test shows what is missing."}]}
```

## Check
Q: Which three kinds of information does a record hold?
- The document, the facts and the history *
- Price, colour and size
- Email, phone and address
Why: A record keeps the file, the metadata and the story.

Q: Why use a picklist?
- So the same thing is not spelled three ways *
- To make the screen bigger
- To slow people down
Why: Fixed choices keep records consistent.

Q: How should you decide which fields to add?
- Ask which question each field will answer *
- Add every field you can think of
- Copy another company's list
Why: Every field has a cost. Add only the ones that answer real questions.

# Lesson 17: What CLM is not
minutes: 10

## Lesson text

Knowing the edges of a topic helps you explain it. Here are common mix-ups.

### CLM is not just e-signature

**E-signature** lets people sign a document electronically. It is one stage, stage 5. CLM covers all eight stages. Many CLM tools include e-signature, and some connect to a separate one.

### CLM is not just storage

A shared folder stores files. A CLM repository also knows the facts inside each contract, and can act on them.

### CLM is not a replacement for lawyers

A tool does not give legal advice. It helps lawyers and business teams work faster, and see more. Judgement about risk still belongs to people.

### CLM is not the same as other business systems

- **CRM** manages customer relationships and sales.
- **ERP** manages money, orders and operations.
- **Procurement tools** manage buying.

CLM connects with these. It does not replace them. A CRM may hold a deal. CLM holds the contract for that deal.

### CLM is not only for big companies

Large companies use CLM for scale. But a small company with a dozen important contracts can also benefit. The effort should match the need.

### CLM is not a one-time project

A tool needs care after go-live: new contract types, new fields, people who leave, and rules that change.

### In a client conversation

"We already have e-signature, so we have CLM." You can answer: "E-signature covers one stage. CLM covers the other seven as well."

### What you do

You name what the client has already, and show where the gaps are. You do not argue for a tool. You help them see the full picture.

## Key terms
- **E-signature**: signing a document electronically.
- **CRM**: a system for managing customers and sales.
- **ERP**: a system for managing money, orders and operations.
- **Procurement tool**: a system for managing buying.
- **Go-live**: the day a tool starts being used for real.

## Exercise
```json
{"kind":"redflag","title":"Fix the myth","prompt":"Tap the statements that are myths about CLM.","explanation":"Each myth confuses CLM with one small part of it.","required":false,"source":"{{CLM is the practice and software for managing contracts across their whole life.|this is the correct definition}} {{!If we have e-signature, we have CLM.|e-signature is only one of eight stages}} {{A CLM tool keeps facts as well as files.|a repository knows the data inside contracts}} {{!CLM replaces the need for lawyers.|a tool does not give legal advice}} {{CLM connects with CRM and finance tools.|integrations are normal}} {{!After go-live the work is finished.|tools need care after go-live}}"}
```

## Check
Q: What does e-signature cover?
- One stage: signing *
- All eight stages
- Only storage
Why: E-signature is only the fifth stage.

Q: How does CLM relate to CRM and ERP?
- It connects with them and does not replace them *
- It replaces both
- It has nothing to do with either
Why: Each tool has its own job, and they share information.

Q: Is CLM a one-time project?
- No, it needs care after go-live *
- Yes, it is finished at go-live
- Yes, because tools never change
Why: New contract types, people and rules mean the tool must be looked after.

# Lesson MP3: Mini project — Build a contract record
minutes: 30

## Lesson text

You are now a CLM analyst at **Crumb & Co.**, the made-up bakery chain. Your lead asks you to design a contract record, so the team can answer real questions.

### The questions the team wants answered

1. Which contracts renew in the next 90 days?
2. Who owns each contract?
3. Which supplier contracts are worth more than 10,000 a year?
4. Which contracts have a notice period of 60 days or more?
5. Which contracts are still waiting for approval?

### Your task

1. For each question, write **which fields** are needed to answer it.
2. Build one table of fields, with these columns: **Field name**, **Type** (text, date, number, picklist), **Typed or extracted**, **Required?**
3. Write the **picklist choices** for Status and Renewal type.
4. Say which **two fields** you would check by hand after extraction, and why.

### Check yourself

- Does every question have the fields it needs?
- Did you avoid fields that answer no question?
- Did you use picklists for status and renewal type?
- Did you choose required fields on purpose?

### Model answer

| Field name | Type | Typed or extracted | Required? |
|---|---|---|---|
| Contract title | Text | Typed | Yes |
| Contract type | Picklist | Typed | Yes |
| Counterparty | Text (linked to party record) | Typed | Yes |
| Owner | Text | Typed | Yes |
| Status | Picklist | Typed | Yes |
| Start date | Date | Extracted | Yes |
| End date | Date | Extracted | Yes |
| Renewal type | Picklist | Extracted | Yes |
| Notice period (days) | Number | Extracted | Yes |
| Annual value | Number | Extracted | Yes for supplier contracts |
| Currency | Picklist | Extracted | Yes with value |

**Status choices:** Draft, In approval, Signed, Active, Expired, Ended.
**Renewal type choices:** Automatic, Manual, None.

**Which fields answer which question:**
1. Renewal in 90 days: End date, Renewal type, Status.
2. Owner: Owner.
3. Over 10,000: Contract type, Annual value, Currency.
4. Notice period 60 days or more: Notice period.
5. Waiting for approval: Status.

**Check by hand:** Notice period and End date. They drive the alerts, and a wrong date means a missed deadline.

### What you practised

You started from questions, not fields. That is how good records are designed.

## Assignment
Complete the field table, the picklist choices, and the two fields you would check by hand. Explain each choice in one sentence.

## Key terms
- **Field type**: the kind of value a field holds, such as text, date or number.
- **Linked record**: a field that points to another record, such as a party.
- **Question-first design**: choosing fields by the questions they answer.

## Check
Q: Which field decides whether a contract renews by itself?
- Renewal type *
- Owner
- Contract title
Why: Renewal type says whether a contract renews automatically.

Q: Which two fields would you check by hand after extraction?
- Notice period and end date *
- Owner and title
- Status and currency
Why: They drive alerts, so mistakes cost the most.

Q: How should you decide which fields to include?
- Start from the questions people ask *
- Include everything
- Copy a template without checking
Why: Question-first design keeps records useful and small.
