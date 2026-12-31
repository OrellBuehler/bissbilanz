import { ACCEPT, mcp } from '../lib/mcp';
import { scenario, type Scenario, type User } from '../lib/scenario';

const rpc = (id: unknown, method: string, params?: unknown) => ({
	jsonrpc: '2.0',
	id,
	method,
	...(params === undefined ? {} : { params })
});

const initParams = (protocolVersion: string) => ({
	protocolVersion,
	capabilities: {},
	clientInfo: { name: 'parity', version: '1' }
});

const connected = async (t: Scenario, user?: User) => {
	const client = mcp(t, user ?? (await t.user()));
	await client.initialize();
	return client;
};

scenario('a connection from start to end', async (t) => {
	const user = await t.user();
	const client = mcp(t, user);
	await client.initialize();
	await client.notify('notifications/initialized', undefined, { status: 202 });
	await client.request('ping');
	await client.list();
	await client.list('prompts');
	await client.list('resources');
	await client.list('resources/templates');
	await client.delete();
	await client.request('ping', undefined, { status: 404 });
	await client.delete({ status: 404 });
	await client.get({ status: 404 });
});

scenario('protocol versions', async (t) => {
	const user = await t.user();
	const client = mcp(t, user);
	for (const version of [
		'2025-11-25',
		'2025-06-18',
		'2025-03-26',
		'2024-11-05',
		'2024-10-07',
		'2020-01-01',
		''
	]) {
		await client.initialize({}, version);
		await client.delete({ headers: { 'mcp-protocol-version': '2025-11-25' } });
	}
	await client.initialize();
	for (const version of ['2024-11-05', '2020-01-01', '', 'x, y']) {
		const headers = { 'mcp-protocol-version': version };
		const status = version === '2024-11-05' ? undefined : 400;
		await client.request('ping', undefined, { headers, status });
		await client.notify('notifications/initialized', undefined, {
			headers,
			status: status ?? 202
		});
	}
	await client.delete({ headers: { 'mcp-protocol-version': '1' }, status: 400 });
	await client.get({ headers: { 'mcp-protocol-version': '1' }, status: 400 });
});

scenario(
	'signed out and wrong tokens',
	async (t) => {
		const user = await t.user();
		const body = rpc(1, 'initialize', initParams('2025-11-25'));
		for (const method of ['POST', 'GET', 'DELETE', 'HEAD']) {
			await t.req(null, method, '/api/mcp', { status: 401 });
		}
		for (const authorization of ['Bearer nope', 'Bearer ', 'Basic x', 'bearer x', 'Bearer']) {
			await t.req(null, 'POST', '/api/mcp', {
				body,
				headers: { authorization },
				status: 401
			});
		}
		await t.req(user, 'POST', '/api/mcp', { body, as: 'session', status: 401 });
		await t.req(null, 'POST', '/api/mcp', {
			body,
			headers: { authorization: 'Bearer parity-test-token' },
			status: 401
		});
		await t.addToken(user.id, `api-only-${user.id}`, ['account:manage']);
		await t.req(null, 'POST', '/api/mcp', {
			body,
			headers: { authorization: `Bearer api-only-${user.id}` },
			status: 403
		});
		await t.req(null, 'OPTIONS', '/api/mcp', { headers: { origin: 'http://example.test' } });
	},
	{ refusals: true }
);

scenario(
	'requests the route turns away',
	async (t) => {
		const user = await t.user();
		const other = await t.user();
		const owner = mcp(t, other);
		await owner.initialize();
		const post = (raw: string, headers: Record<string, string> = {}, status = 400) =>
			t.req(user, 'POST', '/api/mcp', {
				raw,
				headers: { accept: ACCEPT, 'content-type': 'application/json', ...headers },
				status
			});
		for (const raw of [
			'',
			'{',
			'null',
			'"x"',
			'[]',
			'{}',
			JSON.stringify(rpc(1, 'ping')),
			JSON.stringify([rpc(1, 'ping'), rpc(2, 'tools/list'), rpc(3, 'ping'), 5]),
			JSON.stringify(rpc(1, 'initialize')),
			JSON.stringify(rpc(1, 'x'.repeat(200))),
			JSON.stringify(rpc(1, 'initialize', { protocolVersion: 5 }))
		]) {
			await post(raw);
		}
		for (const method of ['GET', 'DELETE', 'HEAD']) {
			await t.req(user, method, '/api/mcp', { status: 400 });
			await t.req(user, method, '/api/mcp', {
				headers: { 'mcp-session-id': '' },
				status: 400
			});
			await t.req(user, method, '/api/mcp', {
				headers: { 'mcp-session-id': 'nope' },
				status: 404
			});
			await t.req(user, method, '/api/mcp', {
				headers: { 'mcp-session-id': owner.session! },
				status: 404
			});
		}
		await t.req(user, 'POST', '/api/mcp', {
			raw: '\uFEFF' + JSON.stringify(rpc(1, 'initialize', initParams('2025-11-25'))),
			headers: { accept: ACCEPT, 'content-type': 'application/json' }
		});
		await post(JSON.stringify(rpc(1, 'ping')), { 'mcp-session-id': 'nope' }, 404);
		await post('{', { 'mcp-session-id': owner.session! }, 404);
		await t.req(user, 'PUT', '/api/mcp', { status: 405 });
		await t.req(user, 'PATCH', '/api/mcp', { status: 405 });
	},
	{ refusals: true }
);

