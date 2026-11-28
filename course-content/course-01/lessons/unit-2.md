# Lesson 10: Every relationship is a contract
minutes: 12

## Lesson text

Think about who a company works with. Customers. Suppliers. Employees. Partners. Landlords. Every one of those relationships rests on a contract. That is why contracts matter in every industry.

### The main kinds of contract

| Kind | What it covers | Example |
|---|---|---|
| **Sales** | Selling to customers | A company sells software licences |
| **Procurement** | Buying from suppliers | A hospital buys medical gloves |
| **Employment** | Hiring people | A job offer and its terms |
| **Partnership** | Working with another company | Two firms sell a joint product |
| **Confidentiality** | Keeping information secret | An agreement before sharing plans |
| **Lease** | Renting property or equipment | An office or a delivery van |

### Who uses CLM, and why

- **Sales teams** want contracts signed quickly.
- **Procurement teams** want good terms and no surprise costs.
- **Legal teams** want risks managed.
- **Finance teams** want to know what money is coming and going.
- **Operations teams** want to know what must be delivered, and when.

Different people care about different parts of the same contract. A good CLM tool shows each team what it needs.

### Industry panel

- **Software:** many customer subscriptions that renew every year.
- **Healthcare:** supplier contracts with strict safety and data rules.
- **Manufacturing:** long supply chains, with delivery dates and quality terms.
- **Retail:** many small supplier and lease contracts across many shops.

The companies in these examples are made up. The patterns are real.

### In a CLM tool

A tool keeps a **contract type** for each contract. The type decides which fields appear, and which steps the contract must follow.

### How a client might ask

"Our sales contracts and our supplier contracts should not look the same in the tool."

That is a request for **separate contract types**.

### What you do

You list the types the company uses. For each type, you ask which fields and approvals it needs. You then set up each type in the tool.

### Lily across industries

Lily's first three projects are in three different industries. In each she asks the same questions: who are the parties, what are the promises, and which dates matter?

## Key terms
- **Sales contract**: a contract for selling to a customer.
- **Procurement**: buying goods or services from suppliers.
- **Contract type**: a label that decides which fields and steps a contract uses in a tool.
- **Lease**: a contract to rent property or equipment.
- **Confidentiality agreement**: a contract to keep shared information secret.

## Exercise
```json
{"kind":"match","title":"Which kind of contract?","prompt":"Match each situation with the kind of contract.","explanation":"The kind of contract tells you which fields, approvals and risks matter most.","required":false,"pairs":[
{"id":"p1","situation":"A hospital buys gloves from a supplier.","answer":"Procurement","why":"Buying from a supplier is procurement."},
{"id":"p2","situation":"A software firm sells yearly licences to customers.","answer":"Sales","why":"Selling to customers is a sales contract."},
{"id":"p3","situation":"Two firms agree to share secret product plans.","answer":"Confidentiality","why":"The promise is to keep information secret."},
{"id":"p4","situation":"A shop rents its premises from a landlord.","answer":"Lease","why":"Renting property is a lease."},
{"id":"p5","situation":"A company hires a designer.","answer":"Employment","why":"Hiring people is employment."}],"distractors":["Partnership","Redline"]}
```

## Check
Q: Why might sales and supplier contracts need separate types in a CLM tool?
- They need different fields and approval steps *
- They use different fonts
- They are signed on different days
Why: Different contracts need different information and checks.

Q: Which team most wants to know what money is coming in and out?
- Finance *
- Facilities
- Marketing
Why: Finance tracks the money that contracts create.

Q: A hospital buys gloves from a supplier. What kind of contract is this?
- Procurement *
- Employment
- Lease
Why: Buying from a supplier is procurement.

# Lesson 11: The five breakdowns without CLM
minutes: 12

## Lesson text

What happens when a company manages contracts with email, shared folders and memory? The same five problems appear again and again. This lesson names them, so you can spot them.

### 1. Lost

Nobody can find the contract. It is in someone's inbox, or on a laptop that has left the company. When a dispute comes, the company cannot prove what it agreed.

### 2. Late

Requests wait in a queue. A draft takes days to reach the right person. An approval sits in an inbox while a customer waits. Deals slow down.

### 3. Missed

A date passes without anyone noticing. A renewal runs on for another year. A notice deadline goes by. The company is locked in.

### 4. Inconsistent

Each person uses a different version of the wording. One contract gives a 30-day payment term. Another, with the same kind of customer, gives 90. Nobody planned it.

### 5. Invisible

