import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkSplit, variantOf, contents } from '../../scripts/lib/targets.mjs';
import { studioAddresses, scanSchoolBundle } from '../../scripts/lib/schoolBundle.mjs';
import { checkMigrations, migrationsFor, migrationFiles } from '../../scripts/lib/migrations.mjs';
import { cleanSettings } from '../../functions/api/admin/academy/courses.school';

describe('the studio and school builds', () => {
  const split = checkSplit();

  it('classifies every function file and keeps the school clear of studio code', () => {
    expect(split.problems).toEqual([]);
  });

  it('leaves the authoring and AI engine out of the school build', () => {
    const school: Map<string, string> = split.built.school;
    for (const studioOnly of [
      'functions/api/admin/academy/ai-engine.ts', 'functions/api/admin/academy/ai-jobs.ts', 'functions/api/admin/academy/_keyVault.ts',
      'functions/api/admin/academy/discovery.ts', 'functions/api/admin/academy/video-drafts.ts', 'functions/api/admin/academy/lessons.ts',
      'functions/api/admin/academy/gemini-generate.ts', 'functions/api/academy/instructor/courses.ts',
    ]) expect(school.has(studioOnly), studioOnly).toBe(false);
  });

  it('keeps what running the school needs, and gives the studio everything', () => {
    const school: Map<string, string> = split.built.school;
    const studio: Map<string, string> = split.built.studio;
    for (const shared of [
      'functions/api/admin/academy/grading.ts', 'functions/api/admin/academy/certificates.ts', 'functions/api/admin/academy/coupons.ts',
      'functions/api/admin/academy/students.ts', 'functions/api/academy/ai/ask.ts', 'functions/api/academy/feedback.ts', 'functions/api/admin/dashboard.ts',
    ]) { expect(school.has(shared), shared).toBe(true); expect(studio.has(shared), shared).toBe(true); }
    expect(studio.has('functions/api/admin/academy/ai-engine.ts')).toBe(true);
  });

  it('answers the courses address with a different file in each build', () => {
    expect(split.built.studio.get('functions/api/admin/academy/courses.ts')).toBe('functions/api/admin/academy/courses.ts');
    expect(split.built.school.get('functions/api/admin/academy/courses.ts')).toBe('functions/api/admin/academy/courses.school.ts');
    // the school's own file is not served under its own name in either build
    expect([...split.built.school.keys()].some(k => k.includes('.school.'))).toBe(false);
    expect([...split.built.studio.keys()].some(k => k.includes('.school.'))).toBe(false);
  });

  it('knows which addresses only the studio answers', () => {
    const studio = studioAddresses() as string[];
    expect(studio).toContain('academy/ai-engine');
    expect(studio).toContain('academy/discovery');
    expect(studio).not.toContain('academy/courses'); // the school answers it too
    expect(studio).not.toContain('academy/grading');
  });

  it('reads a variant file name', () => {
    expect(variantOf('functions/a/b.school.ts')).toEqual({ base: 'functions/a/b.ts', target: 'school' });
    expect(variantOf('functions/a/b.ts')).toBeNull();
  });
});

