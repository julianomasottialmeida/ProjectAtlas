CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY,
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS projects (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES users,
  name text NOT NULL,
  graph jsonb NOT NULL,
  revision integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS project_versions (
  project_id uuid NOT NULL REFERENCES projects ON DELETE CASCADE,
  revision integer NOT NULL,
  actor_id uuid NOT NULL REFERENCES users,
  graph jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, revision)
);
CREATE TABLE IF NOT EXISTS project_attachments (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects ON DELETE CASCADE,
  card_id uuid NOT NULL,
  name text NOT NULL,
  bytes bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS project_attachments_card ON project_attachments(project_id, card_id);
CREATE TABLE IF NOT EXISTS project_github_sync (
  project_id uuid PRIMARY KEY REFERENCES projects ON DELETE CASCADE,
  repository text NOT NULL UNIQUE,
  interval_minutes integer NOT NULL CHECK (interval_minutes >= 0),
  remote_sha text,
  synced_digest text,
  status text NOT NULL DEFAULT 'pending',
  synced_revision integer,
  next_run timestamptz NOT NULL DEFAULT now()
);
