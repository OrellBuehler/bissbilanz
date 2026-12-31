import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import * as schema from '../../../src/lib/server/schema';
import { ids, seedSyncWorld } from '../../../tests/integration-db/sync-fixtures-seed';
import { ADMIN_URL, ROOT, SIDES, type Side } from './config';
import { UUID, deriveId, sha256 } from './ids';
import type { Known, Row } from './normalize';

export type Sql = ReturnType<typeof postgres>;

const quiet = { onnotice: () => {} };

export const urlOf = (name: string) => {
	const url = new URL(ADMIN_URL);
	url.pathname = `/${name}`;
	return url.toString();
};

const withAdmin = async <T>(run: (sql: Sql) => Promise<T>) => {
	const sql = postgres(ADMIN_URL, { ...quiet, max: 1 });
	try {
		return await run(sql);
	} finally {
		await sql.end();
	}
};

const fingerprint = () => {
	const dir = join(ROOT, 'drizzle');
	const files = readdirSync(dir)
		.filter((f) => f.endsWith('.sql'))
		.sort()
		.map((f) => readFileSync(join(dir, f), 'utf8'));
	files.push(readFileSync(join(ROOT, 'tests/integration-db/sync-fixtures-seed.ts'), 'utf8'));
	return sha256(files.join('\n')).slice(0, 12);
};

/** A migrated database holding the seeded world, built once per schema and seed. */
export const ensureTemplate = () =>
	withAdmin(async (admin) => {
		const name = `parity_template_${fingerprint()}`;
		await admin`SELECT pg_advisory_lock(727274)`;
		const [exists] = await admin`SELECT 1 FROM pg_database WHERE datname = ${name}`;
		if (!exists) {
			const building = `${name}_building`;
			await admin.unsafe(`DROP DATABASE IF EXISTS "${building}" WITH (FORCE)`);
			await admin.unsafe(`CREATE DATABASE "${building}"`);
			const sql = postgres(urlOf(building), quiet);
			const db = drizzle(sql, { schema });
			await migrate(db, { migrationsFolder: join(ROOT, 'drizzle') });
			await seedSyncWorld(db as never);
			await sql.end();
			await admin.unsafe(`ALTER DATABASE "${building}" RENAME TO "${name}"`);
		}
		await admin`SELECT pg_advisory_unlock(727274)`;
		return name;
	});

export const cloneDatabase = (template: string, name: string) =>
	withAdmin(async (admin) => {
		await admin`SELECT pg_advisory_lock(727275)`;
		await admin.unsafe(`CREATE DATABASE "${name}" TEMPLATE "${template}"`);
		await admin`SELECT pg_advisory_unlock(727275)`;
	});

