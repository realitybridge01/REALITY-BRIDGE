import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { checkDatabase } from "./system/database.js";
const host = process.env.HOST ?? "127.0.0.1";
const port = Number(process.env.PORT ?? 3000);
function json(res: ServerResponse, status: number, body: unknown): void { res.writeHead(status, { "content-type": "application/json; charset=utf-8" }); res.end(JSON.stringify(body)); }
async function route(req: IncomingMessage, res: ServerResponse): Promise<void> {
 if (req.method === "GET" && req.url === "/health/live") return json(res, 200, { status: "ok", service: "reality-bridge-api", check: "liveness" });
 if (req.method === "GET" && req.url === "/health/ready") { const postgres = await checkDatabase(); const ready = postgres.status === "ok"; return json(res, ready ? 200 : 503, { status: ready ? "ready" : "not_ready", service: "reality-bridge-api", dependencies: { postgres } }); }
 json(res, 404, { error: "not_found" });
}
const server = createServer((req, res) => { void route(req, res).catch(() => json(res, 500, { error: "internal_error" })); });
server.listen(port, host, () => process.stdout.write(`REALITY BRIDGE API listening on http://${host}:${port}\\n`));
function shutdown(): void { server.close(() => process.exit(0)); setTimeout(() => process.exit(1), 10000).unref(); }
process.on("SIGINT", shutdown); process.on("SIGTERM", shutdown);
