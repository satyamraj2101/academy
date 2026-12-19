// Simulator content: one fictional company and the Redline desk missions set inside it.
// Everything here is teaching material, not legal advice. The company, people and counterparties are invented.
// The answer key (each clause's `truth`) stays on the server; renderMission strips it before anything reaches the browser.
// validatePack (run by the unit tests) checks every mission against the playbook.

import type { World, Mission } from './_simEngine';

export const LARKSPUR: World = {
  id: 'larkspur',
  company: 'Larkspur Retail Pvt Ltd',
  tagline: 'Omnichannel home and kitchen retailer, 140 stores across India',
  about: 'Larkspur sells home and kitchen products in stores and online. Legal is a team of four under the General Counsel. Contract reviewers can agree any position in the playbook, including its fallbacks. Anything outside the playbook goes to the General Counsel.',
  reviewer: 'You are a contract manager in the Larkspur legal team.',
  skills: {
    conf_scope: 'Confidentiality scope',
    ip: 'IP and know-how protection',
    covenants: 'Restrictive covenants',
    disputes: 'Governing law and disputes',
    liability: 'Liability and indemnity',
    term: 'Term, renewal and pricing',
    data: 'Data protection',
    control: 'Contract control and change',
  },
  playbook: [
    {
      id: 'nda.definition', title: 'NDA: what counts as confidential',
      standard: 'Mutual. Covers information either party discloses, in any form, for the stated purpose.',
      fallbacks: [
        { id: 'mutual', text: 'Make the definition mutual: information disclosed by either party to the other.' },
        { id: 'marking', text: 'Keep it, but require written information to be marked confidential.' },
        { id: 'narrow-purpose', text: 'Limit it to information about the named project only.' },
      ],
      escalate: 'Escalate if the other side refuses a mutual NDA while we will share our own information.',
    },
    {
      id: 'nda.exclusions', title: 'NDA: standard exclusions',
      standard: 'Four carve-outs: public information, information already known, information received lawfully from a third party, and information developed independently.',
      fallbacks: [
        { id: 'four-carveouts', text: 'Add the missing standard carve-outs so all four apply.' },
        { id: 'drop-public', text: 'Remove the public-domain carve-out.' },
        { id: 'oral-only', text: 'Apply the carve-outs to oral disclosures only.' },
      ],
      escalate: 'Escalate if the other side refuses the independent-development carve-out after one round.',
    },
    {
      id: 'nda.term', title: 'NDA: duration of obligations',
      standard: 'Agreement term up to 2 years. Confidentiality survives 3 years after it ends; trade secrets stay protected while they remain trade secrets.',
      fallbacks: [
        { id: 'five-years', text: 'Confidentiality survives 5 years, with trade secrets protected while they remain secret.' },
        { id: 'one-year', text: 'Confidentiality survives 1 year after termination.' },
        { id: 'perpetual-all', text: 'Keep all obligations perpetual.' },
      ],
      escalate: 'Escalate any request for perpetual protection of all information.',
    },
    {
      id: 'nda.residuals', title: 'NDA: residuals',
      standard: 'No residuals clause. Information remembered by people is still confidential information.',
      fallbacks: [
        { id: 'residuals-excl-ts', text: 'Keep residuals, but exclude trade secrets and personal data.' },
      ],
      escalate: 'Escalate if the other side insists on any residuals right.',
    },
    {
      id: 'nda.covenants', title: 'NDA: non-solicitation and exclusivity',
      standard: 'An NDA carries no non-solicitation, non-compete or exclusivity terms. Those belong in a commercial agreement approved by HR or the business head.',
      fallbacks: [
        { id: 'mutual-6m-direct', text: 'Mutual non-solicit for 6 months, only of people directly involved, allowing general job adverts.' },
      ],
      escalate: 'Escalate any restrictive covenant longer than 6 months or one-sided.',
    },
    {
      id: 'law', title: 'Governing law and disputes',
      standard: 'Indian law. Disputes go to arbitration seated in Mumbai under the Arbitration and Conciliation Act, 1996.',
      fallbacks: [
        { id: 'india-mumbai', text: 'Indian law, arbitration seated in Mumbai.' },
        { id: 'england-siac', text: 'English law with SIAC arbitration in Singapore, for foreign counterparties only.' },
        { id: 'their-courts', text: "The counterparty's home courts." },
      ],
      escalate: 'Escalate any other governing law or a court outside India.',
    },
    { id: 'boilerplate', title: 'General terms', standard: 'Standard boilerplate (notices, entire agreement, counterparts, assignment with consent) is accepted as drafted if it is mutual.', fallbacks: [{ id: 'mutualise', text: 'Make the clause apply to both parties equally.' }], escalate: 'Escalate if a general term hides a commercial obligation.' },
    { id: 'nda.obligations', title: 'NDA: use and protection', standard: 'Use only for the purpose, share on a need-to-know basis with people bound by similar duties, protect with reasonable care. Compelled disclosure allowed with prompt notice. Return or destroy on request; backups may be kept under policy.', fallbacks: [{ id: 'need-to-know', text: 'Limit sharing to employees and advisers who need to know.' }], escalate: 'Escalate if we are asked to give security warranties or audits under an NDA.' },
    { id: 'nda.remedies', title: 'NDA: remedies', standard: 'Both parties may seek an injunction. No liquidated damages and no indemnity in an NDA.', fallbacks: [{ id: 'mutual-injunction', text: 'Make the injunction right mutual.' }], escalate: 'Escalate any penalty or liquidated damages.' },

    { id: 'saas.service', title: 'SaaS: service levels', standard: 'At least 99.5% monthly uptime with service credits, support response within 4 business hours for severity 1.', fallbacks: [{ id: 'sla-995', text: 'Commit to 99.5% monthly uptime with credits.' }], escalate: 'Escalate if there is no uptime commitment for a business-critical system.' },
    {
      id: 'saas.payment', title: 'SaaS: fees and payment',
      standard: 'Annual fees invoiced in advance. Payment within 45 days of a valid invoice.',
      fallbacks: [
        { id: 'pay-45', text: 'Payment within 45 days of a valid invoice.' },
        { id: 'pay-30', text: 'Payment within 30 days of a valid invoice.' },
        { id: 'pay-monthly', text: 'Move to monthly billing in arrears.' },
      ],
      escalate: 'Escalate payment terms under 30 days or any late-payment interest above 12% a year.',
    },
    {
      id: 'saas.pricing', title: 'SaaS: price changes',
      standard: 'Fees are fixed for the initial term. Increases only at renewal, capped at 5% a year, with 90 days’ written notice.',
      fallbacks: [
        { id: 'cap-5-renewal', text: 'Increases only at renewal, capped at 5% a year, with 90 days’ notice.' },
        { id: 'cpi', text: 'Increases at any time, linked to inflation.' },
        { id: 'notice-60', text: 'Keep the vendor’s right but extend notice to 60 days.' },
      ],
      escalate: 'Escalate uncapped increases that the vendor will not cap.',
    },
    {
      id: 'saas.renewal', title: 'SaaS: term and renewal',
      standard: 'Initial term up to 3 years. Auto-renewal only for 1-year periods, and we can opt out with 60 days’ notice before renewal.',
      fallbacks: [
        { id: 'renew-1y-60', text: 'Auto-renew for 1-year periods unless either party gives 60 days’ notice.' },
        { id: 'renew-3y-120', text: 'Auto-renew for 3-year periods with 120 days’ notice.' },
        { id: 'no-renewal', text: 'No renewal at all; the contract simply ends.' },
      ],
      escalate: 'Escalate any renewal period longer than 1 year.',
    },
    {
      id: 'saas.data', title: 'SaaS: use of our data',
      standard: 'Our data is ours. The vendor may use it only to provide the service to us. No sale, no profiling and no training of AI models without our written consent. Aggregated, anonymised usage statistics are allowed.',
      fallbacks: [
        { id: 'service-only', text: 'Use only to provide the service; anonymised usage statistics allowed; no AI training without written consent.' },
        { id: 'opt-out', text: 'Allow AI training unless we opt out in writing.' },
        { id: 'anonymise', text: 'Allow any use once the data is pseudonymised.' },
      ],
      escalate: 'Escalate if the vendor insists on using our data or our customers’ personal data for its own purposes.',
    },
    { id: 'saas.security', title: 'SaaS: data protection and security', standard: 'A data processing agreement, ISO 27001 or SOC 2 certification, breach notice within 72 hours, and processing in line with the Digital Personal Data Protection Act, 2023.', fallbacks: [{ id: 'dpa', text: 'Attach the Larkspur data processing agreement.' }], escalate: 'Escalate if there is no breach-notice commitment.' },
    { id: 'saas.warranty', title: 'SaaS: warranties', standard: 'The service will perform materially as documented; the vendor will not knowingly introduce malicious code.', fallbacks: [{ id: 'conform-docs', text: 'Warrant that the service performs materially as documented.' }], escalate: 'Escalate if all warranties are excluded.' },
    {
      id: 'saas.indemnity', title: 'SaaS: indemnities',
      standard: 'The vendor indemnifies us against third-party claims that the service infringes IP. Our indemnity, if any, covers only claims caused by our data or our breach of the acceptable-use policy.',
      fallbacks: [
        { id: 'vendor-ip-ours-narrow', text: 'Vendor indemnifies for IP infringement; our indemnity covers only claims caused by our data or misuse.' },
        { id: 'mutual-uncapped', text: 'Make both indemnities mutual and uncapped.' },
        { id: 'delete-all', text: 'Delete all indemnities from both sides.' },
      ],
      escalate: 'Escalate if the vendor refuses an IP indemnity.',
    },
    {
      id: 'saas.liability', title: 'SaaS: limitation of liability',
      standard: 'Each side’s cap equals the fees paid or payable in the 12 months before the claim. Data breach and confidentiality claims sit under a higher cap of 3 times annual fees. Indemnities, fraud and wilful misconduct are uncapped.',
      fallbacks: [
        { id: 'cap-12m-supercap', text: '12 months’ fees, with a 3x super-cap for data breach and indemnities, fraud and wilful misconduct uncapped.' },
        { id: 'cap-6m', text: 'Six months’ fees for all claims.' },
        { id: 'cap-fixed', text: 'A fixed cap of ₹10 lakh.' },
      ],
      escalate: 'Escalate a cap below 12 months’ fees that the vendor will not raise.',
    },
    {
      id: 'saas.suspension', title: 'SaaS: suspension',
      standard: 'The vendor may suspend only for undisputed fees unpaid 30 days after written notice, or immediately for a genuine security threat, limited to what is needed.',
      fallbacks: [
        { id: 'suspend-narrow', text: 'Suspend only for undisputed fees unpaid 30 days after notice, or a genuine security threat.' },
        { id: 'suspend-7', text: 'Suspend for any reason with 7 days’ notice.' },
      ],
      escalate: 'Escalate a right to suspend without notice for reasons other than security.',
    },
    { id: 'saas.termination', title: 'SaaS: termination', standard: 'Either party may terminate for material breach not fixed within 30 days of notice. On exit, we get our data back in a standard format within 30 days.', fallbacks: [{ id: 'exit-data', text: 'Add a 30-day data export right on exit.' }], escalate: 'Escalate if only the vendor can terminate for convenience.' },
    {
      id: 'control.changes', title: 'Changes to the contract',
      standard: 'The contract changes only by a written amendment signed by both parties. Online terms and policies the vendor can change on its own do not apply.',
      fallbacks: [
        { id: 'signed-amendment', text: 'Changes only by a written amendment signed by both parties.' },
        { id: 'notice-30', text: 'Vendor may change terms with 30 days’ notice.' },
      ],
      escalate: 'Escalate if the vendor insists on changing terms by updating its website.',
    },
  ],
};