export const dropDatabase = (name: string) =>
	withAdmin((admin) => admin.unsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`));

/** Drops the databases of runs that were killed; their name starts with the process id. */
export const dropAbandoned = () =>
	withAdmin(async (admin) => {
		for (const { datname } of await admin`SELECT datname FROM pg_database`) {
			const pid = /^parity_(\d+)_/.exec(datname)?.[1];
			if (pid && !existsSync(`/proc/${pid}`)) {
				await admin.unsafe(`DROP DATABASE IF EXISTS "${datname}" WITH (FORCE)`);
			}
		}
	});

type Catalog = { owned: Map<string, string>; global: string[]; columns: Map<string, string[]> };

/**
 * How to find a user's rows in each table: by user_id, or through the first
 * foreign key that leads to a table with one.
 */
const readCatalog = async (sql: Sql): Promise<Catalog> => {
	const columns = new Map<string, string[]>();
	for (const row of await sql`
		SELECT c.relname AS "table", a.attname AS "column" FROM pg_class c
		JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
		WHERE c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace ORDER BY c.relname, a.attnum`) {
		columns.set(row.table, [...(columns.get(row.table) ?? []), row.column]);
	}
	const keys = await sql`
		SELECT con.conrelid::regclass::text AS child, a.attname AS child_column,
			con.confrelid::regclass::text AS parent, b.attname AS parent_column
		FROM pg_constraint con
		JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = con.conkey[1]
		JOIN pg_attribute b ON b.attrelid = con.confrelid AND b.attnum = con.confkey[1]
		WHERE con.contype = 'f' ORDER BY 1, 2`;
	const owned = new Map<string, string>([['users', 'id = ANY($1)']]);
	for (const [table, names] of columns) {
		if (names.includes('user_id')) owned.set(table, 'user_id = ANY($1)');
	}
	owned.set('admin_audit_log', 'actor_user_id = ANY($1) OR target_user_id = ANY($1)');
	for (let changed = true; changed;) {
		changed = false;
		for (const key of keys) {
			if (owned.has(key.child) || !owned.has(key.parent) || key.parent === 'users') continue;
			owned.set(
				key.child,
				`${key.child_column} IN (SELECT ${key.parent_column} FROM ${key.parent} WHERE ${owned.get(key.parent)})`
			);
			changed = true;
		}
	}
	return { owned, columns, global: [...columns.keys()].filter((t) => !owned.has(t)) };
};

export class DatabasePair {
	private constructor(
		readonly names: Record<Side, string>,
		readonly sql: Record<Side, Sql>,
		private readonly catalog: Catalog,
		private readonly world: Row[]
	) {}

	static async create(run: string) {
		const template = await ensureTemplate();
		const names = { ts: `parity_${run}_ts`, go: `parity_${run}_go` };
		for (const side of SIDES) await cloneDatabase(template, names[side]);
		const connect = (side: Side) => postgres(urlOf(names[side]), { ...quiet, max: 4 });
		const sql = { ts: connect('ts'), go: connect('go') };
		const catalog = await readCatalog(sql.ts);
		const world = await DatabasePair.read(sql.ts, catalog, [ids.user]);
		return new DatabasePair(names, sql, catalog, world);
	}

	private static async read(sql: Sql, catalog: Catalog, users: string[]): Promise<Row[]> {
		const out: Row[] = [];
		await Promise.all(
			[...catalog.owned].map(async ([table, where]) => {
				const rows = await sql.unsafe(
					`SELECT row_to_json(t)::text AS json FROM "${table}" t WHERE ${where}`,
					[users] as never
				);
				for (const row of rows) out.push({ table, json: row.json });
			})
		);
		return out;
	}

	rowsOf(side: Side, users: string[]) {
		return DatabasePair.read(this.sql[side], this.catalog, users);
	}

	async globalRows(side: Side, tables: string[] = this.catalog.global): Promise<Row[]> {
		const out: Row[] = [];
		for (const table of tables) {
			const rows = await this.sql[side].unsafe(
				`SELECT row_to_json(t)::text AS json FROM "${table}" t`
			);
			for (const row of rows) out.push({ table, json: row.json });
		}
		return out;
	}

	/** Every table, but for what belongs to the seeded user no scenario touches. */
	async everyRow(side: Side) {
		return this.globalRows(side, [...this.catalog.columns.keys()]);
	}

	/** Runs the same statements on both databases. */
	async both(text: string, params: unknown[] = []) {
		const [ts, go] = await Promise.all(
			SIDES.map((side) => this.sql[side].unsafe(text, params as never))
		);
		return { ts: [...ts], go: [...go] };
	}

	private async insertRows(rows: Row[]) {
		const byTable = new Map<string, string[]>();
		for (const row of rows) byTable.set(row.table, [...(byTable.get(row.table) ?? []), row.json]);
		await Promise.all(
			SIDES.map((side) =>
				this.sql[side].begin(async (tx) => {
					// Rows come in no particular order: triggers off means foreign keys off too.
					await tx.unsafe(`SET LOCAL session_replication_role = replica`);
					for (const [table, items] of byTable) {
						const columns = this.catalog.columns
							.get(table)!
							.filter((c) => c !== 'server_modified_at');
						const list = columns.map((c) => `"${c}"`).join(', ');
						await tx.unsafe(
							`INSERT INTO "${table}" (${list}) SELECT ${list} FROM json_populate_recordset(null::"${table}", $1::text::json)`,
							[`[${items.join(',')}]`] as never
						);
					}
				})
			)
		);
	}

	/** Copies the seeded world to a new user, every id derived from the salt. */
	async copyWorld(salt: string, known: Known) {
		const map = (text: string) => text.replace(UUID, (id) => deriveId(salt, id));
		const rows = this.world.map(({ table, json }) => ({
			table,
			json: map(json).replace('"sync-fixtures-user"', `"parity-${salt}"`)
		}));
		for (const row of rows) known.add(row.json);
		await this.insertRows(rows);
		return Object.fromEntries(
			Object.entries(ids).map(([name, id]) => [name, deriveId(salt, id)])
		) as typeof ids;
	}

	async close(keep: boolean) {
		for (const side of SIDES) {
			await this.sql[side].end();
			if (!keep) await dropDatabase(this.names[side]);
		}
	}
}
