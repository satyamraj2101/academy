// The asset library and the assignment and quiz templates belong to one admin (a row in admin_users). A person signed in through Cloudflare Access
// is that admin. A service key (the MCP server, the video runner) has no admin row of its own, so its writes broke the foreign key and its reads
// found nothing. A service key therefore works in the library of the studio's main admin: the oldest active superadmin.
export async function libraryOwnerId(db: D1Database, admin: { id: string; role?: string }): Promise<string> {
  if (admin.role !== 'service') return admin.id;
  const row = await db.prepare("SELECT id FROM admin_users WHERE role = 'superadmin' AND COALESCE(is_active, 1) = 1 ORDER BY created_at LIMIT 1").first() as { id: string } | null;
  if (!row) throw new Error('There is no superadmin whose library a service key could use.');
  return row.id;
}
