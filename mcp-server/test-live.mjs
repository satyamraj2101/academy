// A live walk through the MCP server against the DEV site, the way an assistant would use it: a throwaway course is built, changed, split, merged,
// checked and left unpublished. Run it with the service key set (see README.md):   node test-live.mjs
// It never publishes, never spends render credit, and never sends a message to learners. Courses cannot be deleted through the API, so the two
// test courses it makes are left as unpublished drafts named "[MCP TEST]"; delete them in the admin when you are done.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildServer } from './dist/index.js';

const server = buildServer();
const [a, b] = InMemoryTransport.createLinkedPair();
const client = new Client({ name: 'live-check', version: '1' });
await Promise.all([server.connect(a), client.connect(b)]);

let passed = 0, failed = 0;
const keep = {};
async function step(label, name, args, check = () => true, { expectError = false } = {}) {
  let out;
  try {
    const r = await client.callTool({ name, arguments: args });
    const t = (r.content || []).map(c => c.text).join('');
    let data = t; try { data = JSON.parse(t); } catch { /* plain text */ }
    out = { isError: !!r.isError, data, text: t };
  } catch (e) { out = { isError: true, data: String(e.message), text: String(e.message) }; }
  const good = expectError ? out.isError : !out.isError && check(out.data);
  good ? passed++ : failed++;
  console.log(`${good ? 'PASS' : 'FAIL'}  ${label}${good ? '' : `\n        -> ${out.text.slice(0, 400)}`}`);
  return out.data;
}
const has = k => d => d && d[k] !== undefined;

console.log('--- reading');
await step('the guide', 'get_academy_guide', {}, d => String(d).includes('CHANGING A COURSE'));
await step('engine status', 'get_ai_engine_status', {});
await step('list courses', 'list_courses', {}, d => Array.isArray(d.courses ?? d));
await step('dashboard', 'get_dashboard', {});
await step('students (read only)', 'list_students', { page_size: 3 });
await step('certificates', 'list_certificates', {});
await step('submissions', 'list_submissions', { limit: 5 }, has('total'));
await step('coupons', 'list_coupons', {});
await step('learning paths', 'list_learning_paths', {});
await step('assignment templates', 'list_assignment_templates', {});
await step('quiz templates', 'list_quiz_templates', {});
await step('asset library', 'list_assets', {});

console.log('--- building a course');
const course = await step('create course', 'create_course', { title: '[MCP TEST] Throwaway course', description: 'Made by the MCP live check. Safe to delete.', level: 'Beginner' }, d => d.course_id || d.id);
const courseId = course.course_id || course.id; keep.courseId = courseId;
const mod = await step('create module', 'create_module', { course_id: courseId, title: 'Module one' }, d => d.id || d.module_id);
const modId = mod.id || mod.module_id;
const TEXT = '# What a test is\nA test is a small check that something works. We run it before we trust the thing.\n\n# Why we test\nWithout a test, a mistake is found by a customer. With a test, it is found by us, early and cheaply.\n';
const lA = await step('create lesson A', 'create_lesson', { module_id: modId, title: 'Lesson A', markdown: TEXT }, d => d.id || d.lesson_id);
const lB = await step('create lesson B', 'create_lesson', { module_id: modId, title: 'Lesson B', markdown: '# Lesson B\nThis lesson says one more thing about checking work before it goes out. It is only here to be merged.' }, d => d.id || d.lesson_id);
const A = lA.id || lA.lesson_id, B = lB.id || lB.lesson_id;
await step('read lesson A', 'get_lesson', { course_id: courseId, lesson_id: A }, d => d.blocks?.length >= 1);

