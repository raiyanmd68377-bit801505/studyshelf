-- Link provider identities to internal StudyShelf users.
-- Existing Google users are mapped so their saved conversations remain available.
CREATE TABLE IF NOT EXISTS auth_identities (
  provider TEXT NOT NULL CHECK (provider IN ('google', 'apple', 'x')),
  provider_subject TEXT NOT NULL,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (provider, provider_subject),
  UNIQUE (provider, user_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

INSERT OR IGNORE INTO auth_identities (provider, provider_subject, user_id, created_at)
SELECT 'google', google_sub, id, unixepoch()
FROM users
WHERE google_sub IS NOT NULL AND google_sub <> '';