scenario(
	'requests the transport turns away',
	async (t) => {
		const client = await connected(t);
		const ping = JSON.stringify(rpc(1, 'ping'));
		const post = (raw: string, headers: Record<string, string>, status?: number) =>
			client.post(undefined, { raw, headers, status });
		for (const accept of ['application/json', 'text/event-stream', '*/*', '']) {
			await post(ping, { accept }, 406);
		}
		await post(ping, { accept: 'text/event-stream;q=0, application/json' });
		for (const type of [
			'application/json; charset=utf-8',
			'Application/JSON',
			' application/json ;',
			'application/json; a="b,c"'
		]) {
			await post(ping, { 'content-type': type });
		}
		for (const type of [
			'text/plain',
			'',
			'application/json, text/plain',
			'application/json; a=b, c',
			'application/jsonx'
		]) {
			await post(ping, { 'content-type': type }, 415);
		}
		for (const raw of ['', '{', 'x']) await post(raw, {}, 400);
		await post('\uFEFF' + ping, {});
		for (const raw of [
			'1',
			'null',
			'{}',
			'[{}]',
			JSON.stringify({ jsonrpc: '1.0', id: 1, method: 'ping' }),
			JSON.stringify({ jsonrpc: '2.0', id: 1.5, method: 'ping' }),
			JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping', extra: true }),
			JSON.stringify([rpc(1, 'ping'), { nope: 1 }]),
			JSON.stringify(Array.from({ length: 101 }, (_, i) => rpc(i, 'ping')))
		]) {
			await post(raw, {}, 400);
		}
		await post(JSON.stringify(Array.from({ length: 100 }, (_, i) => rpc(i, 'ping'))), {});
		await post(JSON.stringify(rpc(2, 'initialize', initParams('2025-11-25'))), {}, 400);
		await post(JSON.stringify([rpc(2, 'ping'), rpc(3, 'initialize', initParams('x'))]), {}, 400);
		await post(`"${'x'.repeat(4 * 1024 * 1024)}"`, {}, 413);
		await client.get({ headers: { accept: 'application/json' }, status: 406 });
		// Without a Content-Length the body itself is measured.
		await client.post(undefined, {
			raw: () =>
				new ReadableStream({
					start(controller) {
						const part = new TextEncoder().encode(' '.repeat(1024 * 1024));
						for (let i = 0; i < 5; i++) controller.enqueue(part);
						controller.close();
					}
				}),
			status: 413
		});

		const fresh = mcp(t, await t.user({ empty: true }));
		await fresh.post([rpc(1, 'initialize', initParams('2025-11-25')), rpc(2, 'ping')], {
			status: 400
		});
		for (const headers of [
			{ accept: 'application/json' },
			{ 'content-type': 'text/plain' }
		] as Record<string, string>[]) {
			await fresh.initialize({ headers, status: headers.accept ? 406 : 415 });
		}
		await fresh.post([rpc(1, 'initialize', initParams('2025-11-25'))]);
	},
	{ refusals: true }
);

