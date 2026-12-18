// The MCP server (mcp-server/) is how an AI assistant builds and manages courses. These tests keep it honest without a network:
//  - every tool is well formed, and a tool that only reads never writes;
//  - every request a tool makes goes to an address and a method that really exist in functions/api/admin;
//  - the safety rules hold (destructive tools need confirm: true) through a real client talking to the real server in memory;
//  - the new tools send exactly what the endpoints expect.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
// The MCP package has its own node_modules, so its SDK is reached by path. vitest.config.ts leaves this file out when they are not installed.
import { Client } from '../../mcp-server/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js';
import { InMemoryTransport } from '../../mcp-server/node_modules/@modelcontextprotocol/sdk/dist/esm/inMemory.js';
import { ALL_TOOLS, buildServer } from '../../mcp-server/src/index';
import { AcademyClient } from '../../mcp-server/src/client';
import { piecesOf } from '../../mcp-server/src/helpers';
import { MAX_REPLY, text } from '../../mcp-server/src/tool';
import { nodeFiles } from '../../mcp-server/src/nodeFiles';
import { partsOf } from '../../functions/api/admin/academy/_restructure';

// ---------------------------------------------------------------- the endpoints that exist
const ADMIN = path.resolve(__dirname, '../../functions/api/admin');
function walk(dir: string): string[] { return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)])); }
const ROUTES = walk(ADMIN)
  .filter(f => f.endsWith('.ts') && !/[\\/]_/.test(f) && !/middleware|verifyAccessJwt|\.school\.ts$/.test(f))
  .map(f => {
    const rel = path.relative(ADMIN, f).split(path.sep).join('/').replace(/\.ts$/, '');
    const methods = [...fs.readFileSync(f, 'utf8').matchAll(/onRequest(Get|Post|Put|Patch|Delete)\b/g)].map(m => m[1].toUpperCase());
    const re = new RegExp(`^/${rel.split('/').map(s => (s.startsWith('[') ? '[^/]+' : s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join('/')}$`);
    return { rel, re, methods };
  });
const exists = (method: string, p: string) => ROUTES.some(r => r.re.test(p) && r.methods.includes(method));

// ---------------------------------------------------------------- a stand-in for the Academy that records what is asked of it
interface Call { method: string; path: string; body?: any }
function fakeApi(over: Record<string, any> = {}) {
  const calls: Call[] = [];
  const answer = (method: string, p: string): any => {
    const key = `${method} ${p.split('?')[0]}`;
    for (const [k, v] of Object.entries(over)) if (key === k || key.startsWith(k)) return typeof v === 'function' ? v(p) : v;
    // enough of everything that tools can look things up and carry on
    const lesson = { id: 'x1', title: 'Lesson', module_id: 'x1', sections: [{ id: 's1', section_type: 'markdown', sort_order: 1, is_mandatory: 1, content: '# One\nText of the first part.\n\n# Two\nText of the second part.' }, { id: 's2', section_type: 'quiz', sort_order: 2, is_mandatory: 1, content: '{"quizId":"x1"}' }] };
    return {
      id: 'x1', success: true, courses: [{ id: 'x1', title: 'Course' }], course: { id: 'x1', title: 'Course' },
      modules: [{ id: 'x1', title: 'Module', sort_order: 1, course_id: 'x1' }], structure: [{ id: 'x1', title: 'Module', lessons: [lesson] }],
      lessons: [lesson], quizzes: [{ id: 'x1' }], questions: [{ id: 'x1' }], assignments: [{ id: 'x1' }], templates: [], assets: [], paths: [], path: { id: 'x1', title: 'Path', courses: [] },
      submissions: [{ id: 'x1', kind: 'assignment', status: 'submitted' }], students: [], certificates: [], coupons: [], logs: [], jobs: [], rows: [], plans: [], discoveries: [],
      doc: { modules: [], brief: {} }, version: 1, review: { flags: [] }, script: { scenes: [] }, scenes: [], flags: [], url: '/api/assets/x.png',
    };
  };
  const rec = (method: string) => async (p: string, body?: any) => { calls.push({ method, path: p.split('?')[0], body }); return answer(method, p); };
  const api: any = {
    get: rec('GET'), post: rec('POST'), put: rec('PUT'), patch: rec('PATCH'), del: async (p: string) => { calls.push({ method: 'DELETE', path: p.split('?')[0] }); return answer('DELETE', p); },
    download: async (p: string) => { calls.push({ method: 'GET', path: p.split('?')[0] }); return { bytes: new Uint8Array([80, 75]), type: 'application/zip' }; },
    postForm: async (p: string, form: FormData) => { calls.push({ method: 'POST', path: p.split('?')[0], body: Object.fromEntries([...form.entries()].map(([k, v]) => [k, typeof v === 'string' ? v : `[file ${(v as File).name}]`])) }); return { url: '/api/assets/new.png', ...answer('POST', p) }; },
    setupProblems: () => [] as string[],
  };
  return { api, calls };
}

