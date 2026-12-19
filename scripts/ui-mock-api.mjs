// A tiny fake API for looking at the student pages locally, with made-up data only. No database, no login, nothing leaves the machine.
//   npx tsx scripts/ui-mock-api.mjs      (listens on :8788, which is where vite.config.ts proxies /api)
//   npx vite --port 3000                (open http://localhost:3000, signed in as "Priya Nair")
// Add the cookie mock_out=1 to see the signed-out site, mock_empty=1 for a learner with no courses yet.
import http from 'node:http';
import { MISSIONS, findMission } from '../functions/api/academy/_simPacks.ts';
import { missionCard, renderMission, reduceEvents, gradeRedline } from '../functions/api/academy/_simEngine.ts';

const PORT = Number(process.env.MOCK_PORT || 8788);
const levels = ['Beginner', 'Intermediate', 'Advanced'];
const names = [
  ['Contract Lifecycle Management Foundations', 'Foundations'], ['Drafting Clauses That Hold Up', 'Drafting'], ['Redlining and Negotiation Playbooks', 'Negotiation'],
  ['Obligations, Renewals and Notice Dates', 'Obligations'], ['Running an Intake Desk', 'Operations'], ['Contract Data and Reporting', 'Analytics'],
  ['Approvals and Signature Workflow', 'Workflow'], ['Vendor Contracts in Practice', 'Procurement'], ['Sales Contracts for Deal Desks', 'Sales'],
  ['Privacy Addenda and Data Terms', 'Compliance'], ['Migrating a Contract Repository', 'Operations'], ['Choosing a CLM Platform', 'Foundations'],
];
const courses = names.map(([title, category], i) => ({
  id: `c${i + 1}`, title, category, level: levels[i % 3], duration: `${3 + (i % 5)}h ${10 * (i % 4)}m`, price_usd: i % 4 === 0 ? 0 : 49 + 10 * i,
  image_url: null, instructor_name: ['Meera Rao', 'Daniel Okoye', 'Sana Iqbal'][i % 3], avg_rating: 4.2 + (i % 8) / 10, review_count: 12 + i * 7, enrollment_count: 80 + i * 41,
  description: 'A practical course on running contracts from request to renewal, with short lessons, worked examples and a quiz at the end of each module.',
  long_description: 'You will work through real clauses, redline a draft, set up notice dates and finish with a short assessment.',
  platforms: ['Ironclad', 'Icertis'].slice(0, 1 + (i % 2)), prerequisites: null, has_certification: i % 2 === 0, certification_name: `${title} Certificate`, quiz_count: 3, lesson_count: 12 + i, updated_at: '2026-11-20T10:00:00Z',
  is_published: 1, status: 'published',
}));
const mk = (id, done, total, extra = {}) => {
  const c = courses.find(x => x.id === id);
  return { enrollment_id: `e-${id}`, course_id: id, title: c.title, image_url: null, level: c.level, duration: c.duration, lessons_done: done, lessons_total: total, progress_percent: Math.round((done / total) * 100), progress_label: `${done} of ${total} lessons`, ...extra };
};
const enrollments = [mk('c1', 7, 14), mk('c3', 2, 16), mk('c2', 0, 13), mk('c5', 0, 16), mk('c4', 15, 15)];
const certificates = [{ credential_id: 'SPOT-2026-0001', course_title: courses[3].title, issued_at: '2026-11-02T09:00:00Z' }];
const people = ['Aarav K.', 'Priya N.', 'Marcus L.', 'Sofia R.', 'Imran H.', 'Chen W.', 'Lena V.', 'Tomás G.', 'Nia B.', 'Owen P.'];
const missions = MISSIONS.map(m => missionCard(m, findMission(m.id).world));
const attempts = new Map();
const attemptView = (a, submitted) => {
  const { mission, world } = findMission(a.missionId);
  const state = reduceEvents(a.events);
  const report = submitted ? gradeRedline(mission, world, state) : null;
  return { attempt: { id: a.id, missionId: a.missionId, mode: a.mode, status: submitted ? 'submitted' : 'in_progress', startedAt: '2026-12-19T09:00:00Z', secondsTaken: submitted ? 840 : null, score: report?.score ?? null, level: report?.level ?? null }, mission: renderMission(mission, world, a.id), decisions: state.decisions, hints: {}, report };
};
const lessonBody = '<p>A contract is a promise you can enforce. Everything a contract team does is there to make that promise clear, signed and remembered.</p><h4>Why dates matter</h4><p>Most losses come from a notice date nobody saw. Put every date in one calendar.</p>';