scenario('batches, notifications and responses', async (t) => {
	const client = await connected(t);
	await client.post([]);
	for (const body of [
		[],
		{ jsonrpc: '2.0', method: 'notifications/unknown' },
		{ jsonrpc: '2.0', method: 'notifications/progress', params: { progressToken: 1, progress: 1 } },
		{ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 99 } },
		{ jsonrpc: '2.0', method: 'notifications/cancelled' },
		{ jsonrpc: '2.0', id: 1, result: {} },
		{ jsonrpc: '2.0', id: 1, error: { code: -1, message: 'x' } },
		[{ jsonrpc: '2.0', method: 'notifications/initialized' }]
	]) {
		await client.post(body, { status: 202 });
	}
	await client.post([
		rpc(1, 'tools/call', { name: 'log_weight', arguments: { weightKg: 'x' } }),
		rpc(2, 'prompts/get', { name: 'weekly_review' }),
		rpc(3, 'resources/read', { uri: 'nope://x' }),
		rpc(4, 'completion/complete', {
			ref: { type: 'ref/prompt', name: 'log_meal' },
			argument: { name: 'mealType', value: 'b' }
		}),
		rpc(5, 'prompts/get', { name: 'log_meal', arguments: {} }),
		rpc(6, 'ping'),
		rpc(7, 'nope'),
		rpc(8, 'tools/call', { name: 'nope' }),
		rpc(9, 'tools/list', { cursor: 1 }),
		{ jsonrpc: '2.0', method: 'notifications/initialized' },
		{ jsonrpc: '2.0', id: 10, result: {} }
	]);
	await client.post([rpc(1, 'ping'), rpc('1', 'ping'), rpc(-0, 'ping')]);
	await client.post([rpc('a', 'ping'), rpc(2, 'nope')]);
	await client.post([rpc(7, 'ping'), rpc(7, 'ping')]);
	await client.post([rpc(8, 'tools/call', { name: 'get_weight' }), rpc(8, 'ping')]);
});

scenario('cancelled requests', async (t) => {
	const client = await connected(t);
	const cancel = (requestId: unknown) => ({
		jsonrpc: '2.0',
		method: 'notifications/cancelled',
		params: { requestId, reason: 'enough' }
	});
	// The stream of a cancelled request only ends with the connection.
	const open = client.post([
		cancel(2),
		rpc(1, 'ping'),
		rpc(2, 'ping'),
		rpc(3, 'nope'),
		cancel(3),
		rpc(4, 'tools/call', { name: 'get_weight', arguments: {} }),
		cancel(4)
	]);
	await Bun.sleep(300);
	await client.post(cancel(1), { status: 202 });
	await client.delete();
	await open;
});

scenario(
	'the standalone stream',
	async (t) => {
		const client = await connected(t);
		const open = client.get();
		await Bun.sleep(300);
		await client.get({ status: 409 });
		await client.request('ping');
		await client.delete();
		await open;
	},
	{ refusals: true }
);

scenario(
	'head and missing session headers',
	async (t) => {
		const client = await connected(t);
		const headers = client.headers();
		await t.req((await t.user()) as User, 'HEAD', '/api/mcp', { headers, status: 404 });
		const own = await t.user();
		const mine = await connected(t, own);
		await t.req(own, 'HEAD', '/api/mcp', { headers: mine.headers(), status: 405 });
	},
	{ refusals: true }
);

scenario('five connections per user', async (t) => {
	const user = await t.user();
	const clients = [];
	for (let i = 0; i < 5; i++) clients.push(await connected(t, user));
	await clients[0].request('ping');
	const sixth = await connected(t, user);
	await clients[1].request('ping', undefined, { status: 404 });
	await clients[0].request('ping');
	await sixth.request('ping');
	// Room is made before the request is looked at.
	await mcp(t, user).initialize({ headers: { accept: 'x' }, status: 406 });
	await clients[2].request('ping', undefined, { status: 404 });
	await clients[3].request('ping');
});

