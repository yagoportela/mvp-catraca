CREATE TABLE users (
  id text PRIMARY KEY,
  name text NOT NULL,
  email text NOT NULL,
  password_hash text NOT NULL,
  role text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT users_name_len_chk
    CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  CONSTRAINT users_email_not_blank_chk
    CHECK (char_length(btrim(email)) > 0),
  CONSTRAINT users_role_chk
    CHECK (role IN ('organizer', 'participant'))
);

CREATE UNIQUE INDEX users_email_lower_uq ON users (lower(email));

CREATE TABLE sessions (
  token_hash text PRIMARY KEY,
  user_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,

  CONSTRAINT sessions_user_fk
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE INDEX sessions_user_idx ON sessions (user_id);
CREATE INDEX sessions_expires_idx ON sessions (expires_at);

CREATE TABLE partner_api_keys (
  id text PRIMARY KEY,
  label text NOT NULL,
  key_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT partner_api_keys_label_uq UNIQUE (label),
  CONSTRAINT partner_api_keys_key_hash_uq UNIQUE (key_hash),
  CONSTRAINT partner_api_keys_label_not_blank_chk
    CHECK (char_length(btrim(label)) > 0)
);

CREATE TABLE events (
  id text PRIMARY KEY,
  organizer_id text NOT NULL,
  name text NOT NULL,
  starts_at timestamptz NOT NULL,
  venue text NOT NULL,
  capacity integer NOT NULL,
  price_cents integer NOT NULL,
  status text NOT NULL DEFAULT 'draft',
  cancelled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT events_organizer_fk
    FOREIGN KEY (organizer_id) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT events_capacity_positive_chk CHECK (capacity >= 1),
  CONSTRAINT events_price_positive_chk CHECK (price_cents > 0),
  CONSTRAINT events_status_chk
    CHECK (status IN ('draft', 'published', 'cancelled')),
  CONSTRAINT events_name_not_blank_chk
    CHECK (char_length(btrim(name)) BETWEEN 1 AND 200),
  CONSTRAINT events_venue_not_blank_chk
    CHECK (char_length(btrim(venue)) BETWEEN 1 AND 200)
);

CREATE INDEX events_organizer_idx ON events (organizer_id);
CREATE INDEX events_status_idx ON events (status);
CREATE INDEX events_starts_at_idx ON events (starts_at);

CREATE TABLE tickets (
  id text PRIMARY KEY,
  event_id text NOT NULL,
  user_id text,
  buyer_email text,
  code text NOT NULL,
  status text NOT NULL,
  price_paid_cents integer NOT NULL,
  checked_in_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT tickets_event_fk
    FOREIGN KEY (event_id) REFERENCES events (id) ON DELETE RESTRICT,
  CONSTRAINT tickets_user_fk
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT tickets_status_chk
    CHECK (status IN ('pending', 'confirmed', 'declined', 'cancelled', 'refunded')),
  CONSTRAINT tickets_price_positive_chk CHECK (price_paid_cents > 0),
  CONSTRAINT tickets_buyer_identity_chk
    CHECK (user_id IS NOT NULL OR buyer_email IS NOT NULL),
  CONSTRAINT tickets_code_uq UNIQUE (code),
  CONSTRAINT tickets_code_not_blank_chk
    CHECK (char_length(btrim(code)) > 0)
);

CREATE INDEX tickets_event_status_idx ON tickets (event_id, status);
CREATE INDEX tickets_user_idx ON tickets (user_id);
CREATE INDEX tickets_checked_in_idx ON tickets (checked_in_at);