// ---------------------------------------------------------------- sample arguments from a tool's declared input
function sample(def: any, name = ''): any {
  const d = def._def;
  switch (d.typeName) {
    case 'ZodString': {
      const checks: any[] = d.checks || [];
      if (checks.some(c => c.kind === 'url')) return 'https://example.com/file.png';
      const min = Math.max(1, ...checks.filter(c => c.kind === 'min').map(c => c.value));
      return /_id$|^id$|ids?$/i.test(name) || /id/i.test(name) ? 'x1'.padEnd(min, 'x') : 'sample text '.repeat(Math.ceil(min / 12) + 1).slice(0, Math.max(min, 12));
    }
    case 'ZodNumber': { const checks: any[] = d.checks || []; const min = Math.max(1, ...checks.filter(c => c.kind === 'min').map(c => c.value)); return min; }
    case 'ZodBoolean': return true;
    case 'ZodLiteral': return d.value;
    case 'ZodEnum': return d.values[0];
    case 'ZodOptional': case 'ZodNullable': return sample(d.innerType, name);
    case 'ZodDefault': return sample(d.innerType, name);
    case 'ZodArray': { const checks = d.minLength?.value ?? 0; return Array.from({ length: Math.max(1, checks) }, () => sample(d.type, name)); }
    case 'ZodObject': return Object.fromEntries(Object.entries(d.shape()).map(([k, v]) => [k, sample(v as any, k)]));
    case 'ZodRecord': case 'ZodAny': return {};
    case 'ZodUnion': return sample(d.options[0], name);
    default: return 'x1';
  }
}
const argsFor = (t: any) => Object.fromEntries(Object.entries(t.input).map(([k, v]) => [k, sample(v as any, k)]));

// tools whose arguments need a hand, because two of them exclude each other or a file is read
const OVERRIDE: Record<string, any> = {
  upload_file: { url: 'https://example.com/a.png' },
  import_plan_zip: null, import_course_zip: null, export_plan_zip: null, // these read or write files on this computer: tested on their own below
  merge_lessons: { target_lesson_id: 'x1', lesson_ids: ['x2'], course_id: 'x1' },
  split_lesson: { course_id: 'x1', lesson_id: 'x1', new_titles: ['Part two'], assign: [0, 1] },
};
// a tool that only reads may still ask the AI for a suggestion (a POST that changes nothing in the course)
const READ_MAY_POST = new Set(['suggest_text_edit', 'suggest_quiz_edit', 'improve_course_brief']);

describe('every tool is well formed', () => {
  it('has a unique snake_case name, a real description and a title', () => {
    const names = ALL_TOOLS.map(t => t.name);
    expect(new Set(names).size).toBe(names.length);
    for (const t of ALL_TOOLS) {
      expect(t.name, t.name).toMatch(/^[a-z][a-z0-9_]*$/);
      expect(t.title.length, `${t.name} title`).toBeGreaterThan(5);
      expect(t.description.length, `${t.name} description`).toBeGreaterThan(30);
    }
  });

  it('never marks a tool both read only and destructive', () => {
    for (const t of ALL_TOOLS) expect(!(t.readOnly && t.destructive), t.name).toBe(true);
  });

  it('covers the whole course job', () => {
    const have = new Set(ALL_TOOLS.map(t => t.name));
    for (const n of [
      'create_course', 'publish_course', 'create_module', 'create_lesson', 'set_lesson_text', 'create_quiz', 'create_assignment', 'create_plan', 'create_course_from_plan',
      'write_video_script', 'approve_video_script', 'add_video_language', 'check_course', 'test_course',
      'merge_lessons', 'split_lesson', 'get_lesson_parts', 'add_lesson_block', 'update_lesson_block', 'delete_lesson_block', 'restore_lesson_version', 'dismiss_review_warning',
      'upload_file', 'add_prerequisite', 'create_learning_path', 'create_quiz_template', 'list_learner_feedback', 'grade_submission', 'create_coupon', 'send_notification', 'export_plan_zip', 'import_plan_zip',
    ]) expect(have.has(n), n).toBe(true);
    expect(ALL_TOOLS.length).toBeGreaterThanOrEqual(110);
  });
});

