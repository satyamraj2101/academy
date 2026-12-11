import type { OAuthHelpers } from '@cloudflare/workers-oauth-provider';

/** Settings and secrets of the connector. Secrets are set with `wrangler secret put`, never written in a file. */
export interface Env {
  OAUTH_KV: KVNamespace;
  OAUTH_PROVIDER: OAuthHelpers;
  /** studio admin API, for example https://spotclm-academy.pages.dev/api/admin */
  ACADEMY_ADMIN_BASE_URL: string;
  /** a service key that was given the act_as permission: it may act as the admin who signed in, and as no one else */
  GATEWAY_SERVICE_KEY: string;
  /** the Cloudflare Access service token that lets this Worker reach the studio site */
  CF_ACCESS_CLIENT_ID: string;
  CF_ACCESS_CLIENT_SECRET: string;
  /** the Access for SaaS (OIDC) application that signs people in: its client and the three addresses it shows */
  ACCESS_CLIENT_ID: string;
  ACCESS_CLIENT_SECRET: string;
  ACCESS_AUTHORIZATION_URL: string;
  ACCESS_TOKEN_URL: string;
  ACCESS_JWKS_URL: string;
}

/** What is kept with a sign-in: who it is. Encrypted by the library and handed to the connector on every call. */
export interface Props extends Record<string, unknown> { email: string; name?: string }
