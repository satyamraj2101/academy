// /llms.txt: a plain summary of the Academy for AI assistants and answer engines (https://llmstxt.org), with every published course.
import { SITE, PUBLIC_PAGES, courseUrl, oneLine, publicCourses, textResponse, type PublicCourse } from './_site';

interface Env { DB?: D1Database }

export function llmsTxt(courses: PublicCourse[]) {
  const lines = [
    '# SpotCLM Academy',
    '',
    '> SpotCLM Academy teaches contract lifecycle management (CLM): how contracts are drafted, negotiated, approved, signed, stored, tracked and renewed, and how to run the CLM platforms that automate that work, such as Ironclad, Icertis, Sirion and Leah (ContractPodAI). Courses are online, with video lessons, quizzes, graded assignments and certificates anyone can verify.',
    '',
    `The Academy is run by SpotCLM (https://www.spotclm.com), a CLM implementation and consulting firm. Courses are written for legal, procurement, sales operations and IT teams, and for people moving into CLM administrator or legal operations roles. Everything below is at ${SITE}.`,
    '',
    '## Pages',
    '',
    ...PUBLIC_PAGES.map(p => `- [${p.title}](${SITE}${p.path}): ${p.about}`),
    '',
    '## Courses',
    '',
  ];
  if (courses.length === 0) lines.push(`- The course list is at ${SITE}/courses.`);
  for (const c of courses) {
    const facts = [c.level, c.duration].filter(Boolean).join(', ');
    const about = oneLine(c.subtitle || c.description);
    lines.push(`- [${oneLine(c.title, 120)}](${courseUrl(c.id)})${about ? `: ${about}` : ''}${facts ? ` (${facts})` : ''}`);
  }
  lines.push(
    '',
    '## Certificates',
    '',
    `- Each certificate carries a code. Anyone can check that it is genuine at ${SITE}/certifications#verify.`,
    '',
    '## Contact',
    '',
    `- Questions about courses or team training: ${SITE}/help#contact`,
    '',
  );
  return lines.join('\n');
}

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) =>
  textResponse(llmsTxt(await publicCourses(env.DB)), 'text/plain', request.url);