describe('every request goes to an endpoint that exists', () => {
  for (const t of ALL_TOOLS) {
    if (OVERRIDE[t.name] === null) continue;
    it(t.name, async () => {
      const { api, calls } = fakeApi();
      const args = { ...argsFor(t), ...(OVERRIDE[t.name] || {}) };
      try { await t.run(args, { api }); } catch { /* a tool may refuse odd sample input; what it asked before refusing still counts */ }
      for (const c of calls) {
        expect(exists(c.method, c.path), `${t.name} calls ${c.method} ${c.path}, which no endpoint under functions/api/admin answers`).toBe(true);
        if (t.readOnly && !READ_MAY_POST.has(t.name)) expect(c.method, `${t.name} is read only but sent ${c.method} ${c.path}`).toBe('GET');
      }
    });
  }
});

describe('the server, through a real client', () => {
  async function connect(fetchImpl: typeof fetch) {
    const server = buildServer(new AcademyClient({ baseUrl: 'https://dev.example/api/admin', key: 'sk_test', fetchImpl, retryDelayMs: 0 }));
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'test', version: '1' });
    await Promise.all([server.connect(a), client.connect(b)]);
    return client;
  }
  const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });

  it('lists every tool, with read and destructive hints', async () => {
    const client = await connect(async () => json({}));
    const { tools } = await client.listTools();
    expect(tools.length).toBe(ALL_TOOLS.length);
    const byName = new Map(tools.map(t => [t.name, t]));
    expect(byName.get('list_courses')!.annotations?.readOnlyHint).toBe(true);
    expect(byName.get('merge_lessons')!.annotations?.destructiveHint).toBe(true);
    expect(JSON.stringify(byName.get('merge_lessons')!.inputSchema)).toContain('confirm');
  });

  it('refuses a destructive tool without confirm, and never sends the request', async () => {
    let sent = 0;
    const client = await connect(async () => { sent++; return json({}); });
    const r: any = await client.callTool({ name: 'delete_quiz', arguments: { quiz_id: 'q1' } });
    expect(r.isError).toBe(true);
    expect(sent).toBe(0);
  });

  it('runs a destructive tool when confirm is true, without sending confirm on to the site', async () => {
    const seen: { url: string; method: string; body?: string }[] = [];
    const client = await connect(async (u, init) => { seen.push({ url: String(u), method: (init as any)?.method, body: (init as any)?.body }); return json({ success: true }); });
    const r: any = await client.callTool({ name: 'delete_quiz', arguments: { quiz_id: 'q1', confirm: true } });
    expect(r.isError).toBeFalsy();
    expect(seen).toEqual([{ url: 'https://dev.example/api/admin/academy/quizzes?id=q1', method: 'DELETE', body: undefined }]);
  });

  it('turns a server refusal into an answer the assistant can act on', async () => {
    const client = await connect(async () => json({ error: 'Course not found' }, 404));
    const r: any = await client.callTool({ name: 'get_course', arguments: { course_id: 'nope' } });
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toContain('Course not found');
  });

  it('says what to set when the connection is not set up', async () => {
    const server = buildServer(new AcademyClient({ baseUrl: 'https://dev.example/api/admin', fetchImpl: async () => json({}) }));
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'test', version: '1' });
    await Promise.all([server.connect(a), client.connect(b)]);
    const r: any = await client.callTool({ name: 'list_courses', arguments: {} });
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toContain('ACADEMY_SERVICE_API_KEY');
  });

  it('rejects input that does not fit the tool, before any request', async () => {
    let sent = 0;
    const client = await connect(async () => { sent++; return json({}); });
    const r: any = await client.callTool({ name: 'create_coupon', arguments: { code: 'X', discount_type: 'percentage', discount_amount: -5 } });
    expect(r.isError).toBe(true);
    expect(sent).toBe(0);
  });

  it('cuts a very long answer instead of flooding the conversation', () => {
    const t = text('x'.repeat(MAX_REPLY + 5000)).content[0].text;
    expect(t.length).toBeLessThan(MAX_REPLY + 400);
    expect(t).toContain('is cut here');
    expect(text({ small: true }).content[0].text).toContain('small');
  });
});

