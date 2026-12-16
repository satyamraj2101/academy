-- Modal workspaces added on the AI Engine page. The wake token and the optional deploy token are kept encrypted (AES-256-GCM under the site's KEYVAULT_MASTER_KEY,
-- bound to the workspace name), exactly like the AI keys in academy_ai_keys. The wake address is not a secret. Safe to run twice.
CREATE TABLE IF NOT EXISTS academy_modal_workspaces (
  name TEXT PRIMARY KEY,                    -- the first part of the wake address, e.g. satyamraj620
  address TEXT NOT NULL DEFAULT '',         -- https://<name>--academy-video-web.modal.run (empty for a workspace whose address is a site setting)
  ciphertext TEXT NOT NULL,                 -- JSON { MODAL_JOBS_TOKEN?, MODAL_TOKEN_ID?, MODAL_TOKEN_SECRET? }, encrypted
  iv TEXT NOT NULL,
  jobs_last4 TEXT NOT NULL DEFAULT '',      -- last four characters of the wake token, to tell which one is stored
  has_deploy_token INTEGER NOT NULL DEFAULT 0,
  added_by TEXT,
  added_at TEXT NOT NULL,
  replaced_at TEXT
);
