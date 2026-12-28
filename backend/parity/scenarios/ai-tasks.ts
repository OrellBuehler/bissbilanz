import sharp from 'sharp';
import { CLAUDE_PROFILE, claudeUser, conversations, done, settled, use } from '../lib/claude';
import { scenario, type Scenario, type User } from '../lib/scenario';

const claude = { serial: true, profile: CLAUDE_PROFILE };
const date = '2026-03-10';
const MISSING = '123e4567-e89b-12d3-a456-426614174000';

const quick = (name: string, calories: number) => ({
	foodId: null,
	recipeId: null,
	servings: 1,
	mealType: 'Lunch',
	eatenAt: null,
	quickName: name,
	quickCalories: calories,
	quickProtein: 10,
	quickCarbs: 20,
	quickFat: 5,
	quickFiber: null,
	quantityDescription: '1 plate'
});

/** A picture with structure, larger than what the model is sent. */
const jpeg = () => {
	const data = Buffer.alloc(1400 * 900 * 3);
	for (let i = 0; i < data.length; i++) data[i] = (i + (i % 977) * 3) % 256;
	return sharp(data, { raw: { width: 1400, height: 900, channels: 3 } })
		.jpeg()
		.toBuffer();
};

type Part = [name: string, data: Uint8Array | string, type?: string, filename?: string];

const form = (parts: Part[]) => () => {
	const body = new FormData();
	for (const [name, data, type, filename = 'p.jpg'] of parts) {
		if (typeof data === 'string' && type === undefined) body.append(name, data);
		else body.append(name, new File([data as BlobPart], filename, { type }));
	}
	return body;
};

