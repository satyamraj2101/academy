// Words shown by Ask Soomy that carry a promise, kept in one place so they can be reviewed and changed together.
export const SOOMY_NAME = 'Ask Soomy';
export const STARTER_QUESTIONS = ['Explain this lesson in simple words', 'Give me a real example from a contract', 'What are the most important points to remember?'];
export const AI_LABEL = 'AI answer: check it against the lesson';
// The free Gemini tier's terms (Gemini API Additional Terms, "unpaid services") say Google may use what is sent to improve its products,
// that human reviewers may read it, and that sensitive or personal information should not be submitted. This note must stay true to that.
export const PRIVACY_NOTE = "Soomy is an AI. Your questions and the lesson passages they match are sent to an AI service. On the free tier Google's terms let it use that text to improve its products and let people review it, so please don't type personal or confidential details. Only you can see your chat here, and it is deleted after 30 days. Your thumbs up or down is private.";
export const CAP_NOTE = (remaining: number, cap: number) => `${remaining} of ${cap} questions left today`;
