# Local Infrastructure

Run the initial dependencies from the repository root:

```bash
cp .env.example .env
docker compose config
docker compose up -d
docker compose ps
```

Services:
- PostgreSQL 16 with PostGIS 3.4: local authoritative relational/spatial store.
- Redis 7: local cache/ephemeral coordination dependency.
- NATS 2.10 with JetStream enabled: local event transport.

Stop services with `docker compose down`. Remove local data only when intentionally resetting the environment with `docker compose down -v`.

The credentials in `.env.example` are for local development only. Do not expose these services to the public internet or reuse these values in production.

**Verification status:** configuration is committed; container startup has not yet been executed in this repository's environment.