export const NDA_VENDOR: Mission = {
  id: 'redline-nda-vendor',
  kind: 'redline',
  worldId: 'larkspur',
  title: 'Redline desk: a vendor’s NDA',
  summary: 'A data analytics vendor sent its own NDA before a pilot. Review all 12 clauses against the Larkspur playbook.',
  level: 'Foundation',
  minutes: 20,
  documentTitle: 'Confidentiality Agreement between {{cp}} and Larkspur Retail Pvt Ltd',
  brief: 'Hi, Priya from Category Analytics here. {{cp}} wants to run a 6-week pilot on our store sales and loyalty data, and they sent their NDA. We will be sharing a lot of our own numbers, and they will show us their forecasting models. Can you review it today so we can sign? Thanks!',
  variants: {
    cp: ['Northgate Analytics Ltd', 'Quillon Data Labs Pvt Ltd', 'Brightseam Insights LLP'],
    law: ['the State of Delaware, United States', 'the State of New York, United States', 'Singapore, with exclusive jurisdiction of the courts of Singapore'],
    solicit: ['24', '18', '36'],
  },
  clauses: [
    {
      id: 'purpose', heading: 'Purpose', topicId: 'nda.obligations',
      text: 'The parties wish to evaluate a pilot of {{cp}}’s demand forecasting service for Larkspur Retail Pvt Ltd ("Larkspur") (the "Purpose"). In doing so, each party may disclose Confidential Information to the other.',
      truth: { kind: 'clean', skill: 'conf_scope', why: 'A clear, specific purpose. Nothing to change.' },
    },
    {
      id: 'definition', heading: 'Confidential Information', topicId: 'nda.definition',
      text: '"Confidential Information" means all information disclosed by {{cp}} to Larkspur, whether in writing, orally or by demonstration, including its software, models, pricing and methods.',
      truth: { kind: 'issue', skill: 'conf_scope', severity: 'critical', accepted: ['revise', 'escalate'], bestFallback: 'mutual', why: 'The definition only protects information disclosed by the vendor. Larkspur is sharing its sales and loyalty data, so as drafted none of it is protected. The opening says each party may disclose, which makes this easy to miss. Make it mutual.' },
    },
    {
      id: 'exclusions', heading: 'Exclusions', topicId: 'nda.exclusions',
      text: 'Confidential Information does not include information that (a) is or becomes public other than through a breach of this Agreement, (b) was lawfully known to the receiving party before disclosure, or (c) is lawfully received from a third party without a duty of confidence.',
      truth: { kind: 'issue', skill: 'ip', severity: 'major', accepted: ['revise'], bestFallback: 'four-carveouts', why: 'The independent-development carve-out is missing. Without it, Larkspur could be accused of using the vendor’s models whenever it builds its own forecasting. Add it so all four standard carve-outs apply.' },
    },
    {
      id: 'obligations', heading: 'Obligations', topicId: 'nda.obligations',
      text: 'The receiving party shall use Confidential Information only for the Purpose, disclose it only to its employees and professional advisers who need to know it and are bound by duties of confidence no less protective than this Agreement, and protect it with at least reasonable care.',
      truth: { kind: 'clean', skill: 'conf_scope', why: 'Standard use, need-to-know and reasonable-care duties, exactly as the playbook expects.' },
    },
    {
      id: 'compelled', heading: 'Compelled disclosure', topicId: 'nda.obligations',
      text: 'The receiving party may disclose Confidential Information where required by law, regulation or court order, provided it gives the disclosing party prompt written notice where lawful and discloses only what is required.',
      truth: { kind: 'clean', skill: 'conf_scope', why: 'A standard compelled-disclosure clause with notice. Fine as drafted.' },
    },
    {
      id: 'term', heading: 'Term', topicId: 'nda.term',
      text: 'This Agreement continues for two (2) years from the date of signature. The obligations in this Agreement shall survive termination and continue in perpetuity.',
      truth: { kind: 'issue', skill: 'term', severity: 'minor', accepted: ['revise', 'escalate'], bestFallback: 'five-years', why: 'Perpetual obligations for all information go beyond the playbook. The fallback is 5 years, with trade secrets protected for as long as they stay secret.' },
    },
    {
      id: 'residuals', heading: 'Residual knowledge', topicId: 'nda.residuals',
      text: 'Nothing in this Agreement restricts {{cp}} from using, for any purpose, ideas, concepts, know-how or techniques retained in the unaided memory of its personnel who had access to Confidential Information.',
      truth: { kind: 'issue', skill: 'ip', severity: 'critical', accepted: ['strike', 'escalate'], why: 'A one-sided residuals clause lets the vendor reuse whatever its analysts remember about Larkspur’s data and strategy, for any purpose. It undoes the NDA. The playbook has no residuals; strike it, or escalate if they insist.' },
    },
    {
      id: 'return', heading: 'Return of information', topicId: 'nda.obligations',
      text: 'On written request, the receiving party shall promptly return or destroy the disclosing party’s Confidential Information, except copies kept in automatic backups or as required by law, which remain subject to this Agreement.',
      truth: { kind: 'clean', skill: 'conf_scope', why: 'Return or destroy on request, with the usual backup exception. Fine.' },
    },
    {
      id: 'nonsolicit', heading: 'Non-solicitation', topicId: 'nda.covenants',
      text: 'For {{solicit}} months after the date of this Agreement, Larkspur shall not, directly or indirectly, solicit or hire any employee or contractor of {{cp}}.',
      truth: { kind: 'issue', skill: 'covenants', severity: 'major', accepted: ['strike', 'escalate'], why: 'A one-sided non-solicitation does not belong in an NDA, and it would bind every Larkspur team, including retail hiring. Strike it, or escalate if the vendor insists.' },
    },
    {
      id: 'remedies', heading: 'Remedies', topicId: 'nda.remedies',
      text: 'Each party acknowledges that a breach of this Agreement may cause irreparable harm, and that the other party may seek injunctive relief in addition to any other remedy.',
      truth: { kind: 'clean', skill: 'disputes', why: 'A mutual right to seek an injunction is standard and in the playbook.' },
    },
    {
      id: 'law', heading: 'Governing law', topicId: 'law',
      text: 'This Agreement is governed by the laws of {{law}}, and the parties submit to the exclusive jurisdiction of its courts.',
      truth: { kind: 'issue', skill: 'disputes', severity: 'minor', accepted: ['revise', 'escalate'], bestFallback: 'india-mumbai', why: 'Larkspur should not have to enforce an NDA in a foreign court, at foreign cost, against a vendor working in India. The playbook position is Indian law with arbitration in Mumbai.' },
    },
    {
      id: 'entire', heading: 'Entire agreement', topicId: 'boilerplate',
      text: 'This Agreement is the entire agreement between the parties about its subject matter and may be signed in counterparts.',
      truth: { kind: 'clean', skill: 'control', why: 'Standard boilerplate. Accept.' },
    },
  ],
};

