-- RB-04.27: persist authoritative world-space hand support anchors across contacts and reconnects.
ALTER TABLE rb_spatial_body_states
  ADD COLUMN IF NOT EXISTS support_anchors jsonb;

ALTER TABLE rb_spatial_body_states
  DROP CONSTRAINT IF EXISTS rb_spatial_body_states_support_anchors_object_check;

ALTER TABLE rb_spatial_body_states
  ADD CONSTRAINT rb_spatial_body_states_support_anchors_object_check
  CHECK (support_anchors IS NULL OR jsonb_typeof(support_anchors) = 'object');
