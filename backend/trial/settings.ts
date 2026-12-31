/**
 * Reads how the running container is set up (`docker inspect`) and writes what trial.sh needs to
 * start the Go server the same way: live.env (all its settings), safe.env (without the keys of
 * outside services), database.env, uploads and flags. It prints names of settings, never values.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { posix } from 'node:path';

const dir = '/work';
const read = (name: string) => JSON.parse(readFileSync(`${dir}/${name}`, 'utf8'))[0];
const app = read('app.json');
const image = read('image.json');

/** Services the copies must never reach: people would get pushes, and AI requests cost money. */
const OUTSIDE = /^(ANTHROPIC_|OPENROUTER_|VAPID_|APNS_|FDC_|SENTRY_|PUBLIC_SENTRY_)/;
/** Set by the trial itself. */
const OWN = /^(PORT|HOST|UPLOAD_DIR|DATABASE_URL|SOCKET_PATH|APP_VERSION|PATH|HOSTNAME)=/;

const defaults = new Set<string>(image.Config.Env ?? []);
const given = (app.Config.Env as string[]).filter((line) => !defaults.has(line));
const env = new Map(
	(app.Config.Env as string[]).map((line) => {
		const at = line.indexOf('=');
		return [line.slice(0, at), line.slice(at + 1)] as const;
	})
);
const usable = given.filter((line) => !OWN.test(line) && !line.includes('\n'));
const file = (lines: string[]) => lines.map((line) => `${line}\n`).join('');
writeFileSync(`${dir}/live.env`, file(usable));
writeFileSync(`${dir}/safe.env`, file(usable.filter((line) => !OUTSIDE.test(line))));
/**
 * The database as the settings libpq reads, taken apart the way postgres.js does it: a URL would
 * show the password in the process list, and libpq does not read every URL the server takes.
 */
const libpq = (address: string) => {
	const after = address.slice(address.indexOf('://') + 3).split(/[?/]/)[0];
	const hosts = decodeURIComponent(after.slice(after.indexOf('@') + 1));
	const url = new URL(address.replace(hosts, hosts.split(',')[0]));
	const user = decodeURIComponent(url.username) || env.get('PGUSER');
	const ssl = url.searchParams.get('sslmode') ?? url.searchParams.get('ssl');
	const settings = {
		PGHOST: url.hostname.replace(/^\[|\]$/g, '') || env.get('PGHOST') || 'localhost',
		PGPORT: url.port || env.get('PGPORT'),
		PGUSER: user,
		PGPASSWORD: decodeURIComponent(url.password) || env.get('PGPASSWORD'),
		PGDATABASE: decodeURIComponent(url.pathname.slice(1)) || env.get('PGDATABASE') || user,
		PGSSLMODE: ssl === 'true' ? 'require' : ssl === 'false' ? 'disable' : ssl,
		PGSSLROOTCERT: ssl === 'verify-full' ? 'system' : undefined
	};
	return Object.entries(settings).flatMap(([name, value]) => (value ? [`${name}=${value}`] : []));
};
try {
	writeFileSync(`${dir}/database.env`, file(libpq(env.get('DATABASE_URL') ?? '')));
} catch {
	// The error would name the address, with its password.
	console.log('✗ DATABASE_URL of the running container cannot be read');
	process.exit(1);
}
const uploads = posix.resolve(app.Config.WorkingDir || '/', env.get('UPLOAD_DIR') || './uploads');
writeFileSync(`${dir}/uploads`, uploads);
writeFileSync(`${dir}/user`, app.Config.User || image.Config.User || 'root');

const host = app.HostConfig;
const flags: string[] = [];
if (host.Memory > 0) flags.push('--memory', String(host.Memory));
if (host.MemorySwap > 0) flags.push('--memory-swap', String(host.MemorySwap));
if (host.PidsLimit > 0) flags.push('--pids-limit', String(host.PidsLimit));
if (host.ReadonlyRootfs) flags.push('--read-only');
if (host.Init) flags.push('--init');
for (const [path, options] of Object.entries(host.Tmpfs ?? {})) {
	flags.push('--tmpfs', options ? `${path}:${options}` : path);
}
for (const name of host.CapDrop ?? []) flags.push('--cap-drop', name);
for (const name of host.CapAdd ?? []) flags.push('--cap-add', name);
for (const name of host.SecurityOpt ?? []) flags.push('--security-opt', name);
if (app.Config.User && app.Config.User !== image.Config.User) flags.push('--user', app.Config.User);
writeFileSync(`${dir}/flags`, file(flags));

const say = (fine: boolean, text: string) => console.log(`${fine ? '✓' : '✗'} ${text}`);
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const own =
	same(app.Config.Cmd, image.Config.Cmd) && same(app.Config.Entrypoint, image.Config.Entrypoint);
say(
	own,
	own
		? 'the running container starts what its image says'
		: 'the running container has a command of its own: with it, the new image would not start the Go server'
);
const multi = given.filter((line) => line.includes('\n')).map((line) => line.split('=')[0]);
if (multi.length > 0) say(false, `left out, because they have several lines: ${multi.join(', ')}`);
if (env.has('PAGES_COMMAND') || env.has('PAGES_URL')) {
	say(false, 'PAGES_COMMAND or PAGES_URL is set for the running container already');
}
for (const name of ['NODE_EXTRA_CA_CERTS', 'REUSE_PORT', 'IPV6_ONLY']) {
	if (env.has(name)) say(false, `${name} is set, which the Go server ignores`);
}
if ((app.Mounts ?? []).some((mount: any) => /\/\.env[^/]*$/.test(mount.Destination))) {
	say(false, 'the settings come from a mounted .env file, which the Go server does not read');
}
const mounted = (app.Mounts ?? []).some((mount: any) =>
	`${uploads}/`.startsWith(`${mount.Destination}/`)
);
if (!mounted) {
	say(
		false,
		'the pictures are on no volume: they are not compared, and a new container loses them'
	);
}
const pool = Number(env.get('DATABASE_POOL_MAX') || 10);
console.log(`  connections to the database: up to ${pool * 2} instead of ${pool}`);
const names = usable.map((line) => line.split('=')[0]).sort();
console.log(`  settings: ${names.join(' ')}`);
console.log(`  limits: ${flags.length > 0 ? flags.join(' ') : 'none'}`);