const routes = {
  'GET /auth/config': () => ({ provider: 'password' }),
  'GET /auth/me': (_q, c) => c.out ? [401, { success: false }] : { success: true, user: { id: 'u1', email: 'priya.nair@example.test', fullName: 'Priya Nair', role: 'student', partnerStatus: 'none', creditBalance: 0, referralCode: 'PRIYA24' } },
  'GET /auth/preferences': () => ({ success: true, preferences: { emailDigest: true, language: 'en' } }),
  'GET /courses': () => ({ success: true, courses }),
  'GET /enrollments': (_q, c) => ({ success: true, enrollments: c.empty ? [] : enrollments }),
  'GET /certificates': (_q, c) => ({ success: true, certificates: c.empty ? [] : certificates }),
  'GET /certificates/name': () => ({ name: 'Priya Nair', confirmed: true }),
  'GET /gamification/me': (_q, c) => c.empty ? { points: 0, currentStreak: 0, longestStreak: 0, badges: [] } : ({ points: 840, currentStreak: 5, longestStreak: 12, badges: [{ slug: 'first_lesson_complete', title: 'First lesson', description: 'Finish a lesson' }, { slug: 'first_certificate', title: 'First certificate', description: 'Earn a certificate' }] }),
  'GET /gamification/leaderboard': (q) => ({ period: q.get('period') || 'all', leaderboard: people.map((name, i) => ({ rank: i + 1, name, points: 1240 - i * 97, isMe: i === 1 })), myPoints: 1143, myRank: 2, pointRules: [{ label: 'Finish a lesson', points: 10 }, { label: 'Pass a quiz (first pass)', points: 25 }, { label: 'Finish a whole course', points: 50 }] }),
  'GET /referrals/tree': () => ({ data: { l1: [{ id: 'r1', joined_at: '2026-10-04T00:00:00Z' }, { id: 'r2', joined_at: '2026-11-12T00:00:00Z' }], l2: [], totalCreditsEarned: 60000, creditBalance: 45000, partnerStatus: 'none' } }),
  'GET /referrals/redeem': () => ({ redemptions: [] }),
  'GET /referrals/credits': () => ({ balance: 45000, history: [] }),
  'GET /peer-reviews': () => ({ reviews: [
    { id: 'p1', status: 'pending', feedback_text: null, score: null, prompt_text: 'Rewrite the limitation of liability clause so it is mutual.', submission_text: 'Neither party shall be liable for indirect loss, except where caused by gross negligence.', submission_file_url: null, max_score: 10, author_name: 'Marcus L.' },
    { id: 'p2', status: 'submitted', feedback_text: 'Clear and short. Add a cap.', score: 8, prompt_text: 'Draft a notice-period clause.', submission_text: 'Either party may end this agreement with 30 days written notice.', submission_file_url: null, max_score: 10, author_name: 'Sofia R.' },
  ] }),
  'GET /notifications': () => ({ notifications: [], unread: 0 }),
  'GET /sims': () => ({ missions }),
  'POST /sims/attempts': (_q, c, body) => { const id = 'att' + attempts.size; const a = { id, missionId: body.missionId, mode: body.mode || 'practice', events: [] }; attempts.set(id, a); if (c.submitted) { const { mission } = findMission(a.missionId); a.events = mission.clauses.slice(0, 5).map(cl => ({ type: 'decide', clauseId: cl.id, decision: { action: 'accept' } })); return attemptView(a, true); } return attemptView(a, false); },
  'GET /preview/lessons/l1': () => ({ lesson: { id: 'l1', title: 'What a contract does', video_url: null, sections: [{ id: 's1', section_type: 'markdown', content: lessonBody }] }, course: { id: 'c1', title: courses[0].title, price_usd: 59, price_inr: 4999, enroll_url: '/checkout/c1' } }),
  'GET /lessons/l1': () => ({ success: true, lesson: { id: 'l1', course_id: 'c1', title: 'What a contract does', content_type: 'text', content_body: lessonBody, sections: [{ id: 's1', section_type: 'markdown', content: lessonBody }], video_url: null, video_duration_minutes: 6, completed: false } }),
  'GET /courses/c1/progress': () => ({ tracking: true, lessons: { l1: { percent: 0, completed: false }, l2: { percent: 0, completed: false } } }),
  'GET /quizzes/q1': () => ({ quiz: { id: 'q1', course_id: 'c1', title: 'Module 1 check', description: 'Three questions on the contract lifecycle.', passing_score: 70, time_limit_minutes: null }, attempts: [], instantFeedback: false, questions: [{ id: 'qq1', question_type: 'single', question_text: 'Which date is most often missed?', options: ['Signature date', 'Notice date', 'Draft date'] }, { id: 'qq2', question_type: 'single', question_text: 'What starts a contract?', options: ['A request', 'A renewal', 'An audit'] }] }),
  'GET /sims/attempts': () => ({ attempts: [{ id: 'a1', missionId: 'redline-nda', mode: 'practice', status: 'submitted', score: 72, level: 'practitioner', submittedAt: '2026-12-01T10:00:00Z' }] }),
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const path = url.pathname.replace(/^\/api\/academy/, '').replace(/^\/api/, '');
  const cookie = req.headers.cookie || '';
  const ctx = { out: /mock_out=1/.test(cookie), empty: /mock_empty=1/.test(cookie), submitted: /mock_submitted=1/.test(cookie) };
  const send = (code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
  let handler = routes[`${req.method} ${path}`];
  const one = path.match(/^\/courses\/([^/]+)$/);
  if (!handler && one && req.method === 'GET') {
    const c = courses.find(x => x.id === one[1]);
    handler = () => c ? ({ success: true, course: c, modules: [{ id: 'm1', title: 'Getting oriented', lessons: [{ id: 'l1', title: 'What a contract does', type: 'video', duration: '6 min' }, { id: 'l2', title: 'The contract lifecycle', type: 'video', duration: '8 min' }] }], isEnrolled: false }) : [404, { error: 'Not found' }];
  }
  if (!handler && /^\/courses\/[^/]+\/reviews$/.test(path)) handler = () => ({ reviews: [], myReview: null, stats: { avg: 4.6, count: 0 } });
  if (!handler) handler = () => ({ success: true });
  let raw = ''; req.on('data', d => raw += d); req.on('end', () => {
  let body = {}; try { body = raw ? JSON.parse(raw) : {}; } catch {}
  const att = path.match(/^\/sims\/attempts\/([^/]+)(\/submit)?$/);
  if (att && req.method === 'POST' && attempts.has(att[1])) { const a = attempts.get(att[1]); if (!att[2]) a.events.push(...(body.events || [])); const v = attemptView(a, !!att[2]); return send(200, att[2] ? v : { decisions: v.decisions, hints: {} }); }
  const out = handler(url.searchParams, ctx, body);
  if (Array.isArray(out)) send(out[0], out[1]); else send(200, out);
  });
});
server.listen(PORT, '127.0.0.1', () => console.log(`mock academy API on http://127.0.0.1:${PORT}`));
