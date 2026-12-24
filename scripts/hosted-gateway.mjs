// Password gateway for hosting BeatGEO behind an HTTPS reverse proxy.
// The app itself stays on loopback and keeps its own Host/Origin/session checks.
import { spawn } from "node:child_process";
import { createHash, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import http from "node:http";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import { startEmbeddedDatabase } from "./local-database.mjs";
import { localEnvironment } from "./local-runtime.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
// Already-set variables win over the file.
if (existsSync(path.join(root, ".env"))) process.loadEnvFile(path.join(root, ".env"));

const { GATEWAY_HOST, GATEWAY_USER, GATEWAY_PASSWORD, PORT } = process.env;
if (!GATEWAY_HOST || !GATEWAY_USER || !PORT || (GATEWAY_PASSWORD ?? "").length < 16)
	throw new Error("Set PORT, GATEWAY_HOST, GATEWAY_USER and GATEWAY_PASSWORD (16+ characters).");

// Database, keys and evidence live outside the checkout so a redeploy cannot touch them.
const dataDir = process.env.BEAT_GEO_DATA_DIR || path.join(homedir(), "beatgeo-data");
const envFile = path.join(dataDir, "beatgeo.env");
mkdirSync(dataDir, { recursive: true, mode: 0o700 });
if (!existsSync(envFile)) {
	// New keys beside an old database would make its stored credentials unreadable.
	if (existsSync(path.join(dataDir, "postgres")))
		throw new Error("beatgeo.env is missing next to an existing database. Restore it from backup.");
	const settings = {
		...localEnvironment({ appPort: Number(process.env.GATEWAY_APP_PORT || 3140) }),
		BEAT_GEO_DATA_DIR: dataDir,
		BROWSER_RUNS_DIR: path.join(dataDir, "runs"),
		BEAT_GEO_SEO_DATA_DIR: path.join(dataDir, "seo"),
		BEAT_GEO_WEB_BUILD: "1",
	};
	const text = Object.entries(settings).map(([key, value]) => `${key}=${value}`);
	writeFileSync(envFile, `${text.join("\n")}\n`, { mode: 0o600, flag: "wx" });
}
const settings = parseEnv(readFileSync(envFile, "utf8"));
const upstream = new URL(settings.APP_URL);

// Creates the database on first start; later starts only confirm it is there.
await (await startEmbeddedDatabase(root, settings, { initialize: true })).stop();

// The app never needs the gateway's own credentials or port.
const appEnv = Object.fromEntries(
	Object.entries(process.env).filter(([key]) => key !== "PORT" && !key.startsWith("GATEWAY_")),
);
const app = spawn(process.execPath, ["scripts/start-local.mjs", envFile], {
	cwd: root,
	stdio: "inherit",
	env: { ...appEnv, NODE_ENV: "production" },
});

const digest = (value) => createHash("sha256").update(value).digest();
const expected = digest(`Basic ${Buffer.from(`${GATEWAY_USER}:${GATEWAY_PASSWORD}`).toString("base64")}`);

const gateway = http
	.createServer((req, res) => {
		const deny = (status, headers = {}) => {
			res.writeHead(status, { "content-type": "text/plain", ...headers });
			res.end(http.STATUS_CODES[status]);
		};
		// Checking the public host here preserves the DNS-rebinding protection.
		if (req.headers.host?.toLowerCase() !== GATEWAY_HOST.toLowerCase()) return deny(421);
		if (!timingSafeEqual(digest(req.headers.authorization ?? ""), expected))
			return deny(401, { "www-authenticate": 'Basic realm="MarTech MY", charset="UTF-8"' });

		const headers = { ...req.headers, host: upstream.host };
		for (const name of Object.keys(headers))
			if (name === "authorization" || name === "forwarded" || name.startsWith("x-forwarded-")) delete headers[name];
		// Only our own origin is translated; foreign origins still reach the app's check and fail.
		if (headers.origin === `https://${GATEWAY_HOST}`) headers.origin = upstream.origin;

		const proxied = http.request(
			{ host: "127.0.0.1", port: upstream.port, method: req.method, path: req.url, headers },
			(reply) => {
				const location = reply.headers.location;
				if (location === upstream.origin || location?.startsWith(`${upstream.origin}/`))
					reply.headers.location = location.slice(upstream.origin.length) || "/";
				res.writeHead(reply.statusCode, reply.headers);
				reply.pipe(res);
				reply.on("error", () => res.destroy());
			},
		);
		proxied.on("error", () => (res.headersSent ? res.destroy() : deny(502)));
		res.on("close", () => proxied.destroy());
		req.pipe(proxied);
	})
	.on("error", (error) => {
		console.error(error);
		app.kill("SIGTERM");
	})
	.listen(Number(PORT), "127.0.0.1");

// The launcher stops web, worker and database in order; leave only after it has.
for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => app.kill("SIGTERM"));
app.on("exit", (code) => {
	gateway.close();
	gateway.closeAllConnections();
	process.exit(code ?? 1);
});