Leaders cannot see the whole picture. They cannot answer "How many contracts do we have with this supplier?" or "What do we owe next quarter?" without weeks of searching.

### How CLM answers each one

| Breakdown | What CLM adds |
|---|---|
| Lost | A repository: one safe, searchable place |
| Late | Workflow: requests and approvals that move on their own |
| Missed | Alerts: reminders before dates |
| Inconsistent | Templates and clause libraries: approved wording to reuse |
| Invisible | Reports: a view across all contracts |

### In a client conversation

A client rarely says, "We have a missed problem." They say, "We were surprised by a renewal last month." You listen for the story and name the pattern behind it.

### What you do

You ask three questions for each pain: What happened? How often? What did it cost? The answers become the reason for the project.

### Industry panel

- **Software:** missed renewals are common because of the number of customers.
- **Manufacturing:** inconsistent terms across suppliers are common.
- **Healthcare:** lost or hard-to-find contracts are a risk when an audit comes.

## Key terms
- **Repository**: one safe, searchable place for all contracts.
- **Workflow**: a set of steps that moves a task from person to person automatically.
- **Alert**: a reminder sent before an important date.
- **Template**: a ready-made contract with approved wording.
- **Clause library**: a collection of approved clauses that can be reused.

## Exercise
```json
{"kind":"match","title":"Which breakdown is this?","prompt":"Match each story with the breakdown behind it.","explanation":"Naming the pattern is the first step in any CLM project.","required":false,"pairs":[
{"id":"p1","situation":"Nobody can find the signed contract during a dispute.","answer":"Lost","why":"The contract cannot be found."},
{"id":"p2","situation":"A deal waits for a week because an approval sits in an inbox.","answer":"Late","why":"The work is moving slowly."},
{"id":"p3","situation":"A contract renews for another year because nobody saw the date.","answer":"Missed","why":"A date passed unnoticed."},
{"id":"p4","situation":"Two similar customers have very different payment terms.","answer":"Inconsistent","why":"Wording and terms vary without a plan."},
{"id":"p5","situation":"A leader cannot say how much the company owes next quarter.","answer":"Invisible","why":"There is no view across all contracts."}]}
```

## Check
Q: Which CLM feature answers "Missed"?
- Alerts before dates *
- A bigger screen
- A longer contract
Why: Alerts remind people before a date passes.

Q: Which breakdown do templates and clause libraries fix?
- Inconsistent *
- Lost
- Invisible
Why: Approved wording makes contracts more consistent.

Q: A client says: "We were surprised by a renewal last month." Which pattern is behind it?
- Missed *
- Lost
- Late
Why: A date passed without anyone noticing.

# Lesson 12: How value leaks
minutes: 12

## Lesson text

When contracts are not managed, a company loses money without noticing. This is called **value leakage**. It is not a single big mistake. It is many small ones.

### Where the leaks are

1. **Missed renewals.** The contract renews at a higher price, or for a service nobody uses.
2. **Missed discounts.** The contract gives a discount at a spend level. Nobody checks, so the discount is never claimed.
3. **Price increases.** A supplier raises the price. The contract says the rise is capped. Nobody notices it went over.
4. **Duties nobody tracked.** The supplier promised a service level. It was not met. Nobody claimed the credit the contract allows.
5. **Unused value.** A company pays for more than it uses, because nobody compared the contract with real use.

### A small example

Crumb & Co. signs a one-year software contract worth 12,000. It renews automatically unless the bakery gives 60 days' notice. The contract also says the price may rise by up to 5% on renewal.

If nobody gives notice, the bakery is locked into another year. At a 5% rise, that is 12,600. If it no longer needs the software, it has paid 12,600 for nothing.

### In a CLM tool

A tool keeps the dates and the numbers. It sends an alert before the notice date. It can also show the value of the contract that is about to renew.

### How a client might ask

"Show me everything renewing in the next 90 days that costs more than 10,000, and warn us in time."

### What you do

You set the alert timing by counting back from the **last day to give notice**, not from the end of the contract. You then check the alert reaches the right person, and that it comes with enough time to act.

### Honest numbers

You may see big claims on the internet about how much money companies lose. Be careful: studies differ, and the numbers depend on how they were measured. In this course you will work from your own examples, where you can see the sums.

### Lily and the quiet renewal

Lily notices a renewal in a client's list that had already passed. She asks, "Who was supposed to be watching this?" Nobody was. That question is the start of most CLM projects.

