# Lesson 07: What a contract is, and who is in it
minutes: 10

## Lesson text

A **contract** is a written promise between two or more sides. The law will enforce it. If one side breaks the promise, the other can ask a court, or another authority, to put it right.

You make contracts all the time. When you accept an app's terms, you agree to a contract. When you rent a flat, you sign one. Companies make thousands of them.

### Four things every contract needs

Laws differ between countries, but most systems look for the same four ideas.

1. **An offer.** One side proposes something. "We will build your website for a fixed price."
2. **Acceptance.** The other side agrees. "Yes, we accept."
3. **Something in return.** Each side gives something of value. One gives work. The other gives money. Lawyers call this **consideration**.
4. **Intent.** Both sides mean to be bound by the promise. A joke between friends does not count.

Some countries add more rules, such as a required form for certain contracts. That is why this course says when a rule depends on where you are.

### Who is in a contract

- **Parties.** The sides that make the promise. A party can be a person or a company.
- **Counterparty.** The other party, from your point of view. When your company buys software, the software company is the counterparty.
- **Signatories.** The people who sign for each party. A manager might sign for a company.
- **Stakeholders.** People who care about the contract but do not sign it. Finance cares about the price. Security cares about data.

### In a CLM tool

A CLM tool keeps the parties as **records**: a company name, an address, a contact. It links each contract to its parties, so you can ask, "show me every contract with this company."

### How a client might ask

"We have three different spellings of the same supplier. Can we see everything we signed with them?"

That is a request for **clean party records**.

### What you do

You make sure every party has one clean record. You ask how the company wants names written. You then merge duplicates.

### Lily meets her first contract

On her first day, Lily is shown a simple agreement for office cleaning. She circles the two parties, the thing being bought and the price. "Everything else," her lead says, "is detail on top of this."

## Key terms
- **Contract**: a written promise between two or more sides that the law will enforce.
- **Party**: a person or company that makes the promise in a contract.
- **Counterparty**: the other side in a contract, seen from your point of view.
- **Consideration**: what each side gives in return, such as work for money.
- **Signatory**: a person who signs on behalf of a party.
- **Stakeholder**: someone who cares about a contract but does not sign it.

## Exercise
```json
{"kind":"match","title":"Who is who?","prompt":"Match each situation with the right word.","explanation":"These five words come up in every CLM project.","required":false,"pairs":[
{"id":"p1","situation":"A bakery buys flour from a mill. From the bakery's view, the mill is the...","answer":"Counterparty","why":"The counterparty is the other side."},
{"id":"p2","situation":"The finance manager cares about the price but does not sign.","answer":"Stakeholder","why":"Stakeholders care about the contract but do not sign it."},
{"id":"p3","situation":"The owner signs for the company.","answer":"Signatory","why":"A signatory signs for a party."},
{"id":"p4","situation":"One side does work. The other pays money.","answer":"Consideration","why":"Each side gives something of value."},
{"id":"p5","situation":"The company and the supplier who make the promise.","answer":"Parties","why":"Parties make the promise."}],"distractors":["Redline","Metadata"]}
```

## Check
Q: Which of these is a party to a contract?
- A company that makes the promise *
- The font used in the document
- A folder
Why: A party is a person or company that makes the promise.

Q: In a software purchase, who is the counterparty from the buyer's view?
- The software company *
- The buyer's own finance team
- The signatory
Why: The counterparty is the other side.

Q: A client asks to see everything signed with one supplier, but the name is spelled three ways. What do you fix?
- The party records *
- The colour of the screen
- The notice period
Why: One clean record per party lets the tool find every contract.

# Lesson 08: The anatomy of a contract, as seen in a tool
minutes: 12

## Lesson text

Contracts look long, but most are built from the same few blocks. Learn the blocks and any contract becomes easier to read.

### The blocks

1. **Title and date.** Names the contract and says when it starts.
2. **Parties.** Who is making the promise.
3. **Background.** Sometimes called "recitals". A short story of why the contract exists.
4. **Definitions.** The exact meaning of important words. "Services" might mean "the work listed in Schedule 1."
5. **The main promises.** What each side will do. Often called the "scope" or "services".
6. **Money.** Prices, when to pay, late fees.
7. **Time.** How long the contract lasts, and how it ends or renews.
8. **Risk.** What happens if something goes wrong. Liability, indemnity and insurance live here.
9. **General terms.** Often called "boilerplate". Which country's law applies, how to send notices, what happens if a part is not valid.
10. **Signatures.** Who signs, and when.
11. **Schedules and attachments.** Extra pages, such as price lists or technical details.

### Clause, section, schedule

A **clause** is one numbered promise or rule. A **section** groups clauses on one topic. A **schedule** is an attachment that is part of the contract.

