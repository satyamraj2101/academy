// /robots.txt. On academy.spotclm.com: public pages open to every search and AI crawler, signed-in areas closed.
// On any other host (dev site, previews): everything closed, so the dev copy never competes with the real site.
import { SITE, isIndexableHost, textResponse } from './_site';

// Named so the intent is plain: these answer engines are welcome. They follow the same rules as everyone else.
const AI_AND_SEARCH_AGENTS = [
  'Googlebot', 'Bingbot', 'Google-Extended', 'GPTBot', 'OAI-SearchBot', 'ChatGPT-User',
  'ClaudeBot', 'Claude-SearchBot', 'Claude-User', 'PerplexityBot', 'Perplexity-User',
  'Applebot', 'Applebot-Extended', 'DuckAssistBot', 'Amazonbot', 'meta-externalagent', 'cohere-ai',
];

// Signed-in or transactional pages: nothing for a search result, and crawling them only finds sign-in redirects.
const PRIVATE_PATHS = [
  '/admin/', '/api/', '/dashboard', '/settings', '/wallet', '/checkout/', '/course-player/', '/quiz-player/',
  '/leaderboard', '/peer-reviews', '/instructor', '/practice/', '/login', '/signup', '/reset-password', '/cdn-cgi/',
];

export function robotsTxt(indexable: boolean) {
  if (!indexable) return 'User-agent: *\nDisallow: /\n';
  const rules = ['Allow: /', ...PRIVATE_PATHS.map(p => `Disallow: ${p}`), 'Disallow: /*/review$'];
  return [
    '# SpotCLM Academy: courses on contract lifecycle management.',
    '# Search engines and AI answer engines are welcome on every public page.',
    '',
    ...['*', ...AI_AND_SEARCH_AGENTS].map(a => `User-agent: ${a}`),
    ...rules,
    '',
    'User-agent: MJ12bot',
    'User-agent: DotBot',
    'Disallow: /',
    '',
    `Sitemap: ${SITE}/sitemap.xml`,
    '',
  ].join('\n');
}

export const onRequestGet: PagesFunction = async ({ request }) =>
  textResponse(robotsTxt(isIndexableHost(request.url)), 'text/plain', request.url);
