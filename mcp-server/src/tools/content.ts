// Changing what is inside lessons: the blocks, their history, merging and splitting lessons, and asking the AI for a better wording.
import { z } from 'zod';
import { q } from '../client.js';
import { tool, type ToolDef } from '../tool.js';
import { lessonWithSections, piecesOf, saveBlocks, toBlock, type BlockIn } from '../helpers.js';

const blockType = z.enum(['markdown', 'image', 'video', 'ppt', 'quiz', 'assignment', 'exercise', 'interactive_video']);
const asString = (c: string | Record<string, unknown>) => (typeof c === 'string' ? c : JSON.stringify(c));
const VIDEO_WARNING = 'A video block carries the video, its script and the learners\' watch history. Changing or removing it by hand can orphan them; use the video tools (write_video_script, approve_video_script) instead. Pass allow_video_block: true only if you mean it.';

export const contentTools: ToolDef<any>[] = [
  // ------------------------------------------------------------ blocks, one at a time
  tool({
    name: 'add_lesson_block', title: 'Add one block to a lesson',
    description: 'Adds one content block (text, image, quiz, assignment, exercise...) to a lesson at a position, keeping every other block. The lesson\'s earlier content is kept as a version, so it can be put back with restore_lesson_version. Block numbers start at 1; leave position out to add at the end.',
    input: { course_id: z.string(), lesson_id: z.string(), type: blockType, content: z.union([z.string(), z.record(z.any())]).describe('markdown: the text. quiz: {"quizId": "..."}. assignment: {"assignmentId": "..."}. image/video/ppt: the file address (from upload_file). Other blocks: their JSON.'), mandatory: z.boolean().optional(), position: z.number().int().min(1).optional(), allow_video_block: z.boolean().optional() },
    run: async ({ course_id, lesson_id, type, content, mandatory, position, allow_video_block }, { api }) => {
      if (type === 'interactive_video' && !allow_video_block) throw new Error(VIDEO_WARNING);
      const { sections } = await lessonWithSections(api, course_id, lesson_id);
      const blocks = sections.map(toBlock);
      const at = position === undefined ? blocks.length : Math.min(blocks.length, position - 1);
      blocks.splice(at, 0, { section_type: type, content: asString(content), is_mandatory: mandatory !== false });
      await saveBlocks(api, lesson_id, blocks);
      return { ok: true, position: at + 1, blocks_now: blocks.length };
    },
  }),
  tool({
    name: 'update_lesson_block', title: 'Change one block of a lesson',
    description: 'Replaces the content of one block (find its number with get_lesson: blocks are numbered from 1 in order). Every other block stays. The earlier content is kept as a version.',
    input: { course_id: z.string(), lesson_id: z.string(), block_number: z.number().int().min(1), content: z.union([z.string(), z.record(z.any())]).optional(), mandatory: z.boolean().optional(), allow_video_block: z.boolean().optional() },
    run: async ({ course_id, lesson_id, block_number, content, mandatory, allow_video_block }, { api }) => {
      const { sections } = await lessonWithSections(api, course_id, lesson_id);
      const blocks = sections.map(toBlock);
      const b = blocks[block_number - 1];
      if (!b) throw new Error(`The lesson has ${blocks.length} block${blocks.length === 1 ? '' : 's'}; there is no block ${block_number}.`);
      if (b.section_type === 'interactive_video' && !allow_video_block) throw new Error(VIDEO_WARNING);
      if (content === undefined && mandatory === undefined) throw new Error('Say what to change: content, mandatory, or both.');
      blocks[block_number - 1] = { ...b, ...(content !== undefined ? { content: asString(content) } : {}), ...(mandatory !== undefined ? { is_mandatory: mandatory } : {}) };
      await saveBlocks(api, lesson_id, blocks);
      return { ok: true, block: block_number };
    },
  }),
  tool({
    name: 'delete_lesson_block', title: 'Remove one block from a lesson', destructive: true,
    description: 'Removes one block. The lesson\'s content before the change is kept as a version, so restore_lesson_version can bring it back; a removed quiz or assignment itself is not deleted, only no longer shown.',
    input: { course_id: z.string(), lesson_id: z.string(), block_number: z.number().int().min(1), allow_video_block: z.boolean().optional() },
    run: async ({ course_id, lesson_id, block_number, allow_video_block }, { api }) => {
      const { sections } = await lessonWithSections(api, course_id, lesson_id);
      const blocks = sections.map(toBlock);
      const b = blocks[block_number - 1];
      if (!b) throw new Error(`The lesson has ${blocks.length} block${blocks.length === 1 ? '' : 's'}; there is no block ${block_number}.`);
      if (b.section_type === 'interactive_video' && !allow_video_block) throw new Error(VIDEO_WARNING);
      blocks.splice(block_number - 1, 1);
      await saveBlocks(api, lesson_id, blocks as BlockIn[]);
      return { ok: true, removed: block_number, blocks_now: blocks.length };
    },
  }),
  tool({
    name: 'move_lesson_block', title: 'Move a block inside a lesson',
    description: 'Moves one block to another position in the same lesson. Block numbers start at 1.',
    input: { course_id: z.string(), lesson_id: z.string(), from: z.number().int().min(1), to: z.number().int().min(1) },
    run: async ({ course_id, lesson_id, from, to }, { api }) => {
      const { sections } = await lessonWithSections(api, course_id, lesson_id);
      const blocks = sections.map(toBlock);
      if (from > blocks.length || to > blocks.length) throw new Error(`The lesson has ${blocks.length} block${blocks.length === 1 ? '' : 's'}.`);
      const [b] = blocks.splice(from - 1, 1);
      blocks.splice(to - 1, 0, b);
      await saveBlocks(api, lesson_id, blocks);
      return { ok: true, from, to };
    },
  }),

  // ------------------------------------------------------------ history
  tool({
    name: 'list_lesson_versions', title: 'See the history of a lesson', readOnly: true,
    description: 'The kept versions of a lesson\'s content, newest first (without their blocks). Every save keeps the one before it.',
    input: { lesson_id: z.string() },
    run: ({ lesson_id }, { api }) => api.get(`/academy/lesson-versions${q({ lessonId: lesson_id })}`),
  }),
  tool({
    name: 'get_lesson_version', title: 'Read an older version of a lesson', readOnly: true,
    description: 'One kept version with all its blocks, to look at before putting it back.',
    input: { version_id: z.string() },
    run: ({ version_id }, { api }) => api.get(`/academy/lesson-versions${q({ id: version_id })}`),
  }),
  tool({
    name: 'restore_lesson_version', title: 'Put an older version of a lesson back',
    description: 'Replaces the lesson\'s content with a kept version. What is replaced is itself kept as a version first, so a restore can be undone.',
    input: { version_id: z.string() },
    run: ({ version_id }, { api }) => api.post('/academy/lesson-versions', { versionId: version_id }),
  }),

  // ------------------------------------------------------------ merge and split
  tool({
    name: 'get_lesson_parts', title: 'See the pieces a lesson can be split into', readOnly: true,
    description: 'The pieces of a lesson, numbered from 0: each block is one piece, and a text block is cut before each heading. split_lesson sends every piece to a lesson by number. Read this first.',
    input: { course_id: z.string(), lesson_id: z.string() },
    run: async ({ course_id, lesson_id }, { api }) => {
      const { sections } = await lessonWithSections(api, course_id, lesson_id);
      const pieces = piecesOf(sections.map(toBlock));
      return { lesson_id, pieces, note: 'Piece numbers start at 0. Lesson 0 is the original lesson; new lessons are 1, 2 ...' };
    },
  }),
  tool({
    name: 'merge_lessons', title: 'Merge lessons into one', destructive: true,
    description: 'Joins several lessons into the target lesson (in course order) and deletes the others. Videos are kept whole: scripts, languages and watch history move to the target. The target\'s earlier content is kept as a version. If learners have progress on a lesson that will be removed, it is refused until you pass accept_learner_progress_loss: true. Refused while a script or video is being made for any of them. The course plan, if there is one, is offered the matching change as a proposal a person approves in its Changes tab (the lessons in the course change now).',
    input: { course_id: z.string(), target_lesson_id: z.string(), lesson_ids: z.array(z.string()).min(1).max(9).describe('The OTHER lessons to join into the target (not the target itself).'), title: z.string().optional().describe('A new title for the merged lesson. Default: the target\'s.'), accept_learner_progress_loss: z.boolean().optional() },
    run: ({ course_id, target_lesson_id, lesson_ids, title, accept_learner_progress_loss }, { api }) =>
      api.post('/academy/lesson-restructure', { action: 'merge', courseId: course_id, targetId: target_lesson_id, lessonIds: lesson_ids, ...(title ? { title } : {}), confirm: accept_learner_progress_loss === true }),
  }),
  tool({
    name: 'split_lesson', title: 'Split one lesson into several',
    description: 'Turns one lesson into 1 + new_titles.length lessons placed right after it. assign has one number per piece (see get_lesson_parts): 0 keeps the piece in the original lesson, 1 sends it to the first new lesson, 2 to the second, and so on. Each lesson needs at least one piece. A video goes whole to one lesson with its script, languages and watch history. The original keeps its history as a version. The course plan, if there is one, is offered the matching change as a proposal a person approves in its Changes tab.',
    input: { course_id: z.string(), lesson_id: z.string(), new_titles: z.array(z.string().min(1)).min(1).max(4), assign: z.array(z.number().int().min(0).max(4)).min(2) },
    run: ({ course_id, lesson_id, new_titles, assign }, { api }) => api.post('/academy/lesson-restructure', { action: 'split', courseId: course_id, lessonId: lesson_id, titles: new_titles, assign }),
  }),

  // ------------------------------------------------------------ the AI helpers that only suggest
  tool({
    name: 'suggest_text_edit', title: 'Ask the AI to reword a text', readOnly: true,
    description: 'Sends a piece of lesson text (or an assignment brief) with an instruction and returns the reworded text and a list of what changed. Nothing is saved: apply the result with update_lesson_block. Uses the free Cloudflare AI allowance. If the helper is unavailable you are told why and keep your own text.',
    input: { content: z.string().min(20).describe('The text to change.'), instruction: z.string().min(3).describe('For example: "make the example about renewals".'), what: z.enum(['lesson', 'assignment']).optional() },
    run: ({ content, instruction, what }, { api }) => api.post('/academy/lesson-ai-edit', { content, instruction, ...(what ? { what } : {}) }),
  }),
  tool({
    name: 'suggest_quiz_edit', title: 'Ask the AI to change a quiz', readOnly: true,
    description: 'Reads the quiz from the Academy, asks the AI for a changed list of questions and returns it. Nothing is saved: apply what you accept with update_quiz_question, add_quiz_question and delete_quiz_question.',
    input: { quiz_id: z.string(), instruction: z.string().min(3) },
    run: ({ quiz_id, instruction }, { api }) => api.post('/academy/quiz-ai-edit', { quizId: quiz_id, instruction }),
  }),
  tool({
    name: 'improve_course_brief', title: 'Ask the AI to sharpen a course brief', readOnly: true,
    description: 'Sends the fields of a course brief (topic, audience, level, goal, duration, tone) and returns a clearer version, what was missing, and a score. Nothing is saved.',
    input: { topic: z.string().optional(), audience: z.string().optional(), level: z.string().optional(), goal: z.string().optional(), duration: z.string().optional(), tone: z.string().optional() },
    run: (fields, { api }) => api.post('/academy/improve-prompt', { fields }),
  }),
];