### Where each block lives in a CLM tool

| Block | What the tool keeps |
|---|---|
| Parties | Company records |
| Time | Start date, end date, renewal type, notice period |
| Money | Contract value, payment terms, currency |
| Risk | Clause tags, such as "liability cap" |
| Signatures | Who signed and when |
| The whole text | The document itself, searchable |

The facts pulled out of the text are called **metadata**. Metadata means "data about the contract". It is how a tool can answer "which contracts end in March?" without anyone reading them.

### How a client might ask

"Show me every contract that renews in the next 90 days, with its value."

That needs three pieces of metadata: renewal date, value and status.

### What you do

You list the fields the client needs. You decide where each comes from: typed in by a person, or read from the text by the tool. You then check a few contracts by hand to see that it is right.

### Industry panel

- **Software:** subscriptions, with renewal dates and usage limits.
- **Healthcare:** data protection clauses are prominent.
- **Manufacturing:** delivery dates and quality standards are central.

The blocks are the same everywhere. What matters most changes.

## Key terms
- **Clause**: one numbered promise or rule in a contract.
- **Definitions**: the section that gives exact meanings to important words.
- **Schedule**: an attached page, such as a price list, that is part of the contract.
- **Boilerplate**: standard general terms found in most contracts.
- **Metadata**: data about a contract, such as parties, dates and value.
- **Term**: how long a contract lasts.

## Exercise
```json
{"kind":"match","title":"Where does it belong?","prompt":"Match each piece of information to the block of the contract it belongs in.","explanation":"Knowing the block tells you where to look, and which field a tool needs.","required":false,"pairs":[
{"id":"p1","situation":"Invoices are due 30 days after receipt.","answer":"Money","why":"Payment timing sits in the money section."},
{"id":"p2","situation":"The contract runs for 24 months and renews yearly.","answer":"Time","why":"Length and renewal are about time."},
{"id":"p3","situation":"Which country's law applies.","answer":"General terms","why":"This is standard boilerplate."},
{"id":"p4","situation":"\"Services\" means the work listed in Schedule 1.","answer":"Definitions","why":"Definitions give words an exact meaning."},
{"id":"p5","situation":"Each side's liability is capped at the annual fee.","answer":"Risk","why":"Liability caps are about who bears the risk."}],"distractors":["Signatures","Background"]}
```

## Check
Q: What does the definitions section do?
- It gives exact meanings to important words *
- It lists the price
- It holds the signatures
Why: Exact meanings stop disputes over what a word covers.

Q: Which is metadata?
- The renewal date pulled out of the contract *
- The whole contract text
- A logo
Why: Metadata is data about a contract, such as its dates.

Q: A client wants contracts that renew in 90 days, with value. Which blocks do you need?
- Time and money *
- Background and signatures
- Schedules only
Why: Renewal comes from time. Value comes from money.

# Lesson 09: Reading legal wording
minutes: 12

## Lesson text

Legal wording can feel like another language. It is not magic. It is careful writing, with a few habits you can learn to spot.

### Habit 1: exact words

Contracts avoid vague words. One word can change who pays.

- **"Shall"** usually means a duty. "The supplier shall deliver by 1 May."
- **"May"** means a choice. "The buyer may cancel."
- **"Shall not"** means a ban.

### Habit 2: conditions

Many promises only apply **if** something happens. "If the delivery is late by more than ten days, the buyer may cancel." Find the "if" and ask what must be true first.

### Habit 3: exceptions

Look for "unless", "except" and "subject to". They cut back a promise. "The supplier is responsible for delays, **except** those caused by storms."

### Habit 4: numbers and dates

Check every number. Is it days or business days? Is the price with or without tax? Which currency?

### Habit 5: who is "the party"

Contracts use short names, like "the Supplier" and "the Customer". Always check whose duty a sentence describes.

### Read a short clause

> "The Supplier shall deliver the Goods within thirty (30) days of the Order Date, unless the delay is caused by an event outside the Supplier's control."

In plain words: the supplier has a duty to deliver within 30 days of the order. There is one exception: events the supplier cannot control.

### In a CLM tool

Tools can **tag** clauses, such as "delivery". Some can also flag unusual wording.

### How a client might ask

"Tell us when a contract has an exception that lets the supplier delay delivery."

That is a request for **clause detection**.

### What you do

You list the words and patterns that signal the clause, such as "unless", "except" and "outside the control". You test them on real examples, and keep a record of what the tool missed.

### A note on law

The words used for the same idea differ by country. This lesson teaches how to read. It does not decide what wording is valid where you live.

## Key terms
- **Shall**: the word that usually marks a duty.
- **Condition**: something that must be true before a promise applies, often starting with "if".
- **Exception**: wording that cuts back a promise, such as "unless" or "except".
- **Clause tag**: a label a tool puts on a clause, such as "delivery".
- **Plain-language summary**: the meaning of a clause in everyday words.

