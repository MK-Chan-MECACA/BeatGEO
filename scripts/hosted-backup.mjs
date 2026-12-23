// Snapshots the hosted workspace into data/hosted-backup (Git-ignored), where the
// host's site backup picks it up. Restore: stop the app, copy it over the data folder.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import EmbeddedPostgres from "embedded-postgres";
import { availablePort, embeddedSettings } from "./local-database.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const source = process.env.BEAT_GEO_DATA_DIR || path.join(homedir(), "beatgeo-data");
const target = path.join(root, "data/hosted-backup");
const next = `${target}.next`;
const env = parseEnv(readFileSync(path.join(source, "beatgeo.env"), "utf8"));
// Contents PostgreSQL rebuilds itself; the empty directories must still exist.
const TRANSIENT = ["pg_wal", "pg_replslot", "pg_dynshmem", "pg_notify", "pg_serial", "pg_snapshots", "pg_stat_tmp", "pg_subtrans"];
const COUNTS = "SELECT (SELECT count(*) FROM brands)::int AS brands, (SELECT count(*) FROM prompts)::int AS prompts";

function copyLive(from, to, skip = () => false) {
	mkdirSync(to, { recursive: true, mode: 0o700 });
	for (const entry of readdirSync(from, { withFileTypes: true })) {
		const file = path.join(from, entry.name);
		if (skip(entry.name)) continue;
		if (entry.isDirectory()) copyLive(file, path.join(to, entry.name));
		else if (entry.isFile()) {
			try {
				cpSync(file, path.join(to, entry.name), { preserveTimestamps: true });
			} catch (error) {
				// A live database may drop files mid-copy; WAL replay accounts for them.
				if (error.code !== "ENOENT") throw error;
			}
		}
	}
}

rmSync(next, { recursive: true, force: true });
mkdirSync(next, { recursive: true, mode: 0o700 });

const live = path.join(source, "postgres");
const copy = path.join(next, "postgres");
const client = new EmbeddedPostgres(embeddedSettings(root, env)).getPgClient("beatgeo", "127.0.0.1");
await client.connect();
let before;
try {
	before = (await client.query(COUNTS)).rows[0];
	// The temporary slot keeps the WAL this copy needs, and disappears with the connection.
	await client.query("SELECT pg_create_physical_replication_slot('hosted_backup', true, true)");
	await client.query("SELECT pg_backup_start('hosted-backup', true)");
	copyLive(live, copy, (name) => TRANSIENT.includes(name) || name.startsWith("postmaster."));
	for (const name of TRANSIENT) mkdirSync(path.join(copy, name), { recursive: true, mode: 0o700 });
	const { labelfile, spcmapfile } = (await client.query("SELECT * FROM pg_backup_stop(false)")).rows[0];
	copyLive(path.join(live, "pg_wal"), path.join(copy, "pg_wal"), (name) => name === "archive_status");
	mkdirSync(path.join(copy, "pg_wal/archive_status"), { recursive: true, mode: 0o700 });
	writeFileSync(path.join(copy, "backup_label"), labelfile, { mode: 0o600 });
	if (spcmapfile) throw new Error("Custom tablespaces are not supported by this backup.");
} finally {
	await client.end();
}

// Start the copy once: this replays its WAL, proves it restores, and leaves it cleanly shut down.
const url = new URL(env.DATABASE_URL);
url.port = String(await availablePort(55540));
const restored = new EmbeddedPostgres(embeddedSettings(root, { ...env, DATABASE_URL: url.href, BEAT_GEO_DATA_DIR: next }));
await restored.start();
let after;
try {
	const check = restored.getPgClient("beatgeo", "127.0.0.1");
	await check.connect();
	try {
		after = (await check.query(COUNTS)).rows[0];
	} finally {
		await check.end();
	}
} finally {
	await restored.stop();
}
if (after.brands < before.brands || after.prompts < before.prompts)
	throw new Error(`Snapshot is missing rows: ${JSON.stringify({ before, after })}`);

for (const name of ["beatgeo.env", "database.json", "runs", "seo"])
	if (existsSync(path.join(source, name))) cpSync(path.join(source, name), path.join(next, name), { recursive: true, preserveTimestamps: true });

rmSync(target, { recursive: true, force: true });
renameSync(next, target);
console.log(`${new Date().toISOString()} backup ok: ${after.brands} brands, ${after.prompts} prompts`);
process.exit(0);
