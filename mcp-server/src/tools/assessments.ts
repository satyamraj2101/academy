// Quizzes and assignments: what learners are asked, and how it is shown in a lesson.
import { z } from 'zod';
import { q } from '../client.js';
import { tool, type ToolDef } from '../tool.js';
import { attachBlock } from '../helpers.js';
import { checkQuiz } from '../analyze.js';

export const question = z.object({
  question_text: z.string(),
  question_type: z.enum(['mcq', 'true_false', 'multi_select', 'short_answer']).default('mcq'),
  options: z.array(z.string()).optional().describe('For mcq: 3 or 4 options. For true_false: ["True","False"].'),
  correct_answer: z.string().optional().describe('mcq and true_false: exactly one option\'s text. multi_select: a JSON array of option texts as a string. short_answer: leave empty (graded by a person).'),
  explanation: z.string().optional().describe('Shown after the answer: why it is right.'),
  points: z.number().int().min(1).default(1),
});
const addQuestion = (api: any, quiz_id: string, x: z.infer<typeof question>) => api.post('/academy/quiz-questions', { quiz_id, question_text: x.question_text, question_type: x.question_type, options: x.options || [], correct_answer: x.correct_answer || '', explanation: x.explanation, points: x.points });

export const assessmentTools: ToolDef<any>[] = [
  tool({
    name: 'list_quizzes', title: 'List the quizzes of a course', readOnly: true,
    description: 'The quizzes of a course (with their module). Read one with get_quiz.',
    input: { course_id: z.string() },
    run: async ({ course_id }, { api }) => (await api.get(`/academy/quizzes${q({ courseId: course_id })}`)).quizzes,
  }),
  tool({
    name: 'get_quiz', title: 'Read a quiz', readOnly: true,
    description: 'A quiz with all its questions, options and correct answers.',
    input: { quiz_id: z.string() },
    run: ({ quiz_id }, { api }) => api.get(`/academy/quizzes${q({ id: quiz_id })}`),
  }),
  tool({
    name: 'create_quiz', title: 'Create a quiz with its questions',
    description: 'Creates a quiz with questions in one call. Pass lesson_id (with course_id) to show it in a lesson; otherwise attach it later with attach_quiz_to_lesson. A quiz that no lesson shows is never seen by learners. Questions must test what the lesson teaches, with one clearly right answer and plausible wrong ones.',
    input: { course_id: z.string(), module_id: z.string().optional(), lesson_id: z.string().optional().describe('Show the quiz in this lesson.'), title: z.string(), passing_score: z.number().int().min(0).max(100).default(70), max_attempts: z.number().int().min(1).default(3), time_limit_minutes: z.number().int().min(1).optional(), questions: z.array(question).min(1) },
    run: async ({ course_id, module_id, lesson_id, title, passing_score, max_attempts, time_limit_minutes, questions }, { api }) => {
      const quiz = await api.post('/academy/quizzes', { course_id, module_id, title, passing_score, max_attempts, time_limit_minutes });
      for (const x of questions) await addQuestion(api, quiz.id, x);
      const attached = lesson_id ? await attachBlock(api, course_id, lesson_id, 'quiz', quiz.id) : null;
      return { quiz_id: quiz.id, questions_added: questions.length, ...(attached ? { shown_in_lesson: attached } : { note: 'Not shown in any lesson yet: use attach_quiz_to_lesson.' }) };
    },
  }),
  tool({
    name: 'attach_quiz_to_lesson', title: 'Show a quiz in a lesson',
    description: 'Adds a quiz block to a lesson (once), at the end or at a position. Other blocks are kept.',
    input: { course_id: z.string(), lesson_id: z.string(), quiz_id: z.string(), position: z.number().int().min(0).optional() },
    run: ({ course_id, lesson_id, quiz_id, position }, { api }) => attachBlock(api, course_id, lesson_id, 'quiz', quiz_id, position),
  }),
  tool({
    name: 'update_quiz', title: 'Change a quiz\'s settings',
    description: 'Changes a quiz\'s title, passing score, attempts or time limit. Fields you leave out stay.',
    input: { quiz_id: z.string(), title: z.string().optional(), passing_score: z.number().int().min(0).max(100).optional(), max_attempts: z.number().int().min(1).optional(), time_limit_minutes: z.number().int().min(1).nullable().optional() },
    run: async ({ quiz_id, ...rest }, { api }) => {
      const { quiz } = await api.get(`/academy/quizzes${q({ id: quiz_id })}`);
      const next: any = { ...quiz, id: quiz_id };
      for (const [k, v] of Object.entries(rest)) if (v !== undefined) next[k] = v;
      return api.put('/academy/quizzes', next);
    },
  }),
  tool({
    name: 'delete_quiz', title: 'Delete a quiz', destructive: true,
    description: 'Deletes a quiz and its questions. A lesson block that showed it stays and then points to nothing; remove that block with set_lesson_content.',
    input: { quiz_id: z.string() },
    run: ({ quiz_id }, { api }) => api.del(`/academy/quizzes${q({ id: quiz_id })}`),
  }),
  tool({
    name: 'add_quiz_question', title: 'Add a question to a quiz',
    description: 'Adds one question at the end of a quiz.',
    input: { quiz_id: z.string(), question },
    run: ({ quiz_id, question }, { api }) => addQuestion(api, quiz_id, question),
  }),
  tool({
    name: 'update_quiz_question', title: 'Change a quiz question',
    description: 'Changes a question. Fields you leave out stay.',
    input: { quiz_id: z.string(), question_id: z.string(), question_text: z.string().optional(), question_type: z.enum(['mcq', 'true_false', 'multi_select', 'short_answer']).optional(), options: z.array(z.string()).optional(), correct_answer: z.string().optional(), explanation: z.string().optional(), points: z.number().int().min(1).optional() },
    run: async ({ quiz_id, question_id, ...rest }, { api }) => {
      const cur = ((await api.get(`/academy/quizzes${q({ id: quiz_id })}`)).questions || []).find((x: any) => x.id === question_id);
      if (!cur) throw new Error(`Question ${question_id} is not in quiz ${quiz_id}.`);
      let options = cur.options; try { options = typeof options === 'string' ? JSON.parse(options) : options; } catch { options = []; }
      const next: any = { ...cur, options, id: question_id };
      for (const [k, v] of Object.entries(rest)) if (v !== undefined) next[k] = v;
      return api.put('/academy/quiz-questions', next);
    },
  }),
  tool({
    name: 'delete_quiz_question', title: 'Delete a quiz question', destructive: true,
    description: 'Deletes one question of a quiz.',
    input: { question_id: z.string() },
    run: ({ question_id }, { api }) => api.del(`/academy/quiz-questions${q({ id: question_id })}`),
  }),
  tool({
    name: 'validate_quiz', title: 'Test a quiz', readOnly: true,
    description: 'Checks every question of a quiz the way a learner would meet it: text present, at least two distinct options, the correct answer exactly matches an option, an explanation is given. Returns what to fix.',
    input: { quiz_id: z.string() },
    run: async ({ quiz_id }, { api }) => {
      const r = await api.get(`/academy/quizzes${q({ id: quiz_id })}`);
      const findings = checkQuiz({ id: quiz_id, title: r.quiz.title, questions: r.questions }, `quiz "${r.quiz.title}"`);
      return { quiz: r.quiz.title, questions: r.questions.length, ok: !findings.some(f => f.severity === 'blocker'), findings };
    },
  }),

  tool({
    name: 'list_assignments', title: 'List the assignments of a lesson', readOnly: true,
    description: 'The graded assignments of a lesson.',
    input: { lesson_id: z.string() },
    run: async ({ lesson_id }, { api }) => (await api.get(`/academy/assignments${q({ lessonId: lesson_id })}`)).assignments,
  }),
  tool({
    name: 'create_assignment', title: 'Create a graded assignment',
    description: 'Creates an assignment for a lesson and shows it there (a block after the lesson\'s other blocks). The prompt should say exactly what to submit and how it is judged.',
    input: { course_id: z.string(), lesson_id: z.string(), prompt_text: z.string(), submission_type: z.enum(['text', 'file', 'both']).default('text'), max_score: z.number().int().min(1).default(100) },
    run: async ({ course_id, lesson_id, prompt_text, submission_type, max_score }, { api }) => {
      const a = await api.post('/academy/assignments', { lesson_id, prompt_text, submission_type, max_score });
      return { assignment_id: a.id, shown_in_lesson: await attachBlock(api, course_id, lesson_id, 'assignment', a.id) };
    },
  }),
  tool({
    name: 'update_assignment', title: 'Change an assignment',
    description: 'Changes an assignment\'s prompt, submission type or maximum score. Fields you leave out stay.',
    input: { lesson_id: z.string(), assignment_id: z.string(), prompt_text: z.string().optional(), submission_type: z.enum(['text', 'file', 'both']).optional(), max_score: z.number().int().min(1).optional() },
    run: async ({ lesson_id, assignment_id, ...rest }, { api }) => {
      const cur = ((await api.get(`/academy/assignments${q({ lessonId: lesson_id })}`)).assignments || []).find((a: any) => a.id === assignment_id);
      if (!cur) throw new Error(`Assignment ${assignment_id} is not in lesson ${lesson_id}.`);
      const next: any = { ...cur, id: assignment_id };
      for (const [k, v] of Object.entries(rest)) if (v !== undefined) next[k] = v;
      return api.put('/academy/assignments', next);
    },
  }),
  tool({
    name: 'delete_assignment', title: 'Delete an assignment', destructive: true,
    description: 'Deletes an assignment and the submissions made to it. A lesson block that showed it stays and points to nothing.',
    input: { assignment_id: z.string() },
    run: ({ assignment_id }, { api }) => api.del(`/academy/assignments${q({ id: assignment_id })}`),
  }),
];