## Exercise
```json
{"kind":"redflag","title":"Spot the risky wording","prompt":"Tap the phrases a business reader should look at twice.","explanation":"Not every unusual word is a problem. Risky wording moves cost or control to your side.","required":false,"source":"The Supplier {{shall deliver the Goods within thirty (30) days|a clear duty with a clear number}} of the Order Date. {{!The Supplier may change the price at any time without notice|it lets one side change the price whenever it wants}}. The Customer {{shall pay each invoice within thirty (30) days|a normal, clear payment term}}. {{!The Customer may not end this agreement for any reason|it removes your way out}}. This agreement is governed by the law of {{the country named in Schedule 2|the governing law is stated}}."}
```

## Check
Q: Which word usually marks a duty?
- Shall *
- May
- Whereas
Why: "Shall" normally describes a duty.

Q: "The Supplier is responsible for delays, except those caused by storms." What is "except those caused by storms"?
- An exception *
- A condition about price
- A signature
Why: It cuts back the supplier's duty.

Q: What is the first thing to check in a number?
- Whether it means days or business days, and which currency *
- The font
- The colour
Why: Small details change the cost.

# Lesson MP1: Mini project — The anatomy hunt
minutes: 30

## Lesson text

Time to try it yourself. You will read a short made-up contract and pull out the facts a CLM tool would keep.

### The contract

This is a simplified, made-up agreement. It is invented for practice.

> **Service Agreement.** This agreement is made on 1 March 2026 between **Harbor Print Ltd** (the "Supplier") and **Crumb & Co.** (the "Customer").
>
> 1. **Services.** The Supplier shall print and deliver 5,000 menus each quarter.
> 2. **Price.** The Customer shall pay 2,400 per quarter, within 30 days of each invoice.
> 3. **Term.** This agreement lasts 12 months from 1 March 2026 and renews for further 12-month periods unless either party gives 60 days' written notice before the end of the term.
> 4. **Liability.** The Supplier's total liability is limited to the fees paid in the previous 12 months.
> 5. **Law.** This agreement is governed by the law stated in Schedule 1.
>
> Signed for the Supplier: M. Rao, Director. Signed for the Customer: T. Okafor, Owner.

### Your task

Fill in this record. Write one line for each field.

| Field | Your answer |
|---|---|
| Parties | |
| Contract start date | |
| Term (length) | |
| Renewal type | |
| Notice period | |
| Last day to give notice | |
| Payment amount and rhythm | |
| Payment terms | |
| Liability limit | |
| Governing law | |
| Signatories | |
| One thing you could not find | |

### Check yourself

Use this checklist before you look at the model answer.

- Did you name both parties exactly as written?
- Did you work out the last day to give notice, not just the number of days?
- Did you say whether the contract renews by itself?
- Did you note what is missing, such as the actual governing law?

### Model answer

| Field | Model answer |
|---|---|
| Parties | Harbor Print Ltd (Supplier) and Crumb & Co. (Customer) |
| Contract start date | 1 March 2026 |
| Term | 12 months |
| Renewal type | Automatic, for 12-month periods |
| Notice period | 60 days, in writing |
| Last day to give notice | 60 days before 28 February 2027 (the end of the term), which is 30 December 2026 |
| Payment | 2,400 per quarter |
| Payment terms | Within 30 days of each invoice |
| Liability limit | Fees paid in the previous 12 months |
| Governing law | Not stated in the text. It points to Schedule 1, which is missing |
| Signatories | M. Rao (Supplier) and T. Okafor (Customer) |
| One thing you could not find | The governing law, and the currency |

### What you practised

You turned a short contract into the fields a CLM tool needs. That skill is the base of every later lesson.

## Assignment
Fill in the record table for the Harbor Print agreement. Then add two sentences: the one field that was hardest to find, and how you would ask the client to fix it.

## Key terms
- **Record**: the set of facts a tool keeps about one contract.
- **Governing law**: the country's law that decides how the contract is read.
- **Currency**: the money a price is written in.
- **Last day to give notice**: the final date you can tell the other side you do not want to renew.

## Check
Q: Which date is the last day to give notice in the Harbor Print example?
- 30 December 2026 *
- 1 March 2026
- 28 February 2027
Why: Count 60 days back from the end of the term on 28 February 2027.

Q: Why do we note the governing law as missing?
- The text points to Schedule 1, which is not shown *
- It does not matter
- It is on page one
Why: A tool can only record what the contract actually states.

Q: What is metadata?
- Facts pulled out of a contract, such as dates and value *
- A second signature
- A type of clause
Why: Metadata is the data about a contract.