export const SAAS_MSA: Mission = {
  id: 'redline-saas-msa',
  kind: 'redline',
  worldId: 'larkspur',
  title: 'Redline desk: a SaaS subscription agreement',
  summary: 'Larkspur is buying a customer engagement platform. Review the vendor’s 14-clause subscription agreement before the business signs.',
  level: 'Practitioner',
  minutes: 35,
  documentTitle: '{{cp}} Master Subscription Agreement',
  brief: 'Hi, Arjun from Marketing. We have chosen {{cp}} for loyalty emails and app notifications to our 4 million loyalty members, about ₹{{fee}} lakh a year on a 3-year deal. Procurement agreed the price. Their sales rep says this is their standard paper and nobody changes it. Can you review it this week? We want to launch before Diwali.',
  variants: {
    cp: ['Cloudquay Software Inc', 'Relaymint Technologies Pvt Ltd', 'Amberloop Systems Ltd'],
    fee: ['48', '62', '75'],
    capMonths: ['one (1) month', 'two (2) months', 'three (3) months'],
    payDays: ['fifteen (15)', 'seven (7)', 'ten (10)'],
  },
  clauses: [
    {
      id: 'service', heading: 'Services and service levels', topicId: 'saas.service',
      text: '{{cp}} shall make the Platform available to Customer with monthly uptime of at least 99.9%, excluding scheduled maintenance notified 48 hours in advance. If uptime falls below that level, Customer will receive the service credits set out in Schedule 2.',
      truth: { kind: 'clean', skill: 'control', why: '99.9% uptime with credits beats the 99.5% playbook minimum.' },
    },
    {
      id: 'payment', heading: 'Fees and payment', topicId: 'saas.payment',
      text: 'Fees are invoiced annually in advance and are payable within {{payDays}} days of the invoice date. Late amounts carry interest at 1.5% per month.',
      truth: { kind: 'issue', skill: 'term', severity: 'minor', accepted: ['revise'], bestFallback: 'pay-45', why: 'Payment terms are far shorter than the 45 days in the playbook, and 1.5% a month is 18% a year, above the 12% escalation line. Revise to 45 days.' },
    },
    {
      id: 'pricing', heading: 'Price changes', topicId: 'saas.pricing',
      text: '{{cp}} may increase the Fees at any time by giving Customer thirty (30) days’ notice by email.',
      truth: { kind: 'issue', skill: 'term', severity: 'major', accepted: ['revise', 'escalate'], bestFallback: 'cap-5-renewal', why: 'The vendor can raise prices mid-term, with no cap, which defeats the price Procurement negotiated. Increases should come only at renewal, capped at 5%, with 90 days’ notice.' },
    },
    {
      id: 'renewal', heading: 'Term and renewal', topicId: 'saas.renewal',
      text: 'The initial term is three (3) years. This Agreement then renews automatically for successive three (3) year terms unless Customer gives written notice of non-renewal at least one hundred and twenty (120) days before the end of the current term.',
      truth: { kind: 'issue', skill: 'term', severity: 'major', accepted: ['revise'], bestFallback: 'renew-1y-60', why: 'Three-year auto-renewals with a 120-day notice window are a classic value leak: miss one date and Larkspur is locked in for three more years. Renewals should be 1 year with 60 days’ notice.' },
    },
    {
      id: 'data', heading: 'Customer Data', topicId: 'saas.data',
      text: 'Customer grants {{cp}} a worldwide, perpetual, royalty-free licence to use, copy and analyse Customer Data, including to develop and train {{cp}}’s products and machine learning models and for benchmarking.',
      truth: { kind: 'issue', skill: 'data', severity: 'critical', accepted: ['revise', 'escalate'], bestFallback: 'service-only', why: 'This hands the vendor a perpetual right to use 4 million loyalty members’ personal data to train its own AI. It conflicts with the playbook and with the purpose limits in the DPDP Act, 2023. Limit use to providing the service, or escalate.' },
    },
    {
      id: 'security', heading: 'Data protection and security', topicId: 'saas.security',
      text: '{{cp}} shall process personal data only on Customer’s documented instructions under the Data Processing Addendum, maintain ISO/IEC 27001 certification, and notify Customer of any personal data breach without undue delay and in any event within 48 hours.',
      truth: { kind: 'clean', skill: 'data', why: 'DPA, ISO 27001 and a 48-hour breach notice are all at or better than the playbook.' },
    },
    {
      id: 'warranty', heading: 'Warranties', topicId: 'saas.warranty',
      text: '{{cp}} warrants that the Platform will perform materially in accordance with its Documentation and that it will not knowingly introduce malicious code. Customer’s remedy for breach of this warranty is re-performance or, failing that, a refund of prepaid fees for the affected period.',
      truth: { kind: 'clean', skill: 'liability', why: 'The two warranties the playbook asks for, with a sensible remedy.' },
    },
    {
      id: 'indemnity', heading: 'Indemnities', topicId: 'saas.indemnity',
      text: 'Customer shall defend, indemnify and hold harmless {{cp}} from all claims, losses and costs arising out of or in connection with Customer’s use of the Platform.',
      truth: { kind: 'issue', skill: 'liability', severity: 'critical', accepted: ['revise', 'escalate'], bestFallback: 'vendor-ip-ours-narrow', why: 'Two problems. Larkspur indemnifies the vendor for anything connected with using the platform, which would include the vendor’s own failures. And there is no vendor IP indemnity at all. Flip it: vendor IP indemnity, and our indemnity limited to our data and misuse.' },
    },
    {
      id: 'liability', heading: 'Limitation of liability', topicId: 'saas.liability',
      text: 'Except for Customer’s payment and indemnity obligations, each party’s total liability under this Agreement is limited to the Fees paid by Customer in the {{capMonths}} before the event giving rise to the claim.',
      truth: { kind: 'issue', skill: 'liability', severity: 'critical', accepted: ['revise', 'escalate'], bestFallback: 'cap-12m-supercap', why: 'The cap is a fraction of a year’s fees, with no higher cap for a data breach, while Larkspur’s own indemnity stays uncapped. A breach of loyalty data would leave Larkspur almost unprotected. The playbook: 12 months’ fees and a 3x super-cap for data breach.' },
    },
    {
      id: 'suspension', heading: 'Suspension', topicId: 'saas.suspension',
      text: '{{cp}} may suspend Customer’s access to the Platform immediately and without notice if it reasonably believes Customer is in breach of this Agreement.',
      truth: { kind: 'issue', skill: 'control', severity: 'major', accepted: ['revise'], bestFallback: 'suspend-narrow', why: 'The vendor could switch off loyalty messaging in the middle of Diwali over any alleged breach. Suspension should be limited to unpaid undisputed fees after notice, or a real security threat.' },
    },
    {
      id: 'termination', heading: 'Termination', topicId: 'saas.termination',
      text: 'Either party may terminate this Agreement if the other commits a material breach that is not remedied within thirty (30) days of written notice. On termination, {{cp}} shall make Customer Data available for export in CSV format for thirty (30) days.',
      truth: { kind: 'clean', skill: 'control', why: 'Mutual termination for breach with a cure period and a 30-day data export. Matches the playbook.' },
    },
    {
      id: 'changes', heading: 'Changes to terms', topicId: 'control.changes',
      text: '{{cp}} may update these terms from time to time by posting a revised version on its website. Customer’s continued use of the Platform after posting constitutes acceptance.',
      truth: { kind: 'issue', skill: 'control', severity: 'major', accepted: ['revise', 'strike', 'escalate'], bestFallback: 'signed-amendment', why: 'Every protection negotiated above could be undone by a website update. Changes must be by signed amendment only.' },
    },
    {
      id: 'law', heading: 'Governing law and disputes', topicId: 'law',
      text: 'This Agreement is governed by the laws of India. Any dispute shall be finally resolved by arbitration seated in Mumbai under the Arbitration and Conciliation Act, 1996, before a sole arbitrator.',
      truth: { kind: 'clean', skill: 'disputes', why: 'Exactly the playbook position.' },
    },
    {
      id: 'confidentiality', heading: 'Confidentiality', topicId: 'boilerplate',
      text: 'Each party shall keep the other’s confidential information confidential, use it only to perform this Agreement, and protect it with at least reasonable care, during the term and for five (5) years after.',
      truth: { kind: 'clean', skill: 'conf_scope', why: 'Mutual and in line with the playbook.' },
    },
  ],
};

export const WORLDS: World[] = [LARKSPUR];
export const MISSIONS: Mission[] = [NDA_VENDOR, SAAS_MSA];

export function findMission(id: string): { mission: Mission; world: World } | null {
  const mission = MISSIONS.find(m => m.id === id);
  if (!mission) return null;
  const world = WORLDS.find(w => w.id === mission.worldId);
  return world ? { mission, world } : null;
}
