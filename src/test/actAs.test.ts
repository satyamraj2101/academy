import { describe, it, expect } from 'vitest';
import { verifyAdminRequest, hasPermission } from '../../functions/api/admin/middleware';

// A tiny stand-in for D1: answers the three lookups the middleware makes.
function fakeDb(keyPermissions: string[], admins: Record<string, any>) {
  const ran: string[] = [];
  return {
    ran,
    prepare(sql: string) {
      return {
        bind(...args: unknown[]) {
          return {
            first: async () => {
              if (/FROM service_api_keys/.test(sql)) return { id: 'k1', label: 'connector', permissions: JSON.stringify(keyPermissions) };
              if (/FROM admin_users/.test(sql)) return admins[String(args[0]).toLowerCase()] ?? null;
              return null;
            },
            run: async () => { ran.push(sql); return {}; },
          };
        },
      };
    },
  } as any;
}

const request = (headers: Record<string, string>) => new Request('https://dev.example/api/admin/academy/courses', { headers: { Authorization: 'Bearer sk_secret', ...headers } });
const ADMINS = {
  'maya@example.com': { id: 'a1', email: 'maya@example.com', name: 'Maya', role: 'editor', permissions: '["academy"]', is_active: 1 },
  'sam@example.com': { id: 'a2', email: 'sam@example.com', name: 'Sam', role: 'viewer', permissions: '[]', is_active: 1 },
  'root@example.com': { id: 'a3', email: 'root@example.com', name: 'Root', role: 'superadmin', permissions: '[]', is_active: 1 },
};

describe('a connector key acting as the admin who signed in', () => {
  it('works as the service key it always was when no one is named', async () => {
    const r: any = await verifyAdminRequest(request({}), { DB: fakeDb(['academy', 'act_as'], ADMINS) });
    expect(r.context.admin.role).toBe('service');
    expect(r.context.admin.email).toBe('service-key:connector');
  });

  it('becomes that admin, with that admin\'s own role and permissions, when the key may act as someone', async () => {
    const r: any = await verifyAdminRequest(request({ 'X-Acting-As': 'Maya@Example.com' }), { DB: fakeDb(['academy', 'act_as'], ADMINS) });
    expect(r.context.admin.email).toBe('maya@example.com');
    expect(r.context.admin.role).toBe('editor');
    expect(hasPermission(r.context.admin, 'academy')).toBe(true);
    expect(hasPermission(r.context.admin, 'settings')).toBe(false);   // not widened to the key's powers
  });

  it('gives an admin without the academy permission no academy access, even through the connector', async () => {
    const r: any = await verifyAdminRequest(request({ 'X-Acting-As': 'sam@example.com' }), { DB: fakeDb(['academy', 'act_as'], ADMINS) });
    expect(hasPermission(r.context.admin, 'academy')).toBe(false);
  });

  it('refuses a key that was not given act_as, however it asks', async () => {
    const r: any = await verifyAdminRequest(request({ 'X-Acting-As': 'root@example.com' }), { DB: fakeDb(['academy'], ADMINS) });
    expect(r.error.status).toBe(403);
    expect(await r.error.text()).toContain('may not act as an admin');
  });

  it('refuses a person who is not an active admin', async () => {
    const r: any = await verifyAdminRequest(request({ 'X-Acting-As': 'nobody@example.com' }), { DB: fakeDb(['academy', 'act_as'], ADMINS) });
    expect(r.error.status).toBe(403);
  });

  it('does not change a key that is wrong', async () => {
    const db = { prepare: () => ({ bind: () => ({ first: async () => null, run: async () => ({}) }) }) } as any;
    const r: any = await verifyAdminRequest(request({ 'X-Acting-As': 'maya@example.com' }), { DB: db });
    expect(r.error.status).toBe(401);
  });
});