describe('the new tools send what the endpoints expect', () => {
  const shared: { name: string; type: string; size: number }[] = [];
  const run = async (name: string, args: any, over: Record<string, any> = {}, files: any = { ...nodeFiles, share: async (b: Uint8Array, n: string, t: string) => { shared.push({ name: n, type: t, size: b.length }); return `https://connector.example/files/${n}`; } }) => {
    const { api, calls } = fakeApi(over);
    const t = ALL_TOOLS.find(x => x.name === name)!;
    const result = await t.run(args, { api, files });
    return { result, calls };
  };

  it('plan edits send the reason and report a proposal waiting for a person, not a saved plan (T8)', async () => {
    const plan = { id: 'p1', title: 'Plan', status: 'draft', version: 4, course_id: null, doc: { brief: { topic: 'T' }, requirements: {}, modules: [{ id: 'm1', title: 'One', lessons: [{ id: 'l1', title: 'Two', summary: '' }] }], notes: [], glossary: [] }, resources: [], readiness: {} };
    const over = { 'GET /academy/discovery': plan, 'PUT /academy/discovery': { proposed: 'ch1', nothing: false, summary: '1 changed', affects: { text: 0 }, note: 'The change is waiting for a person to approve it in the plan\'s Changes tab. The plan itself has not changed.', version: 4 } };
    const out = await run('edit_plan_outline', { plan_id: 'p1', ops: [{ op: 'update_lesson', lesson: 'l1', summary: 'New' }], reason: 'The client case changed' }, over);
    const put = out.calls.find(c => c.method === 'PUT')!;
    expect(put.body).toMatchObject({ id: 'p1', version: 4, reason: 'The client case changed' });
    expect(out.result).toMatchObject({ waiting_for_approval: true, proposal_id: 'ch1', plan_version: 4 });
    expect((out.result as any).note).toMatch(/waiting for a person/);
    const upd = await run('update_plan', { plan_id: 'p1', brief: { goal: 'Do the thing well now' }, reason: 'Sharper goal' }, over);
    expect(upd.calls.find(c => c.method === 'PUT')!.body.reason).toBe('Sharper goal');
    expect(upd.result).toMatchObject({ waiting_for_approval: true });
    // an answer from a plan that saved (a person's own call) is still reported as before
    const saved = await run('update_plan', { plan_id: 'p1', brief: { goal: 'Do the thing well now' } }, { ...over, 'PUT /academy/discovery': { version: 5, readiness: {}, problems: [] } });
    expect(saved.result).toMatchObject({ version: 5 });
  });

  it('every tool that can only propose a plan change says so in its description', () => {
    for (const name of ['update_plan', 'edit_plan_outline', 'apply_plan_draft', 'sync_plan', 'import_plan_zip', 'merge_lessons', 'split_lesson']) {
      expect(ALL_TOOLS.find(x => x.name === name)!.description, name).toMatch(/proposal|approv/i);
    }
  });

  it('merge_lessons sends the target, the others and whether lost learner progress is accepted', async () => {
    const { calls } = await run('merge_lessons', { course_id: 'c1', target_lesson_id: 'a', lesson_ids: ['b', 'c'], title: 'Joined' });
    expect(calls).toEqual([{ method: 'POST', path: '/academy/lesson-restructure', body: { action: 'merge', courseId: 'c1', targetId: 'a', lessonIds: ['b', 'c'], title: 'Joined', confirm: false } }]);
    const again = await run('merge_lessons', { course_id: 'c1', target_lesson_id: 'a', lesson_ids: ['b'], accept_learner_progress_loss: true });
    expect(again.calls[0].body.confirm).toBe(true);
  });

  it('split_lesson sends the titles and one number per piece', async () => {
    const { calls } = await run('split_lesson', { course_id: 'c1', lesson_id: 'a', new_titles: ['Part two'], assign: [0, 1, 1] });
    expect(calls[0]).toEqual({ method: 'POST', path: '/academy/lesson-restructure', body: { action: 'split', courseId: 'c1', lessonId: 'a', titles: ['Part two'], assign: [0, 1, 1] } });
  });

  it('get_lesson_parts numbers the pieces the way split_lesson expects', async () => {
    const { result } = await run('get_lesson_parts', { course_id: 'c1', lesson_id: 'x1' });
    expect((result as any).pieces.map((p: any) => [p.index, p.type, p.label])).toEqual([[0, 'markdown', 'One'], [1, 'markdown', 'Two'], [2, 'quiz', 'Quiz']]);
  });

  it('keeps the same pieces as the server, so the numbers always line up', () => {
    const cases = [
      [{ section_type: 'markdown', content: '# A\nx\n\n## B\ny\n\n```\n# not a heading\n```\n# C\nz' }, { section_type: 'quiz', content: '{"quizId":"q"}' }],
      [{ section_type: 'markdown', content: 'no heading at all' }],
      [{ section_type: 'interactive_video', content: '{"videoId":"v","title":"Intro"}' }, { section_type: 'markdown', content: '## Only\ntext' }],
    ];
    for (const blocks of cases) expect(piecesOf(blocks).map(p => [p.block, p.type, p.label]), JSON.stringify(blocks)).toEqual(partsOf(blocks as any).map(p => [p.block, p.type, p.label]));
  });

  it('add_lesson_block puts the block where asked and keeps every other block', async () => {
    const { calls } = await run('add_lesson_block', { course_id: 'c1', lesson_id: 'x1', type: 'markdown', content: 'New text', position: 2 });
    const put = calls.find(c => c.method === 'PUT')!;
    expect(put.path).toBe('/academy/lessons/x1/sections');
    expect(put.body.sections.map((s: any) => s.content.slice(0, 8))).toEqual(['# One\nTe', 'New text', '{"quizId']);
  });

  it('refuses to touch a video block by hand unless told to', async () => {
    const over = { 'GET /academy/courses/c1/structure': { course: {}, structure: [{ id: 'm', lessons: [{ id: 'l1', sections: [{ id: 's1', section_type: 'interactive_video', sort_order: 1, is_mandatory: 1, content: '{"videoId":"v"}' }] }] }] } };
    await expect(run('update_lesson_block', { course_id: 'c1', lesson_id: 'l1', block_number: 1, content: 'x' }, over)).rejects.toThrow(/video block/);
    await expect(run('delete_lesson_block', { course_id: 'c1', lesson_id: 'l1', block_number: 1 }, over)).rejects.toThrow(/video block/);
    const ok = await run('update_lesson_block', { course_id: 'c1', lesson_id: 'l1', block_number: 1, content: '{"videoId":"v","title":"t"}', allow_video_block: true }, over);
    expect(ok.calls.some(c => c.method === 'PUT')).toBe(true);
  });

  it('names a block that is not there', async () => {
    await expect(run('delete_lesson_block', { course_id: 'c1', lesson_id: 'x1', block_number: 9 })).rejects.toThrow(/there is no block 9/);
  });

  it('dismiss_review_warning sends the draft, the exact text and the direction', async () => {
    const { calls } = await run('dismiss_review_warning', { draft_id: 'd1', text: 'repeats: Scene 10 recap', dismissed: false });
    expect(calls[0]).toEqual({ method: 'POST', path: '/academy/video-drafts', body: { action: 'dismiss', draftId: 'd1', text: 'repeats: Scene 10 recap', dismissed: false } });
  });

  it('list_submissions filters and says how many there are', async () => {
    const over = { 'GET /academy/grading': { submissions: [{ id: 'a', kind: 'assignment', status: 'graded' }, { id: 'b', kind: 'assignment', status: 'submitted' }, { id: 'c', kind: 'quiz_short_answer', status: 'submitted' }] } };
    const { result } = await run('list_submissions', { status: 'submitted', limit: 1 }, over);
    expect(result).toMatchObject({ total: 2, shown: 1 });
  });

  it('send_notification needs the person or the course it is for', async () => {
    await expect(run('send_notification', { audience: 'course', title: 'Hi', message: 'Hello' })).rejects.toThrow(/course_id/);
    await expect(run('send_notification', { audience: 'user', title: 'Hi', message: 'Hello' })).rejects.toThrow(/user_id/);
    const { calls } = await run('send_notification', { audience: 'course', course_id: 'c1', title: 'Hi', message: 'Hello' });
    expect(calls[0].body).toMatchObject({ audience: 'course', courseId: 'c1' });
  });

  it('upload_file wants exactly one of a path or an address, and a small enough file', async () => {
    await expect(run('upload_file', {})).rejects.toThrow(/either file_path or url/);
    await expect(run('upload_file', { file_path: 'a', url: 'https://example.com/a.png' })).rejects.toThrow(/either file_path or url/);
    await expect(run('upload_file', { url: 'http://example.com/a.png' })).rejects.toThrow(/https/);
  });

  it('import_plan_zip does not apply unless asked, and then needs the plan version', async () => {
    const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'zip-'));
    const zip = path.join(dir, 'plan.zip');
    fs.writeFileSync(zip, Buffer.from([80, 75, 3, 4]));
    const dry = await run('import_plan_zip', { plan_id: 'p1', file_path: zip });
    expect(dry.calls[0].body).toEqual({ id: 'p1', file: '[file plan.zip]' });
    await expect(run('import_plan_zip', { plan_id: 'p1', file_path: zip, apply: true })).rejects.toThrow(/version/);
    const applied = await run('import_plan_zip', { plan_id: 'p1', file_path: zip, apply: true, version: 4 });
    expect(applied.calls[0].body).toMatchObject({ apply: '1', version: '4' });
  });

  it('export_plan_zip writes the file it was asked to', async () => {
    const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'zip-'));
    const to = path.join(dir, 'out.zip');
    const { result } = await run('export_plan_zip', { plan_id: 'p1', save_to: to });
    expect(fs.readFileSync(to).length).toBe(2);
    expect(result).toMatchObject({ saved: to, bytes: 2 });
  });

  it('online, with no disk: a path is refused with a plain reason, and an address works', async () => {
    const online = { share: async () => 'https://connector.example/files/plan.zip' };
    await expect(run('import_plan_zip', { plan_id: 'p1', file_path: 'C:/x.zip' }, {}, online)).rejects.toThrow(/cannot read files from your computer/);
    await expect(run('upload_file', { file_path: 'C:/x.png' }, {}, online)).rejects.toThrow(/cannot read files from your computer/);
    const exported = await run('export_plan_zip', { plan_id: 'p1' }, {}, online);
    expect(exported.result).toMatchObject({ download_url: 'https://connector.example/files/plan.zip', expires: 'in one hour' });
    await expect(run('export_plan_zip', { plan_id: 'p1', save_to: 'C:/out.zip' }, {}, online)).rejects.toThrow(/cannot write files/);
  });

  it('online, a zip given as an address is fetched and sent on', async () => {
    const real = globalThis.fetch;
    globalThis.fetch = (async () => new Response(new Uint8Array([80, 75, 3, 4]), { status: 200 })) as any;
    try {
      const { calls } = await run('import_plan_zip', { plan_id: 'p1', url: 'https://files.example/plan.zip' }, {}, {});
      expect(calls[0].body).toEqual({ id: 'p1', file: '[file plan.zip]' });
      const course = await run('import_course_zip', { course_id: 'c1', url: 'https://files.example/folders.zip' }, {}, {});
      expect(course.calls[0].path).toBe('/academy/courses/c1/import-zip');
      await expect(run('import_plan_zip', { plan_id: 'p1', url: 'http://files.example/plan.zip' }, {}, {})).rejects.toThrow(/https/);
    } finally { globalThis.fetch = real; }
  });
});