const upload = (t: Scenario, user: User | null, parts: Part[], status: number) =>
	t.req(user, 'POST', '/api/ai-tasks/photo', {
		raw: form(parts),
		status,
		mask: ['photoUrl'],
		replace: [[/"\/uploads\/[^"]+"/g, '"<upload>"']]
	});

scenario(
	'ai tasks: auto log and review',
	async (t) => {
		const auto = await claudeUser(t, { autoLog: true });
		const review = await claudeUser(t, { locale: 'de' });
		conversations(t, {
			'meal-auto': [
				[use('search_foods', { query: 'a', limit: null }), use('list_recipes', { query: '' })],
				[use('log_food', quick('Soup', 300))],
				done()
			],
			'meal-review': [[use('log_food', quick('Salad', 200))], done('Bitte bestätigen.')]
		});
		await t.req(auto, 'POST', '/api/ai-tasks', {
			body: { description: 'meal-auto', date },
			status: 201
		});
		await settled(t, auto);
		await t.req(auto, 'GET', '/api/ai-tasks');
		const made = await t.req(review, 'POST', '/api/ai-tasks', {
			body: { description: 'meal-review', date, mealType: 'dinner' },
			status: 201
		});
		await settled(t, review);
		await t.req(review, 'GET', '/api/ai-tasks', { query: { status: 'pending' } });
		await t.req(review, 'POST', `/api/ai-tasks/${made.ref('task.id')}/proposal/accept`);
		await t.req(review, 'GET', '/api/ai-tasks', { query: { acknowledged: 'false', limit: 5 } });
		t.upstreamCalls();
	},
	claude
);

scenario(
	'ai tasks: requests',
	async (t) => {
		const user = await t.user({ empty: true });
		const other = await t.user({ empty: true });
		for (const query of [
			{},
			{ status: 'pending', limit: 1, offset: 0 },
			{ acknowledged: 'yes' },
			{ status: 'completed', acknowledged: '0' }
		]) {
			await t.req(user, 'GET', '/api/ai-tasks', { query });
		}
		for (const query of [{ status: 'x' }, { acknowledged: 'x' }, { limit: 0 }, { offset: -1 }]) {
			await t.req(user, 'GET', '/api/ai-tasks', { query, status: 400 });
		}
		await t.req(null, 'GET', '/api/ai-tasks', { status: 401 });
		await t.req(null, 'POST', '/api/ai-tasks', { body: {}, status: 401 });
		await t.req(null, 'PATCH', '/api/ai-tasks/x', { body: {}, status: 401 });
		await t.req(null, 'DELETE', '/api/ai-tasks/x', { status: 401 });
		await t.req(null, 'POST', '/api/ai-tasks/x/replies', { body: {}, status: 401 });
		await t.req(null, 'POST', '/api/ai-tasks/acknowledge', { body: {}, status: 401 });
		for (const body of [{}, { date }, { description: 'x', date: 'today' }, null, [], 'x']) {
			await t.req(user, 'POST', '/api/ai-tasks', { body, status: 400 });
		}
		await t.req(user, 'POST', '/api/ai-tasks', { raw: '{', status: 400 });
		const made = await t.req(user, 'POST', '/api/ai-tasks', {
			body: { description: 'soup', date, mealType: 'lunch', source: 'web' },
			headers: { 'idempotency-key': 'k1' },
			status: 201
		});
		await t.req(user, 'POST', '/api/ai-tasks', {
			body: { description: 'soup', date, mealType: 'lunch', source: 'web' },
			headers: { 'idempotency-key': 'k1' },
			status: 201
		});
		// The same key for another request is refused.
		await t.req(user, 'POST', '/api/ai-tasks/acknowledge', {
			body: {},
			headers: { 'idempotency-key': 'k1' },
			status: 422
		});
		const task = `/api/ai-tasks/${made.ref('task.id')}`;
		await t.req(user, 'PATCH', task, { body: { description: 'stew' } });
		await t.req(user, 'PATCH', task, { body: { status: 'pending' } });
		await t.req(user, 'PATCH', task, { body: {} });
		await t.req(user, 'PATCH', task, { body: [], status: 400 });
		await t.req(user, 'PATCH', task, { body: { status: 'nope' }, status: 400 });
		await t.req(user, 'PATCH', task, {
			body: { description: 'old' },
			headers: { 'x-client-edited-at': '2020-01-01T00:00:00Z' },
			status: 409
		});
		await t.req(user, 'PATCH', task, {
			body: { status: 'completed', resultSummary: 'by hand', acknowledged: true }
		});
		await t.req(other, 'PATCH', task, { body: { description: 'theirs' }, status: 404 });
		await t.req(user, 'PATCH', `/api/ai-tasks/${MISSING}`, { body: {}, status: 404 });
		await t.req(user, 'PATCH', '/api/ai-tasks/nope', { body: {}, status: 400 });
		await t.req(user, 'POST', `${task}/replies`, { body: { text: 'hi' }, status: 409 });
		await t.req(user, 'POST', `${task}/replies`, { body: { text: '  ' }, status: 400 });
		await t.req(user, 'POST', `${task}/replies`, { raw: '{', status: 400 });
		await t.req(user, 'POST', `/api/ai-tasks/${MISSING}/replies`, {
			body: { text: 'hi' },
			status: 404
		});
		await t.req(null, 'POST', `${task}/replies`, { body: { text: 'hi' }, status: 401 });
		await t.req(user, 'POST', `${task}/proposal/accept`, { status: 404 });
		await t.req(user, 'POST', '/api/ai-tasks/nope/proposal/accept', { status: 400 });
		for (const body of [
			{},
			null,
			{ ids: [] },
			{ replyIds: [] },
			{ ids: [MISSING], replyIds: [] }
		]) {
			await t.req(user, 'POST', '/api/ai-tasks/acknowledge', { body });
		}
		await t.req(user, 'POST', '/api/ai-tasks/acknowledge', {
			body: { ids: [made.ref('task.id')], replyIds: [MISSING] }
		});
		await t.req(user, 'POST', '/api/ai-tasks/acknowledge', { body: { ids: 'x' }, status: 400 });
		await t.req(user, 'POST', '/api/ai-tasks/acknowledge', { raw: '', status: 400 });
		await t.req(user, 'DELETE', task, { status: 204 });
		await t.req(user, 'DELETE', task, { status: 204 });
		await t.req(other, 'DELETE', '/api/ai-tasks/nope', { status: 400 });
	},
	{ refusals: true }
);

scenario(
	'ai tasks: photos',
	async (t) => {
		const user = await claudeUser(t, { empty: true, autoLog: true });
		const photo = await jpeg();
		await upload(t, null, [['photo', photo, 'image/jpeg']], 401);
		await upload(t, user, [['image', photo, 'image/jpeg']], 400);
		await upload(t, user, [['photo', 'text']], 400);
		await upload(t, user, [['photo', photo, 'text/plain']], 201);
		await upload(t, user, [['photo', photo, 'text/plain', 'notes.txt']], 400);
		await upload(t, user, [['photo', new Uint8Array(10 * 1024 * 1024 + 1), 'image/jpeg']], 400);
		await upload(t, user, [['photo', new Uint8Array(5), 'image/jpeg']], 400);
		await upload(t, user, new Array<Part>(11).fill(['photo', photo, 'image/jpeg']), 400);
		await t.req(user, 'POST', '/api/ai-tasks/photo', { body: {}, status: 400 });
		const sent = await upload(
			t,
			user,
			[
				['photo', photo, 'image/jpeg'],
				['photo', photo, 'image/jpeg']
			],
			201
		);
		conversations(t, { 'with-photos': [done('Seen.')] });
		await t.req(user, 'POST', '/api/ai-tasks', {
			body: {
				description: 'with-photos',
				date,
				photoUrls: [sent.ref('photoUrls.0'), sent.ref('photoUrls.1'), '/uploads/0000.webp']
			},
			status: 201,
			replace: [[/"\/uploads\/[^"]+"/g, '"<upload>"']]
		});
		await settled(t, user);
		t.upstreamCalls();
	},
	claude
);
