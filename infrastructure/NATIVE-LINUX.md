# Native Linux Infrastructure — No Docker

Docker and container runtimes are not part of the REALITY BRIDGE development workflow.

## Baseline target

Debian 13 / antiX-compatible Debian, Node.js 22+, PostgreSQL with PostGIS. Redis is optional for the first API milestone. NATS will be introduced only when durable event transport is implemented.

## Install core packages

```bash
sudo apt update
sudo apt install -y postgresql postgresql-client postgis nodejs npm git
```

Optional Redis:

```bash
sudo apt install -y redis-server
```

Verify:

```bash
node --version
npm --version
psql --version
sudo systemctl status postgresql --no-pager
```

## Create local database

```bash
sudo -u postgres psql
```

Then execute:

```sql
CREATE ROLE rb_dev LOGIN PASSWORD 'REPLACE_WITH_LOCAL_SECRET';
CREATE DATABASE reality_bridge OWNER rb_dev;
\c reality_bridge
CREATE EXTENSION IF NOT EXISTS postgis;
\q
```

Use a unique local password and never commit it. Test with:

```bash
psql "postgresql://rb_dev:REPLACE_WITH_LOCAL_SECRET@127.0.0.1:5432/reality_bridge" -c "SELECT PostGIS_Full_Version();"
```

## Run the API

```bash
cp .env.example .env
npm install
npm run dev
```

Default bind: 127.0.0.1:3000. Check `/health/live` and `/health/ready`.

Services are managed by systemd. Keep databases bound to localhost; do not expose them publicly. NATS is deferred and not needed to start the first API process.

**Verification note:** these instructions are committed but have not yet been executed on the target machine.