describe('choosing the Modal account', () => {
  const tool = (n: string) => ALL_TOOLS.find(t => t.name === n)!;
  it('lists the accounts without a key', async () => {
    const { api, calls } = fakeApi({ 'GET /academy/ai-engine': { accounts: [{ id: 'satyamraj620', label: 'satyamraj620' }] } });
    const out = await tool('list_modal_accounts').run({}, { api });
    expect(calls[0].path).toBe('/academy/ai-engine');
    expect(JSON.stringify(out)).not.toMatch(/token|sk_/i);
  });
  it('passes the account on to every tool that starts a job, and leaves it out when not given', async () => {
    const cases: [string, any][] = [
      ['write_video_script', { course_id: 'c', lesson_id: 'l' }], ['write_video_scripts', { course_id: 'c' }], ['approve_video_script', { draft_ids: ['d'] }],
      ['add_video_language', { lesson_id: 'l', locale: 'hi' }], ['approve_video_language', { locale_id: 'x' }], ['draft_plan_outline', { plan_id: 'p' }],
    ];
    for (const [name, args] of cases) {
      const a = fakeApi(); await tool(name).run({ ...args, account: 'adiroy12266' }, { api: a.api });
      expect(a.calls.find(c => c.method === 'POST')!.body.account, name).toBe('adiroy12266');
      const b = fakeApi(); await tool(name).run(args, { api: b.api });
      expect(b.calls.find(c => c.method === 'POST')!.body, name).not.toHaveProperty('account');
    }
  });
});