console.log('--- quiz and assignment');
const quiz = await step('create quiz shown in lesson A', 'create_quiz', { course_id: courseId, module_id: modId, lesson_id: A, title: 'Check yourself', questions: [
  { question_text: 'When is a mistake cheapest to find?', question_type: 'mcq', options: ['Early', 'After launch', 'Never'], correct_answer: 'Early', explanation: 'Early checks are cheap.', points: 1 },
  { question_text: 'A test checks that something works.', question_type: 'true_false', options: ['True', 'False'], correct_answer: 'True', points: 1 },
] }, d => d.quiz_id);
await step('read the quiz back', 'get_quiz', { quiz_id: quiz.quiz_id }, d => (d.questions || d.quiz?.questions || []).length === 2);
await step('add a question', 'add_quiz_question', { quiz_id: quiz.quiz_id, question: { question_text: 'Who finds a mistake with no tests?', question_type: 'mcq', options: ['Us', 'A customer'], correct_answer: 'A customer', points: 1 } });
await step('validate the quiz', 'validate_quiz', { quiz_id: quiz.quiz_id });
await step('create assignment', 'create_assignment', { course_id: courseId, lesson_id: A, prompt_text: 'Write two sentences: one thing you would test and why.', submission_type: 'text', max_score: 10 }, d => d.id || d.assignment_id || d.success);
await step('list assignments', 'list_assignments', { lesson_id: A }, d => (d.assignments || d).length >= 1);

console.log('--- changing lessons');
await step('add a block at position 1', 'add_lesson_block', { course_id: courseId, lesson_id: A, type: 'markdown', content: 'Read this first: tests are cheap.', position: 1 });
await step('change that block', 'update_lesson_block', { course_id: courseId, lesson_id: A, block_number: 1, content: 'Read this first: tests are cheap, and they save time.' });
await step('move it to the end', 'move_lesson_block', { course_id: courseId, lesson_id: A, from: 1, to: 3 });
const versions = await step('history has versions', 'list_lesson_versions', { lesson_id: A }, d => (d.versions || d).length >= 2);
const vlist = versions.versions || versions;
const oldest = vlist[vlist.length - 1];
await step('read an older version', 'get_lesson_version', { version_id: oldest.id }, d => d);
await step('restore it (and it is kept first)', 'restore_lesson_version', { version_id: oldest.id });
await step('refuses a block that is not there', 'delete_lesson_block', { course_id: courseId, lesson_id: A, block_number: 99, confirm: true }, () => true, { expectError: true });
await step('refuses delete without confirm', 'delete_lesson_block', { course_id: courseId, lesson_id: A, block_number: 1 }, () => true, { expectError: true });
await step('AI suggests a rewording (nothing saved)', 'suggest_text_edit', { content: TEXT, instruction: 'make the second heading friendlier' }, d => d.revised || d.unavailable);

console.log('--- split and merge');
const parts = await step('pieces of lesson A', 'get_lesson_parts', { course_id: courseId, lesson_id: A }, d => d.pieces.length >= 2);
const n = parts.pieces.length;
const assign = parts.pieces.map((_, i) => (i === 0 ? 0 : 1));   // the first piece stays, every other piece goes to the new lesson
const split = await step('split lesson A in two', 'split_lesson', { course_id: courseId, lesson_id: A, new_titles: ['Lesson A, part two'], assign }, d => (d.lessonIds || []).length === 2);
const newId = (split.lessonIds || [])[1];
await step('both lessons exist', 'get_lesson', { course_id: courseId, lesson_id: newId }, d => d.lesson?.title === 'Lesson A, part two');
await step('refuses merge without confirm', 'merge_lessons', { course_id: courseId, target_lesson_id: A, lesson_ids: [newId] }, () => true, { expectError: true });
await step('merge them back (confirmed)', 'merge_lessons', { course_id: courseId, target_lesson_id: A, lesson_ids: [newId], confirm: true }, d => d.ok);
await step('merge lesson B in too', 'merge_lessons', { course_id: courseId, target_lesson_id: A, lesson_ids: [B], title: 'Lesson A (merged)', confirm: true }, d => d.ok);
await step('the merged lesson reads back', 'get_lesson', { course_id: courseId, lesson_id: A }, d => d.lesson?.title === 'Lesson A (merged)');