scenario('tools', async (t) => {
	const client = await connected(t);
	const other = await connected(t, await t.user({ empty: true }));
	await client.call('get_weight', {});
	await client.call('get_weight');
	await other.call('get_weight', {});
	await client.call('get_weight', { from: '2026-03-01' });
	await client.call('get_weight', { from: '2026-03-01', to: '2026-03-31' });
	await client.call('log_weight', { weightKg: 80 });
	const logged = await client.call('log_weight', {
		weightKg: 81.234,
		date: '2026-04-02',
		notes: 'x'
	});
	await other.call('log_weight', { weightKg: 60, date: '2026-04-02' });
	const id = logged.ref('entryId');
	await client.call('update_weight', { weightId: id, weightKg: 79.5 });
	await other.call('update_weight', { weightId: id, weightKg: 79.5 });
	await client.call('update_weight', { weightId: id });
	await client.call('update_weight', { weightId: 'x', weightKg: 1 });
	await client.call('get_weight', {});
	await client.call('delete_weight', { weightId: id });
	await client.call('delete_weight', { weightId: id });
	await client.call('delete_weight', { weightId: 'x' });
	for (const [name, args] of [
		['log_weight', {}],
		['log_weight', { weightKg: -1, date: '2026-13-45', extra: 1 }],
		['log_weight', { weightKg: 1e6, date: 'today' }],
		['log_weight', []],
		['log_weight', 'x'],
		['log_weight', null],
		['log_food', { foodId: 1 }],
		['get_weight', { from: 1, to: null }],
		['nope', {}],
		['toString', {}],
		['__proto__', {}],
		['', {}]
	] as const) {
		await client.call(name, args);
	}
	await client.post(undefined, {
		raw: '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"get_weight","arguments":{"__proto__":{"from":"2026-01-01"}}}}'
	});
	await client.request('tools/call', {});
	await client.request('tools/call', { name: 5 });
	await client.request('tools/call', { name: 'get_weight', task: {} });
	await client.request('tools/call', { name: 'get_weight', _meta: { progressToken: 'p' } });
});

scenario('refused params and unknown methods', async (t) => {
	const client = await connected(t);
	for (const [method, params] of [
		['nope', undefined],
		['tasks/list', undefined],
		['sampling/createMessage', {}],
		['logging/setLevel', { level: 'info' }],
		['resources/subscribe', { uri: 'x://y' }],
		['ping', { _meta: 5 }],
		['tools/list', { cursor: 'x' }],
		['tools/list', { cursor: 5 }],
		['prompts/list', 'x'],
		['resources/list', { task: {} }],
		['prompts/get', {}],
		['resources/read', {}],
		['completion/complete', { ref: { type: 'x' }, argument: {} }]
	] as const) {
		const invalid = typeof params === 'string' || (params && '_meta' in params);
		await client.request(method, params, invalid ? { status: 400 } : {});
	}
	for (const cursor of ['1e400', '-1e400']) {
		await client.post(undefined, {
			raw: `{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{"cursor":${cursor}}}`
		});
	}
});

scenario('resources', async (t) => {
	const client = await connected(t);
	for (const uri of [
		'nope://x',
		'not a url',
		'diary://',
		'diary://2026-03-01/more',
		'weight://2026-01-01',
		'weight://2026-03-01/2026-03-31',
		'WEIGHT://2026-03-01/2026-03-31',
		'weight://x/y',
		'toString'
	]) {
		await client.read(uri);
	}
});

scenario('three hundred requests a minute', async (t) => {
	const user = await t.user({ empty: true });
	const client = await connected(t, user);
	for (let i = 1; i < 300; i++) await client.request('ping');
	const retry: [RegExp, string][] = [[/^(60|5\d)$/, 'a minute']];
	await client.request('ping', undefined, { status: 429, replace: retry });
	await client.delete();
	await client.initialize({ status: 429, replace: retry });
});

scenario('connection status', async (t) => {
	const user = await t.user({ empty: true });
	await t.req(user, 'GET', '/api/mcp/status');
	await t.req(user, 'GET', '/api/mcp/status', { as: 'session' });
	await t.req(null, 'GET', '/api/mcp/status', { status: 401 });
	await t.req(user, 'POST', '/api/mcp/status', { status: 405 });
	const clients: [string, string | null][] = [
		['https://claude.ai/oauth/metadata.json', 'Claude'],
		['https://Upper.example.com/client', 'not canonical'],
		['https://example.com/', 'no path'],
		['https://localhost/client', 'local'],
		['https://printer.local/client', 'local'],
		['https://127.0.0.1/client', 'address'],
		['https://[::1]/client', 'address'],
		['https://intranet/client', 'single label'],
		['https://a@example.com/client', 'user'],
		['https://example.com/client#part', 'fragment'],
		['http://example.com/client', 'plain'],
		['mcp-client-abc', null]
	];
	for (const [n, [clientId, name]] of clients.entries()) {
		const id = `${clientId}?${user.id}`;
		await t.sql(
			`INSERT INTO oauth_clients (id, user_id, client_id, client_name, allowed_redirect_uris, token_endpoint_auth_method, created_at)
			 VALUES ($1, $2, $3, $4, ARRAY['https://example.com/cb'], 'none', now())`,
			[t.id(`client-${n}`), user.id, id, name]
		);
		await t.sql(
			`INSERT INTO oauth_authorizations (id, user_id, client_id, approved_at) VALUES ($1, $2, $3, now())`,
			[t.id(`authorization-${n}`), user.id, id]
		);
		await t.req(user, 'GET', '/api/mcp/status');
	}
});

