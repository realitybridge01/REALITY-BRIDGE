-- RB-04.6: persistent balance and fall state for virtual avatar bodies.
CREATE TABLE IF NOT EXISTS rb_spatial_body_states (
  membership_id uuid PRIMARY KEY REFERENCES rb_world_memberships(id) ON DELETE CASCADE,
  balance numeric(5,4) NOT NULL DEFAULT 1 CHECK (balance >= 0 AND balance <= 1),
  body_state text NOT NULL DEFAULT 'standing'
    CHECK (body_state IN ('standing','staggering','fallen','recovering')),
  impulse_x numeric(10,6) NOT NULL DEFAULT 0,
  impulse_y numeric(10,6) NOT NULL DEFAULT 0,
  state_until timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rb_spatial_body_states_recovery_idx
  ON rb_spatial_body_states(state_until)
  WHERE body_state <> 'standing';