describe('the school admin screens only call endpoints the school has', () => {
  const pages = ['GradingDeskPage', 'CertificatesPage', 'UserManagementPage', 'PartnersPage', 'CouponsPage', 'NotificationsPage', 'ReferralProgramPage', 'SchoolCoursesPage'];
  const studioOnly = new Set<string>(studioAddresses());
  for (const page of pages) {
    it(`${page} stays within the school's endpoints`, () => {
      const text = fs.readFileSync(path.join(process.cwd(), 'src/admin/pages/academy', `${page}.tsx`), 'utf8');
      const used = [...text.matchAll(/['"`]\/(academy\/[a-z][a-z0-9-]*)/g)].map(m => m[1]);
      for (const address of used) expect(studioOnly.has(address), `${page} calls ${address}`).toBe(false);
    });
  }
});

describe('the checker catches a split that leaks', () => {
  const make = (files: Record<string, string>, rules: object[]) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'split-'));
    fs.mkdirSync(path.join(dir, 'deploy'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'deploy', 'targets.json'), JSON.stringify({ rules }));
    for (const [f, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
      fs.writeFileSync(path.join(dir, f), text);
    }
    return dir;
  };
  const rules = [{ match: 'functions/studio/**', target: 'studio' }, { match: 'functions/shared/**', target: 'both' }];

  it('fails when a shared file imports a studio file, even through another shared file', () => {
    const dir = make({
      'functions/shared/a.ts': "import { b } from './b';\nexport const a = b;",
      'functions/shared/b.ts': "import { s } from '../studio/s';\nexport const b = s;",
      'functions/studio/s.ts': 'export const s = 1;',
    }, rules);
    const { problems } = checkSplit(dir);
    expect(problems.join('\n')).toContain('school: functions/shared/b.ts imports functions/studio/s.ts');
    expect(problems.join('\n')).not.toContain('studio:');
  });

  it('fails when a file has no rule, and when a variant has nothing to replace', () => {
    const dir = make({ 'functions/other/x.ts': 'export {}', 'functions/shared/y.school.ts': 'export {}' }, rules);
    const { problems } = checkSplit(dir);
    expect(problems.join('\n')).toContain('no rule covers functions/other/x.ts');
    expect(problems.join('\n')).toContain('functions/shared/y.ts, which does not exist');
  });

  it('ships the outside files a build imports, and keeps the video engine out of the school', () => {
    const dir = make({
      'functions/studio/agent.ts': "import { read } from '../../oracle-runner/read.mjs';\nexport const a = read;",
      'functions/shared/api.ts': "import { shape } from '../../oracle-runner/shape.mjs';\nexport const b = shape;",
      'oracle-runner/read.mjs': "import { shape } from './shape.mjs';\nexport const read = shape;",
      'oracle-runner/shape.mjs': 'export const shape = 1;',
    }, rules);
    const { outside, problems } = checkSplit(dir);
    expect(outside.studio.files).toEqual(['oracle-runner/read.mjs', 'oracle-runner/shape.mjs']);   // the file and what that file imports in turn
    expect(problems.join('\n')).toContain('school: carries');                       // the school's shared file reaches the runner: not allowed
  });

  it('says so when an outside import points at nothing', () => {
    const dir = make({ 'functions/studio/agent.ts': "import { x } from '../../runner/gone.mjs';\nexport const a = x;" }, rules);
    expect(checkSplit(dir).problems.join('\n')).toContain("studio: functions/studio/agent.ts imports runner/gone.mjs, which does not exist");
  });

  it('accepts a school variant that stands in for a studio-only file', () => {
    const dir = make({ 'functions/studio/c.ts': "import { s } from './s';\nexport const c = s;", 'functions/studio/s.ts': 'export const s = 1;', 'functions/studio/c.school.ts': 'export const c = 2;' }, rules);
    const { problems, built } = checkSplit(dir);
    expect(problems).toEqual([]);
    expect([...contents('school', {}, []).keys()]).toEqual([]);
    expect(built.school.get('functions/studio/c.ts')).toBe('functions/studio/c.school.ts');
    expect(built.school.has('functions/studio/s.ts')).toBe(false);
  });
});

describe('school course settings', () => {
  it('accepts price, live state and the certificate switch, and nothing else', () => {
    const r = cleanSettings({ id: 'c1', price_usd: 150000, status: 'published', has_certification: true, certification_name: ' CLM Basics ', title: 'Hacked', description: 'x' });
    expect(r).toEqual({ ok: true, id: 'c1', set: { price_usd: 150000, status: 'published', has_certification: 1, certification_name: 'CLM Basics' } });
  });

  it('refuses a bad price, a bad status, a missing id and an empty change', () => {
    expect(cleanSettings({ id: 'c1', price_usd: -1 })).toMatchObject({ ok: false });
    expect(cleanSettings({ id: 'c1', price_usd: 12.5 })).toMatchObject({ ok: false });
    expect(cleanSettings({ id: 'c1', status: 'archived' })).toMatchObject({ ok: false });
    expect(cleanSettings({ price_usd: 100 })).toMatchObject({ ok: false, error: 'Missing course id' });
    expect(cleanSettings({ id: 'c1', title: 'only text' })).toMatchObject({ ok: false, error: 'Nothing to change' });
  });

  it('clears the certificate name when the switch is off', () => {
    expect(cleanSettings({ id: 'c1', has_certification: false, certification_name: '' })).toEqual({ ok: true, id: 'c1', set: { has_certification: 0, certification_name: null } });
  });
});

describe('the school bundle scan', () => {
  const bundle = (js: string) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-'));
    fs.writeFileSync(path.join(dir, 'app.js'), js);
    return dir;
  };

  it('finds a studio endpoint address in a bundle', () => {
    const problems = scanSchoolBundle(bundle('const a=()=>adminFetch("/academy/ai-engine",{method:"POST"});')) as string[];
    expect(problems.join(' ')).toContain('/academy/ai-engine');
  });

  it('finds a studio secret name, and leaves a clean bundle alone', () => {
    expect((scanSchoolBundle(bundle('const k="KEYVAULT_MASTER_KEY"')) as string[]).length).toBeGreaterThan(0);
    expect(scanSchoolBundle(bundle('fetch("/api/admin/academy/grading");fetch("/academy/courses?x=1")'))).toEqual([]);
  });
});

describe('database migrations for the two builds', () => {
  it('lists real files and keeps school code off studio-only tables', () => {
    expect(checkMigrations().problems).toEqual([]);
  });

  it('gives the studio every migration and the school the shared ones', () => {
    const all = migrationFiles() as string[];
    expect(migrationsFor('studio')).toEqual(all);
    const school = migrationsFor('school') as string[];
    expect(school).toContain('0003_academy_schema.sql');
    expect(school).toContain('0037_video_workflow.sql'); // mixed: applied in both
    for (const f of ['0030_ai_jobs.sql', '0041_ai_key_vault.sql', '0038_course_discovery.sql']) expect(school).not.toContain(f);
  });

  it('knows the studio-only tables', () => {
    const { studioTables } = checkMigrations();
    expect(studioTables).toContain('academy_ai_keys');
    expect(studioTables).toContain('academy_discovery');
    expect(studioTables).not.toContain('academy_content_feedback');
  });
});
