-- Free preview lessons can be opened without an account, so opening one is rate limited per visitor address. Only a one-way hash of the address is kept, and rows are cleaned
-- as they age. Safe to run twice.
CREATE TABLE IF NOT EXISTS academy_preview_hits (
  visitor TEXT NOT NULL,                     -- one-way hash of the visitor's address
  hour TEXT NOT NULL,                        -- the hour the opens were made, e.g. 2026-12-16T09
  opens INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (visitor, hour)
);
