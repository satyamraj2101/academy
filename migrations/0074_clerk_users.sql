-- Students sign in with Clerk (Prod Readiness PR-13). A Clerk account is linked to one academy_users row, so every enrolment, progress row,
-- wallet credit and referral that points at academy_users.id keeps working. NULL for accounts that never signed in with Clerk.
-- SQLite allows many NULLs in a UNIQUE index, so old password accounts do not clash.
ALTER TABLE academy_users ADD COLUMN clerk_user_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_academy_users_clerk_user_id ON academy_users(clerk_user_id);