scenario('a standalone stream the client leaves', async (t) => {
	const user = await t.user({ empty: true });
	const client = mcp(t, user);
	const opened = await client.initialize();
	for (const side of ['ts', 'go'] as const) {
		const leave = new AbortController();
		const headers = {
			accept: 'text/event-stream',
			authorization: `Bearer ${user.token}`,
			'mcp-session-id': opened[side].headers.get('mcp-session-id')!
		};
		const left = fetch(`${t.url(side)}/api/mcp`, { headers, signal: leave.signal });
		await Bun.sleep(100);
		leave.abort();
		await left.catch((error) => {
			if (error.name !== 'AbortError') throw error;
		});
	}
	await Bun.sleep(100);
	const open = client.get();
	await Bun.sleep(300);
	await client.delete();
	await open;
});

scenario('odd ids, bytes and addresses', async (t) => {
	const user = await t.user();
	const client = mcp(t, user);
	await client.initialize();
	await client.call('log_weight', { weightKg: 80, date: '2026-04-02' });
	for (const uri of [
		'weight://latest',
		'weight://LATEST',
		'weight://latest/',
		'weight://latest?x=1',
		'weight://2026-01-01/2026-12-31',
		'weight://2026-01-01/2026-12-31#f',
		'weight://2026-12-31/2026-01-01',
		'weight://a b/c',
		'weight://%32026-01-01/2026-12-31',
		'weight://2026-02-30/2026-12-31',
		' weight://latest ',
		'https://example.com/a/../b'
	]) {
		await client.read(uri);
	}
	for (const id of ['', 'ü😀\u2028', 9007199254740991, -5, '__proto__']) {
		await client.post({ jsonrpc: '2.0', id, method: 'ping' });
	}
	for (const raw of [
		'{"jsonrpc":"2.0","id":9007199254740993,"method":"ping"}',
		'{"jsonrpc":"2.0","id":1e3,"method":"ping"}',
		'{"jsonrpc":"2.0","id":1,"id":2,"method":"ping"}',
		'{"jsonrpc":"2.0","id":1,"method":"ping","__proto__":{}}',
		'{"jsonrpc":"2.0","id":1,"method":"ping","params":{"__proto__":{}}}',
		'{"jsonrpc":"2.0","id":1,"method":"ping","params":null}',
		'{"jsonrpc":"2.0","id":1,"method":"ping","params":[]}',
		'{"jsonrpc":"2.0","id":1,"method":"\\ud800"}',
		'{"jsonrpc":"2.0","id":"\\ud800","method":"ping"}'
	]) {
		const status =
			/ping","(__proto__|params":(null|\[))/.test(raw) || raw.includes('993') ? 400 : undefined;
		await client.post(undefined, { raw, status });
	}
	await client.post(undefined, {
		raw: () =>
			Buffer.concat([
				Buffer.from(
					'{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"log_weight","arguments":{"weightKg":81,"date":"2026-04-03","notes":"a'
				),
				Buffer.from([0xff, 0xc3, 0x28]),
				Buffer.from('b"}}}')
			])
	});
	await client.call('get_weight');
	await client.get({ headers: { 'last-event-id': '1', accept: 'TEXT/EVENT-STREAM' }, status: 406 });
});

scenario(
	'initialize as a notification and without jsonrpc',
	async (t) => {
		const user = await t.user({ empty: true });
		const params = {
			protocolVersion: '2025-03-26',
			capabilities: {},
			clientInfo: { name: 'a', version: '1' }
		};
		const headers = { accept: ACCEPT, 'content-type': 'application/json' };
		for (const body of [
			{ jsonrpc: '2.0', method: 'initialize', params },
			[{ jsonrpc: '2.0', method: 'initialize', params }],
			[{ jsonrpc: '2.0', id: 1, method: 'initialize', params }]
		]) {
			await t.req(user, 'POST', '/api/mcp', { raw: JSON.stringify(body), headers });
		}
		await t.req(user, 'POST', '/api/mcp', {
			raw: JSON.stringify({ method: 'initialize', params }),
			headers,
			status: 400
		});
		await t.req(user, 'POST', '/api/mcp', {
			raw: '['.repeat(9000) + ']'.repeat(9000),
			headers,
			status: 400
		});
	},
	{ refusals: true }
);