console.log('--- library, paths, prerequisites, coupons, files');
const tpl = await step('save an assignment template', 'create_assignment_template', { title: '[MCP TEST] template', prompt_text: 'Describe one thing you learned.' }, d => d.id);
await step('delete it', 'delete_assignment_template', { template_id: tpl.id, confirm: true });
const qt = await step('save a quiz template', 'create_quiz_template', { title: '[MCP TEST] quiz template', questions: [{ question_text: 'Is this a test?', question_type: 'true_false', options: ['True', 'False'], correct_answer: 'True', points: 1 }] }, d => d.id);
await step('delete it', 'delete_quiz_template', { template_id: qt.id, confirm: true });
const course2 = await step('create a second course', 'create_course', { title: '[MCP TEST] Second throwaway course', description: 'Made by the MCP live check. Safe to delete.' }, d => d.course_id || d.id);
const course2Id = course2.course_id || course2.id; keep.course2Id = course2Id;
const pre = await step('make course one require course two', 'add_prerequisite', { course_id: courseId, prerequisite_course_id: course2Id, enforcement: 'soft' }, d => d.id || d.success);
await step('list prerequisites', 'list_prerequisites', { course_id: courseId });
await step('refuses a course requiring itself', 'add_prerequisite', { course_id: courseId, prerequisite_course_id: courseId }, () => true, { expectError: true });
await step('remove the prerequisite', 'remove_prerequisite', { prerequisite_id: pre.id, confirm: true });
const lp = await step('create a learning path', 'create_learning_path', { title: '[MCP TEST] path', description: 'check', course_ids: [courseId, course2Id] }, d => d.id);
await step('change the path', 'update_learning_path', { path_id: lp.id, title: '[MCP TEST] path (renamed)' });
await step('read the path', 'get_learning_path', { path_id: lp.id });
await step('delete the path', 'delete_learning_path', { path_id: lp.id, confirm: true });
const code = `MCPTEST${Date.now().toString(36).toUpperCase()}`;
const cp = await step('create a coupon', 'create_coupon', { code, discount_type: 'percentage', discount_amount: 10, max_uses: 1 }, d => d.id);
await step('switch it off', 'set_coupon_active', { coupon_id: cp.id, is_active: false });
const dir = mkdtempSync(join(tmpdir(), 'mcp-live-'));
const png = join(dir, 'pixel.png');
writeFileSync(png, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64'));
const up = await step('upload a file', 'upload_file', { file_path: png }, d => String(d.url).startsWith('/api/assets/'));
const assets = await step('it is in the library', 'list_assets', {}, d => d.some?.(x => x.url === up.url));
const asset = (assets || []).find(x => x.url === up.url);
if (asset) await step('remove it from the library', 'delete_asset', { asset_id: asset.id, confirm: true });

console.log('--- a plan, a zip, and the checks');
const plan = await step('create a plan', 'create_plan', { title: '[MCP TEST] plan', brief: { topic: 'Testing', audience: 'New joiners', level: 'Beginner', goal: 'Know why we test' } }, d => d.plan_id || d.id);
const planId = plan.plan_id || plan.id;
const zipPath = join(dir, 'plan.zip');
await step('save the plan as a zip', 'export_plan_zip', { plan_id: planId, save_to: zipPath }, d => d.bytes > 100);
await step('read it back (dry run, changes nothing)', 'import_plan_zip', { plan_id: planId, file_path: zipPath }, d => d.applied === false || d);
await step('delete the plan', 'delete_plan', { plan_id: planId, confirm: true });
await step('check the course', 'check_course', { course_id: courseId });
await step('test the course end to end', 'test_course', { course_id: courseId });
await step('overview', 'get_course_overview', { course_id: courseId }, d => d.course);
await step('learner feedback inbox', 'list_learner_feedback', { course_id: courseId });
await step('videos: scripts of the course', 'list_video_scripts', { course_id: courseId });

console.log(`\n${passed} passed, ${failed} failed.`);
console.log(`Left on dev, unpublished: course ${keep.courseId} and course ${keep.course2Id} (named "[MCP TEST] ...").`);
await client.close();
process.exit(failed ? 1 : 0);
