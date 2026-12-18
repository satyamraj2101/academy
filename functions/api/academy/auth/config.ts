// GET /api/academy/auth/config: tells the page how students sign in on this deployment. The publishable key is public by design
// (Clerk puts it in every page that uses it); serving it here at run time lets one build use the dev Clerk app on dev and the
// separate prod Clerk app on prod, with nothing baked into the code.
import { Env, CORS_HEADERS, corsOptionsResponse } from './middleware';
import { clerkEnabled, frontendApiFromKey } from './_clerk';

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

export const onRequestGet: PagesFunction<Env> = async ({ env }) => {
  const on = clerkEnabled(env);
  const body = on
    ? { provider: 'clerk', clerkPublishableKey: env.CLERK_PUBLISHABLE_KEY!.trim(), clerkFrontendApi: frontendApiFromKey(env.CLERK_PUBLISHABLE_KEY) }
    : { provider: 'password' };
  return new Response(JSON.stringify(body), { status: 200, headers: { ...CORS_HEADERS, 'Cache-Control': 'public, max-age=60' } });
};
