# Identity and Security Model

**Document:** RB-DOC-006  
**Version:** 1.0.0 (baseline)

## Principal types

- **Human principal:** an account representing a person. Authentication proves control of an account credential or federated identity; it does not prove legal identity unless a separate verified process exists.
- **Artificial principal:** a separately registered software/AI identity with an owner or governance sponsor, declared purpose, capability set, lifecycle and audit history.
- **Service principal:** a workload identity used by trusted platform services.

## Authorization

Use role-based access control for coarse organizational roles and attribute/capability checks for resource-scoped actions. Authorization is enforced server-side. Client-supplied role names, ownership claims and permission flags are never authoritative.

## Artificial-agent controls

1. Every tool has a stable identifier, schema, risk classification and explicit capability.
2. The agent receives only the minimum scoped capabilities needed for its current task.
3. Every action is checked against current policy immediately before execution.
4. Agents cannot grant themselves permissions, alter policy, disable audit, or impersonate a human principal.
5. Destructive, financial, identity, moderation and external-publication actions require explicit approval unless a separately reviewed policy defines a safe automated path.
6. Record principal, capability, policy decision, target, timestamp, outcome and correlation ID.
7. Provide revocation, suspension and kill-switch mechanisms independent of the agent.

## Data protection

- Never store plaintext passwords.
- Prefer standards-based OIDC/OAuth 2.1 identity integration.
- Encrypt traffic in transit and sensitive data at rest in production.
- Keep secrets in a managed secret store; local examples must be dummy values.
- Define data classification, retention, export and deletion policies before launch.
- Restrict access to memory records and separate user, agent and system namespaces.

## Threat model to develop

The detailed threat model must cover account takeover, session theft, privilege escalation, malicious user-generated content, prompt/tool injection, agent capability abuse, replay, event spoofing, economic fraud, location spoofing, denial of service, insider abuse and supply-chain compromise.

## Release gate

No production identity, agent execution or economy capability may be declared ready until its threat model, authorization tests, audit coverage, abuse cases and recovery procedures have been reviewed.