## Key terms
- **Value leakage**: money lost because contract terms were missed or not used.
- **Auto-renewal**: a contract that renews by itself unless someone ends it.
- **Price uplift**: an increase in price, often written as a percentage.
- **Service level**: a promised standard of service, such as response time.
- **Service credit**: money or credit owed back when a service level is missed.

## Exercise
```json
{"kind":"leak","title":"The renewal calculator","prompt":"Move the sliders. See what happens when the notice date passes.","explanation":"The notice period decides how early you must act. After that, the renewal is locked in.","required":false,"setup":{"mode":"renewal","annualValue":12000,"termMonths":12,"noticeDays":60,"upliftPct":5,"daysToRenewal":40}}
```

## Check
Q: What is value leakage?
- Money lost through missed or unused contract terms *
- A water leak
- A type of clause
Why: It is the quiet loss of money from contracts that are not managed.

Q: When should a renewal alert be counted back from?
- The last day to give notice *
- The day the contract was signed
- The day of renewal
Why: After the notice date, the renewal is locked in.

Q: A 12,000 contract renews with a 5% uplift. What does the new year cost?
- 12,600 *
- 12,050
- 17,000
Why: 5% of 12,000 is 600, so the new price is 12,600.

# Lesson MP2: Mini project — The leakage audit
minutes: 30

## Lesson text

You are the new analyst at a made-up company called **Northfield Foods**. Your lead gives you a small list of five contracts and asks one question: "Where could we be losing money?"

### The list

| # | Supplier | Annual value | Renewal date | Notice period | Notes |
|---|---|---|---|---|---|
| 1 | Brightline Software | 18,000 | 30 June | 60 days | Renews automatically. Price may rise 5%. |
| 2 | Cold Chain Logistics | 42,000 | 15 September | 90 days | Renews automatically. Discount of 4% if spend passes 40,000. |
| 3 | Ridge Packaging | 9,000 | 1 November | 30 days | Ends at the term. No renewal. |
| 4 | Metro Cleaning | 6,000 | 20 July | 45 days | Renews automatically. No uplift written. |
| 5 | Orbit Telecom | 24,000 | 10 August | 60 days | Renews automatically. Price may rise 8%. |

Assume today is **1 June**.

### Your task

For each contract, answer three questions:

1. **Last day to give notice.** Count back from the renewal date.
2. **What is the risk?** For example: renews automatically, big uplift, or a discount to check.
3. **What would you do?** For example: set an alert, check usage, or ask the supplier.

Then add one sentence: which contract needs attention first, and why.

### Check yourself

- Did you count notice back from the renewal date, not forward?
- Did you notice that one contract does not renew at all?
- Did you spot the discount that depends on spend?
- Did you put the urgent ones first?

### Model answer

| # | Last day to give notice | Risk | Action |
|---|---|---|---|
| 1 | 1 May (already passed) | Renewal is locked in. Price may rise 5% to 18,900 | Check whether the renewal was already confirmed. Ask the supplier about the uplift |
| 2 | 17 June | Notice date is near. The 4% discount (1,680) only applies if spend passes 40,000 | Check spend this year, and decide before 17 June |
| 3 | Not applicable | Ends at the term. No renewal | Decide if a new contract is needed before 1 November |
| 4 | 5 June | Notice date is days away. Renews automatically, no uplift written | Decide at once whether it is still needed |
| 5 | 11 June | Renewal is close. Price may rise 8% to 25,920 | Compare with other quotes, and decide before 11 June |

**Which first?** Contract 4 (5 June) is the most urgent, then 5 (11 June) and 2 (17 June). Contract 1's notice date has already passed, so the task is to check what was agreed.

### What you practised

You counted back from dates, put risks beside numbers, and chose what to do first. That is the real daily work in a CLM team.

## Assignment
Complete the table for the five Northfield Foods contracts. Then write the one sentence about which contract needs attention first, and why.

## Key terms
- **Audit**: a careful check of what is there, against what should be there.
- **Notice date**: the last day to tell the other side you do not want a renewal.
- **Priority**: which task to do first, based on how soon and how costly it is.

## Check
Q: Which Northfield contract has the nearest notice date from 1 June?
- Metro Cleaning, on 5 June *
- Brightline Software
- Ridge Packaging
Why: Counting 45 days back from 20 July gives 5 June.

Q: Which contract does not renew?
- Ridge Packaging *
- Orbit Telecom
- Metro Cleaning
Why: It ends at the term.

Q: Which contract has a discount that depends on spend?
- Cold Chain Logistics *
- Brightline Software
- Orbit Telecom
Why: It gives 4% if spend passes 40,000.
