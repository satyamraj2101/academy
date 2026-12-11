// What courses are made from and joined with: reusable templates, learning paths, prerequisites, and uploaded files.
import { readFile } from 'node:fs/promises';
import { basename, extname } from 'node:path';
import { z } from 'zod';
import { q } from '../client.js';
import { tool, type ToolDef } from '../tool.js';
import { question } from './assessments.js';

const MAX_UPLOAD = 90 * 1024 * 1024; // the site accepts request bodies up to 100 MB
const TYPES: Record<string, string> = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.pdf': 'application/pdf', '.json': 'application/json',
  '.ppt': 'application/vnd.ms-powerpoint', '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.doc': 'application/msword', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.txt': 'text/plain', '.md': 'text/markdown', '.csv': 'text/csv', '.zip': 'application/zip',
};
export const typeOf = (name: string) => TYPES[extname(name).toLowerCase()] || 'application/octet-stream';

export const libraryTools: ToolDef<any>[] = [
  // ------------------------------------------------------------ assignment and quiz templates
  tool({
    name: 'list_assignment_templates', title: 'List assignment templates', readOnly: true,
    description: 'The saved assignment briefs you can reuse.',
    input: {},
    run: async (_a, { api }) => (await api.get('/academy/assignment-templates')).templates,
  }),
  tool({
    name: 'create_assignment_template', title: 'Save an assignment template',
    description: 'Saves an assignment brief for reuse. Use create_assignment to put an assignment in a lesson.',
    input: { title: z.string().min(1), prompt_text: z.string().min(1), submission_type: z.enum(['text', 'file', 'link']).optional(), max_score: z.number().int().min(1).max(1000).optional() },
    run: (a, { api }) => api.post('/academy/assignment-templates', a),
  }),
  tool({
    name: 'delete_assignment_template', title: 'Delete an assignment template', destructive: true,
    description: 'Removes a saved template. Assignments already made from it are not affected.',
    input: { template_id: z.string() },
    run: ({ template_id }, { api }) => api.del(`/academy/assignment-templates${q({ id: template_id })}`),
  }),
  tool({
    name: 'list_quiz_templates', title: 'List quiz templates', readOnly: true,
    description: 'The saved quizzes you can reuse.',
    input: {},
    run: async (_a, { api }) => (await api.get('/academy/quiz-templates')).templates,
  }),
  tool({
    name: 'create_quiz_template', title: 'Save a quiz template',
    description: 'Saves a quiz with its questions for reuse.',
    input: { title: z.string().min(1), passing_score: z.number().int().min(0).max(100).optional(), max_attempts: z.number().int().min(1).max(20).optional(), time_limit_minutes: z.number().int().min(1).max(600).optional(), questions: z.array(question).min(1).max(50) },
    run: (a, { api }) => api.post('/academy/quiz-templates', a),
  }),
  tool({
    name: 'delete_quiz_template', title: 'Delete a quiz template', destructive: true,
    description: 'Removes a saved quiz template. Quizzes already made from it are not affected.',
    input: { template_id: z.string() },
    run: ({ template_id }, { api }) => api.del(`/academy/quiz-templates${q({ id: template_id })}`),
  }),

  // ------------------------------------------------------------ learning paths
  tool({
    name: 'list_learning_paths', title: 'List learning paths', readOnly: true,
    description: 'The learning paths (ordered sets of courses). Read one with get_learning_path.',
    input: {},
    run: async (_a, { api }) => { const r = await api.get('/academy/learning-paths'); return r.paths ?? r; },
  }),
  tool({
    name: 'get_learning_path', title: 'Read a learning path', readOnly: true,
    description: 'One path with its courses in order.',
    input: { path_id: z.string() },
    run: ({ path_id }, { api }) => api.get(`/academy/learning-paths${q({ id: path_id })}`),
  }),
  tool({
    name: 'create_learning_path', title: 'Create a learning path',
    description: 'Creates a path: a title, a description and the courses in the order learners should take them.',
    input: { title: z.string().min(1), description: z.string().optional(), course_ids: z.array(z.string()).optional() },
    run: ({ title, description, course_ids }, { api }) => api.post('/academy/learning-paths', { title, description: description || '', courseIds: course_ids || [] }),
  }),
  tool({
    name: 'update_learning_path', title: 'Change a learning path',
    description: 'Changes a path\'s title, description or its courses. course_ids replaces the whole list, in order; leave it out to keep the courses.',
    input: { path_id: z.string(), title: z.string().optional(), description: z.string().optional(), course_ids: z.array(z.string()).optional() },
    run: async ({ path_id, title, description, course_ids }, { api }) => {
      const cur = await api.get(`/academy/learning-paths${q({ id: path_id })}`);
      const p = cur.path || cur;
      return api.put('/academy/learning-paths', { id: path_id, title: title ?? p.title, description: description ?? p.description ?? '', courseIds: course_ids ?? (p.courses || []).map((c: any) => c.id ?? c.course_id) });
    },
  }),
  tool({
    name: 'delete_learning_path', title: 'Delete a learning path', destructive: true,
    description: 'Deletes the path. The courses in it stay.',
    input: { path_id: z.string() },
    run: ({ path_id }, { api }) => api.del(`/academy/learning-paths${q({ id: path_id })}`),
  }),

  // ------------------------------------------------------------ prerequisites
  tool({
    name: 'list_prerequisites', title: 'See what a course requires first', readOnly: true,
    description: 'The courses a learner must (hard) or should (soft) finish before this one.',
    input: { course_id: z.string() },
    run: ({ course_id }, { api }) => api.get(`/academy/course-prerequisites${q({ courseId: course_id })}`),
  }),
  tool({
    name: 'add_prerequisite', title: 'Require a course first',
    description: 'Makes another course a prerequisite. hard stops a learner from starting until it is finished; soft only advises. A course cannot require itself.',
    input: { course_id: z.string(), prerequisite_course_id: z.string(), enforcement: z.enum(['hard', 'soft']).default('hard') },
    run: (a, { api }) => api.post('/academy/course-prerequisites', a),
  }),
  tool({
    name: 'remove_prerequisite', title: 'Remove a prerequisite', destructive: true,
    description: 'Removes the rule. Use list_prerequisites to find its id.',
    input: { prerequisite_id: z.string() },
    run: ({ prerequisite_id }, { api }) => api.del(`/academy/course-prerequisites${q({ id: prerequisite_id })}`),
  }),

  // ------------------------------------------------------------ files
  tool({
    name: 'upload_file', title: 'Upload an image, video or document',
    description: 'Uploads a file and returns its address, which goes into a block (add_lesson_block: image, video, ppt) or a course banner. Give a file_path on this computer or an https url to fetch. Up to 90 MB. By default it is also listed in the asset library (list_assets).',
    input: { file_path: z.string().optional(), url: z.string().url().optional(), file_name: z.string().optional().describe('Name to store it under. Default: the name in the path or address.'), add_to_library: z.boolean().default(true) },
    run: async ({ file_path, url, file_name, add_to_library }, { api }) => {
      if (!!file_path === !!url) throw new Error('Give either file_path or url, not both and not neither.');
      let bytes: Uint8Array, name = file_name || '';
      if (file_path) { bytes = await readFile(file_path); name ||= basename(file_path); }
      else {
        if (!/^https:\/\//i.test(url!)) throw new Error('Only https addresses can be fetched.');
        const res = await fetch(url!, { signal: AbortSignal.timeout(60_000) });
        if (!res.ok) throw new Error(`The address answered ${res.status}.`);
        bytes = new Uint8Array(await res.arrayBuffer());
        name ||= basename(new URL(url!).pathname) || 'file';
      }
      if (!bytes.length) throw new Error('The file is empty.');
      if (bytes.length > MAX_UPLOAD) throw new Error(`The file is ${(bytes.length / 1048576).toFixed(0)} MB; the limit is 90 MB.`);
      const type = typeOf(name);
      const form = new FormData();
      form.append('file', new Blob([bytes as BlobPart], { type }), name);
      const up = await api.postForm('/academy/upload', form);
      if (add_to_library) await api.post('/academy/assets', { file_name: name, file_type: type, file_size: bytes.length, url: up.url });
      return { url: up.url, name, type, bytes: bytes.length, in_library: add_to_library };
    },
  }),
  tool({
    name: 'list_assets', title: 'List the uploaded files', readOnly: true,
    description: 'The files in this account\'s asset library, newest first.',
    input: {},
    run: async (_a, { api }) => (await api.get('/academy/assets')).assets,
  }),
  tool({
    name: 'delete_asset', title: 'Remove a file from the library', destructive: true,
    description: 'Removes the library entry. A lesson that already shows the file by its address keeps working.',
    input: { asset_id: z.string() },
    run: ({ asset_id }, { api }) => api.del(`/academy/assets${q({ id: asset_id })}`),
  }),
];
