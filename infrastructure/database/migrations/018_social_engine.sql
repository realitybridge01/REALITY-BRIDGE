BEGIN;
CREATE TABLE IF NOT EXISTS rb_social_relationships (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 requester_identity_id UUID NOT NULL REFERENCES rb_identities(id) ON DELETE RESTRICT,
 addressee_identity_id UUID NOT NULL REFERENCES rb_identities(id) ON DELETE RESTRICT,
 relationship_state TEXT NOT NULL DEFAULT 'pending' CHECK (relationship_state IN ('pending','accepted','blocked','rejected')),
 blocked_by_identity_id UUID REFERENCES rb_identities(id) ON DELETE RESTRICT,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 CHECK (requester_identity_id <> addressee_identity_id),
 CHECK ((relationship_state='blocked')=(blocked_by_identity_id IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS rb_social_relationship_pair_uq
 ON rb_social_relationships(LEAST(requester_identity_id,addressee_identity_id),GREATEST(requester_identity_id,addressee_identity_id));
CREATE INDEX IF NOT EXISTS rb_social_relationship_inbox_idx
 ON rb_social_relationships(addressee_identity_id,relationship_state,created_at DESC);
CREATE TABLE IF NOT EXISTS rb_social_profiles (
 identity_id UUID PRIMARY KEY REFERENCES rb_identities(id) ON DELETE RESTRICT,
 presence_visibility TEXT NOT NULL DEFAULT 'friends' CHECK(presence_visibility IN ('public','friends','private')),
 allow_friend_requests BOOLEAN NOT NULL DEFAULT true,
 allow_direct_messages TEXT NOT NULL DEFAULT 'friends' CHECK(allow_direct_messages IN ('everyone','friends','nobody')),
 updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS rb_social_groups (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 owner_identity_id UUID NOT NULL REFERENCES rb_identities(id) ON DELETE RESTRICT,
 group_name TEXT NOT NULL CHECK(char_length(trim(group_name)) BETWEEN 1 AND 80),
 description TEXT NOT NULL DEFAULT '' CHECK(char_length(description)<=500),
 visibility TEXT NOT NULL DEFAULT 'private' CHECK(visibility IN ('private','public')),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 archived_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS rb_social_group_members (
 group_id UUID NOT NULL REFERENCES rb_social_groups(id) ON DELETE RESTRICT,
 identity_id UUID NOT NULL REFERENCES rb_identities(id) ON DELETE RESTRICT,
 member_role TEXT NOT NULL DEFAULT 'member' CHECK(member_role IN ('owner','moderator','member')),
 joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 left_at TIMESTAMPTZ,
 PRIMARY KEY(group_id,identity_id),
 CHECK ((left_at IS NULL) OR member_role<>'owner')
);
CREATE INDEX IF NOT EXISTS rb_social_group_members_identity_idx
 ON rb_social_group_members(identity_id,group_id) WHERE left_at IS NULL;
CREATE TABLE IF NOT EXISTS rb_social_conversations (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 conversation_kind TEXT NOT NULL CHECK(conversation_kind IN ('direct','group')),
 group_id UUID REFERENCES rb_social_groups(id) ON DELETE RESTRICT,
 created_by_identity_id UUID NOT NULL REFERENCES rb_identities(id) ON DELETE RESTRICT,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 archived_at TIMESTAMPTZ,
 CHECK ((conversation_kind='group')=(group_id IS NOT NULL))
);
CREATE TABLE IF NOT EXISTS rb_social_conversation_members (
 conversation_id UUID NOT NULL REFERENCES rb_social_conversations(id) ON DELETE RESTRICT,
 identity_id UUID NOT NULL REFERENCES rb_identities(id) ON DELETE RESTRICT,
 joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 left_at TIMESTAMPTZ,
 last_read_at TIMESTAMPTZ,
 PRIMARY KEY(conversation_id,identity_id)
);
CREATE INDEX IF NOT EXISTS rb_social_conversation_members_identity_idx
 ON rb_social_conversation_members(identity_id,conversation_id) WHERE left_at IS NULL;
CREATE TABLE IF NOT EXISTS rb_social_messages (
 id BIGSERIAL PRIMARY KEY,
 conversation_id UUID NOT NULL REFERENCES rb_social_conversations(id) ON DELETE RESTRICT,
 sender_identity_id UUID NOT NULL REFERENCES rb_identities(id) ON DELETE RESTRICT,
 message_body TEXT NOT NULL CHECK(char_length(trim(message_body)) BETWEEN 1 AND 4000),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 edited_at TIMESTAMPTZ,
 deleted_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS rb_social_messages_conversation_cursor_idx
 ON rb_social_messages(conversation_id,id DESC);
COMMENT ON TABLE rb_social_relationships IS 'Identity-to-identity social graph; blocks override accepted or pending relationships.';
COMMENT ON TABLE rb_social_messages IS 'Durable social messages; membership is required for reads and writes.';
COMMIT;