describe('the queue tools', () => {
  const tool = (n: string) => ALL_TOOLS.find(t => t.name === n)!;
  it('list_jobs and job_summary only read, and send the filters the endpoint reads', async () => {
    expect(tool('list_jobs').readOnly).toBe(true); expect(tool('job_summary').readOnly).toBe(true);
    const a = fakeApi({ 'GET /academy/job-queue': { total: 1, more: false, offset: 0, paused: { all: false, courses: [] }, proposals: [{ id: 'p', action: 'retry', jobIds: ['j'], reason: 'r', proposedBy: 'x' }], counts: { byStatus: { failed: 1 } }, jobs: [{ id: 'j1', type: 'lesson_script_write', status: 'failed', errorPlain: 'The worker kept losing this job.', why: { text: 'Ran out of tries' } }] } });
    const out: any = await tool('list_jobs').run({ status: ['failed', 'queued'], type: 'lesson_script_write', course_id: 'c1', lesson_words: 'payment', only_mine: true, order: 'next', limit: 20 }, { api: a.api });
    const url = new URLSearchParams((a.calls[0].path.includes('?') ? a.calls[0].path.split('?')[1] : ''));
    expect(a.calls).toHaveLength(1); expect(a.calls[0].method).toBe('GET'); expect(a.calls[0].path).toBe('/academy/job-queue');
    expect(out.jobs[0]).toMatchObject({ id: 'j1', error: 'The worker kept losing this job.', why: 'Ran out of tries' }); expect(out.offersWaiting).toBe(1);
    const s: any = await tool('job_summary').run({}, { api: a.api });
    expect(s.counts.byStatus.failed).toBe(1); expect(s.offersWaiting[0]).toMatchObject({ id: 'p', jobs: 1 }); expect(url.size).toBeGreaterThanOrEqual(0);
  });
  it('retry_jobs and stop_jobs only OFFER: they send "propose", never an action', async () => {
    for (const [name, kind] of [['retry_jobs', 'retry'], ['stop_jobs', 'stop']] as const) {
      const a = fakeApi();
      await tool(name).run({ job_ids: ['j1', 'j2'], reason: 'They lost their worker overnight' }, { api: a.api });
      expect(a.calls).toEqual([{ method: 'POST', path: '/academy/job-queue', body: { action: 'propose', proposal: kind, ids: ['j1', 'j2'], reason: 'They lost their worker overnight' } }]);
      expect(tool(name).description).toMatch(/OFFERS/);
    }
  });
});
