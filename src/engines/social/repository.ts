import type {QueryResultRow} from "pg";
import {getDatabasePool} from "../../system/database.js";
import {appendAuditEventInTransaction} from "../audit/repository.js";

export async function getSocialProfile(identityId:string){
 const q=await getDatabasePool().query("SELECT presence_visibility,allow_friend_requests,allow_direct_messages FROM rb_social_profiles WHERE identity_id=$1",[identityId]);
 return q.rows[0]??{presence_visibility:"friends",allow_friend_requests:true,allow_direct_messages:"friends"};
}
export async function updateSocialProfile(identityId:string,input:{presenceVisibility:"public"|"friends"|"private";allowFriendRequests:boolean;allowDirectMessages:"everyone"|"friends"|"nobody"}){
 const q=await getDatabasePool().query(`INSERT INTO rb_social_profiles(identity_id,presence_visibility,allow_friend_requests,allow_direct_messages)
 VALUES($1,$2,$3,$4) ON CONFLICT(identity_id) DO UPDATE SET presence_visibility=EXCLUDED.presence_visibility,
 allow_friend_requests=EXCLUDED.allow_friend_requests,allow_direct_messages=EXCLUDED.allow_direct_messages,updated_at=now()
 RETURNING presence_visibility,allow_friend_requests,allow_direct_messages`,[identityId,input.presenceVisibility,input.allowFriendRequests,input.allowDirectMessages]);
 return q.rows[0];
}
export async function listSocialRelationships(identityId:string){
 const q=await getDatabasePool().query(`SELECT id,requester_identity_id,addressee_identity_id,relationship_state,blocked_by_identity_id,created_at,updated_at
 FROM rb_social_relationships WHERE requester_identity_id=$1 OR addressee_identity_id=$1 ORDER BY updated_at DESC LIMIT 500`,[identityId]);
 return q.rows;
}
export async function requestSocialRelationship(actorId:string,targetId:string){
 if(actorId===targetId)throw new Error("self_relationship_not_allowed");
 const db=await getDatabasePool().connect();try{await db.query("BEGIN");
 const target=await db.query(`SELECT i.id,COALESCE(p.allow_friend_requests,true) allow_friend_requests
 FROM rb_identities i LEFT JOIN rb_social_profiles p ON p.identity_id=i.id
 WHERE i.id=$1 AND i.status='active' FOR SHARE OF i`,[targetId]);
 if(!target.rows[0])throw new Error("target_identity_not_found");
 if(!target.rows[0].allow_friend_requests)throw new Error("friend_requests_disabled");
 const pair=await db.query(`SELECT * FROM rb_social_relationships
 WHERE LEAST(requester_identity_id,addressee_identity_id)=LEAST($1::uuid,$2::uuid)
 AND GREATEST(requester_identity_id,addressee_identity_id)=GREATEST($1::uuid,$2::uuid) FOR UPDATE`,[actorId,targetId]);
 let row=pair.rows[0];
 if(row?.relationship_state==="blocked")throw new Error("relationship_blocked");
 if(row?.relationship_state==="accepted")throw new Error("already_connected");
 if(row?.relationship_state==="pending"){
  if(row.addressee_identity_id===actorId){
   const accepted=await db.query(`UPDATE rb_social_relationships SET relationship_state='accepted',updated_at=now()
    WHERE id=$1 RETURNING *`,[row.id]);row=accepted.rows[0];
   await appendAuditEventInTransaction(db,{actorIdentityId:actorId,subjectIdentityId:targetId,eventType:"social.relationship.accepted",outcome:"success",source:"social-engine",metadata:{relationshipId:row.id}});
  }else throw new Error("relationship_request_pending");
 }else if(row?.relationship_state==="rejected"){
  const reopened=await db.query(`UPDATE rb_social_relationships SET requester_identity_id=$2,addressee_identity_id=$3,
   relationship_state='pending',blocked_by_identity_id=NULL,updated_at=now() WHERE id=$1 RETURNING *`,[row.id,actorId,targetId]);
  row=reopened.rows[0];
  await appendAuditEventInTransaction(db,{actorIdentityId:actorId,subjectIdentityId:targetId,eventType:"social.relationship.requested",outcome:"success",source:"social-engine",metadata:{relationshipId:row.id}});
 }else{
  const inserted=await db.query(`INSERT INTO rb_social_relationships(requester_identity_id,addressee_identity_id)
   VALUES($1,$2) RETURNING *`,[actorId,targetId]);row=inserted.rows[0];
  await appendAuditEventInTransaction(db,{actorIdentityId:actorId,subjectIdentityId:targetId,eventType:"social.relationship.requested",outcome:"success",source:"social-engine",metadata:{relationshipId:row.id}});
 }
 await db.query("COMMIT");return row;
 }catch(e){try{await db.query("ROLLBACK");}catch{}throw e;}finally{db.release();}
}
export async function respondSocialRelationship(actorId:string,relationshipId:string,action:"accept"|"reject"|"block"|"unblock"){
 const db=await getDatabasePool().connect();try{await db.query("BEGIN");
 const q=await db.query("SELECT * FROM rb_social_relationships WHERE id=$1 AND (requester_identity_id=$2 OR addressee_identity_id=$2) FOR UPDATE",[relationshipId,actorId]);
 const row=q.rows[0];if(!row)throw new Error("relationship_not_found");
 let next:string;
 if(action==="accept"||action==="reject"){
  if(row.addressee_identity_id!==actorId||row.relationship_state!=="pending")throw new Error("relationship_action_forbidden");
  next=action==="accept"?"accepted":"rejected";
 }else if(action==="block"){
  next="blocked";
 }else{
  if(row.relationship_state!=="blocked"||row.blocked_by_identity_id!==actorId)throw new Error("relationship_action_forbidden");
  next="rejected";
 }
 const updated=await db.query(`UPDATE rb_social_relationships SET relationship_state=$2,
 blocked_by_identity_id=CASE WHEN $2='blocked' THEN $3::uuid ELSE NULL END,updated_at=now()
 WHERE id=$1 RETURNING *`,[relationshipId,next,actorId]);
 await appendAuditEventInTransaction(db,{actorIdentityId:actorId,subjectIdentityId:actorId===row.requester_identity_id?row.addressee_identity_id:row.requester_identity_id,
 eventType:"social.relationship."+action,outcome:"success",source:"social-engine",metadata:{relationshipId}});
 await db.query("COMMIT");return updated.rows[0];
 }catch(e){try{await db.query("ROLLBACK");}catch{}throw e;}finally{db.release();}
}
export async function createSocialGroup(ownerId:string,input:{name:string;description:string;visibility:"private"|"public"}){
 const db=await getDatabasePool().connect();try{await db.query("BEGIN");
 const q=await db.query(`INSERT INTO rb_social_groups(owner_identity_id,group_name,description,visibility) VALUES($1,$2,$3,$4) RETURNING *`,
 [ownerId,input.name,input.description,input.visibility]);
 const group=q.rows[0];await db.query("INSERT INTO rb_social_group_members(group_id,identity_id,member_role) VALUES($1,$2,'owner')",[group.id,ownerId]);
 const conversation=await db.query("INSERT INTO rb_social_conversations(conversation_kind,group_id,created_by_identity_id) VALUES('group',$1,$2) RETURNING id",[group.id,ownerId]);
 await db.query("INSERT INTO rb_social_conversation_members(conversation_id,identity_id) VALUES($1,$2)",[conversation.rows[0].id,ownerId]);
 await appendAuditEventInTransaction(db,{actorIdentityId:ownerId,subjectIdentityId:ownerId,eventType:"social.group.created",outcome:"success",source:"social-engine",metadata:{groupId:group.id}});
 await db.query("COMMIT");return group;
 }catch(e){try{await db.query("ROLLBACK");}catch{}throw e;}finally{db.release();}
}
export async function listSocialGroups(identityId:string){
 const q=await getDatabasePool().query(`SELECT g.id,g.group_name,g.description,g.visibility,g.owner_identity_id,g.created_at,
 (SELECT count(*)::int FROM rb_social_group_members m WHERE m.group_id=g.id AND m.left_at IS NULL) member_count
 FROM rb_social_groups g WHERE g.archived_at IS NULL AND (g.visibility='public' OR EXISTS(
 SELECT 1 FROM rb_social_group_members m WHERE m.group_id=g.id AND m.identity_id=$1 AND m.left_at IS NULL))
 ORDER BY g.created_at DESC LIMIT 200`,[identityId]);return q.rows;
}
export async function joinSocialGroup(identityId:string,groupId:string){
 const db=await getDatabasePool().connect();try{await db.query("BEGIN");
 const group=await db.query("SELECT id,visibility FROM rb_social_groups WHERE id=$1 AND archived_at IS NULL FOR SHARE",[groupId]);
 if(!group.rows[0])throw new Error("group_not_found");
 if(group.rows[0].visibility!=="public")throw new Error("private_group_invitation_required");
 await db.query(`INSERT INTO rb_social_group_members(group_id,identity_id,member_role,left_at)
 VALUES($1,$2,'member',NULL) ON CONFLICT(group_id,identity_id) DO UPDATE SET left_at=NULL,joined_at=now()
 WHERE rb_social_group_members.left_at IS NOT NULL`,[groupId,identityId]);
 await db.query(`INSERT INTO rb_social_conversation_members(conversation_id,identity_id)
 SELECT id,$2 FROM rb_social_conversations WHERE group_id=$1 AND archived_at IS NULL
 ON CONFLICT(conversation_id,identity_id) DO UPDATE SET left_at=NULL,joined_at=now()
 WHERE rb_social_conversation_members.left_at IS NOT NULL`,[groupId,identityId]);
 await appendAuditEventInTransaction(db,{actorIdentityId:identityId,subjectIdentityId:identityId,eventType:"social.group.joined",outcome:"success",source:"social-engine",metadata:{groupId}});
 await db.query("COMMIT");return true;
 }catch(e){try{await db.query("ROLLBACK");}catch{}throw e;}finally{db.release();}
}
export async function leaveSocialGroup(identityId:string,groupId:string){
 const db=await getDatabasePool().connect();try{await db.query("BEGIN");
 const q=await db.query(`UPDATE rb_social_group_members SET left_at=now() WHERE group_id=$1 AND identity_id=$2
 AND left_at IS NULL AND member_role<>'owner' RETURNING group_id`,[groupId,identityId]);
 if(!q.rows[0])throw new Error("group_membership_not_found_or_owner");
 await db.query(`UPDATE rb_social_conversation_members cm SET left_at=now()
 FROM rb_social_conversations c WHERE c.id=cm.conversation_id AND c.group_id=$1
 AND cm.identity_id=$2 AND cm.left_at IS NULL`,[groupId,identityId]);
 await db.query("COMMIT");return true;
 }catch(e){try{await db.query("ROLLBACK");}catch{}throw e;}finally{db.release();}
}
export async function createDirectConversation(actorId:string,targetId:string){
 if(actorId===targetId)throw new Error("self_conversation_not_allowed");
 const db=await getDatabasePool().connect();try{await db.query("BEGIN");
 const relation=await db.query(`SELECT relationship_state FROM rb_social_relationships
 WHERE LEAST(requester_identity_id,addressee_identity_id)=LEAST($1::uuid,$2::uuid)
 AND GREATEST(requester_identity_id,addressee_identity_id)=GREATEST($1::uuid,$2::uuid) FOR SHARE`,[actorId,targetId]);
 if(relation.rows[0]?.relationship_state==="blocked")throw new Error("relationship_blocked");
 const targetPolicy=await db.query("SELECT allow_direct_messages FROM rb_social_profiles WHERE identity_id=$1",[targetId]);
 const policy=targetPolicy.rows[0]?.allow_direct_messages??"friends";
 if(policy==="nobody"||(policy==="friends"&&relation.rows[0]?.relationship_state!=="accepted"))throw new Error("direct_messages_not_allowed");
 const conv=await db.query("INSERT INTO rb_social_conversations(conversation_kind,created_by_identity_id) VALUES('direct',$1) RETURNING id,conversation_kind,created_at",[actorId]);
 await db.query("INSERT INTO rb_social_conversation_members(conversation_id,identity_id) VALUES($1,$2),($1,$3)",[conv.rows[0].id,actorId,targetId]);
 await db.query("COMMIT");return conv.rows[0];
 }catch(e){try{await db.query("ROLLBACK");}catch{}throw e;}finally{db.release();}
}
export async function sendSocialMessage(identityId:string,conversationId:string,body:string){
 const db=await getDatabasePool().connect();try{await db.query("BEGIN");
 const member=await db.query(`SELECT c.conversation_kind,other.identity_id other_id
 FROM rb_social_conversation_members mine JOIN rb_social_conversations c ON c.id=mine.conversation_id
 LEFT JOIN rb_social_conversation_members other ON other.conversation_id=c.id AND other.identity_id<>$2 AND other.left_at IS NULL
 WHERE mine.conversation_id=$1 AND mine.identity_id=$2 AND mine.left_at IS NULL AND c.archived_at IS NULL FOR SHARE OF mine,c`,[conversationId,identityId]);
 if(!member.rows[0])throw new Error("conversation_membership_required");
 if(member.rows[0].conversation_kind==="direct"){
  const rel=await db.query(`SELECT relationship_state FROM rb_social_relationships
   WHERE LEAST(requester_identity_id,addressee_identity_id)=LEAST($1::uuid,$2::uuid)
   AND GREATEST(requester_identity_id,addressee_identity_id)=GREATEST($1::uuid,$2::uuid)`,[identityId,member.rows[0].other_id]);
  if(rel.rows[0]?.relationship_state==="blocked")throw new Error("relationship_blocked");
 }
 const q=await db.query("INSERT INTO rb_social_messages(conversation_id,sender_identity_id,message_body) VALUES($1,$2,$3) RETURNING id,conversation_id,sender_identity_id,message_body,created_at",[conversationId,identityId,body]);
 await db.query("COMMIT");return q.rows[0];
 }catch(e){try{await db.query("ROLLBACK");}catch{}throw e;}finally{db.release();}
}
export async function listSocialMessages(identityId:string,conversationId:string,beforeId?:string,limit=50){
 const q=await getDatabasePool().query(`SELECT m.id,m.sender_identity_id,m.message_body,m.created_at,m.edited_at,m.deleted_at
 FROM rb_social_messages m JOIN rb_social_conversation_members cm ON cm.conversation_id=m.conversation_id
 WHERE m.conversation_id=$1 AND cm.identity_id=$2 AND cm.left_at IS NULL
 AND ($3::bigint IS NULL OR m.id<$3::bigint) ORDER BY m.id DESC LIMIT $4`,
 [conversationId,identityId,beforeId??null,Math.min(Math.max(limit,1),100)]);
 return q.rows.reverse().map(r=>({...r,message_body:r.deleted_at?"":r.message_body}));
}
export async function listSocialConversations(identityId:string){
 const q=await getDatabasePool().query(`SELECT c.id,c.conversation_kind,c.group_id,c.created_at,
 (SELECT max(m.id) FROM rb_social_messages m WHERE m.conversation_id=c.id) last_message_id
 FROM rb_social_conversations c JOIN rb_social_conversation_members cm ON cm.conversation_id=c.id
 WHERE cm.identity_id=$1 AND cm.left_at IS NULL AND c.archived_at IS NULL ORDER BY c.created_at DESC LIMIT 200`,[identityId]);
 return q.rows;
}
