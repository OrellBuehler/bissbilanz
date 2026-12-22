import { describe, expect, test } from 'vitest';
import {
	adminAiModelCreateSchema,
	adminAiModelIdSchema,
	adminAiModelUpdateSchema,
	adminClaudeAccessUpdateSchema
} from '$lib/server/validation/admin';

const messagesOf = (result: { success: boolean; error?: { issues: { message: string }[] } }) =>
	result.error?.issues.map((issue) => issue.message) ?? [];

describe('adminClaudeAccessUpdateSchema models', () => {
	test.each([
		['an Anthropic model', { model: 'claude-haiku-5-5' }],
		['an OpenRouter model', { model: 'openrouter:openai/gpt-5-mini' }],
		['an OpenRouter variant', { model: 'openrouter:meta-llama/llama-3.3-70b-instruct:free' }],
		['an OpenRouter task model', { taskModel: 'openrouter:google/gemini-2.5-flash' }],
		['an Anthropic task model', { taskModel: 'claude-haiku-5-5' }],
		['no task model', { taskModel: null }],
		['no model', { model: null }],
		['both models', { model: 'claude-opus-5-5', taskModel: 'openrouter:openai/gpt-5-mini' }],
		['a model with the other fields', { enabled: true, note: 'friend', model: 'claude-haiku-5-5' }]
	])('accepts %s', (_name, body) => {
		const result = adminClaudeAccessUpdateSchema.safeParse(body);
		expect(result.success).toBe(true);
		expect(result.data).toEqual(body);
	});

	test.each([
		['an unknown model', { model: 'gpt-5' }],
		['an OpenRouter model with :online', { model: 'openrouter:openai/gpt-5:online' }],
		['an OpenRouter model without an author', { model: 'openrouter:gpt-5' }],
		['an OpenRouter model in uppercase', { model: 'openrouter:OpenAI/GPT-5' }],
		['an empty model', { model: '' }],
		['an unknown task model', { taskModel: 'nope' }],
		['a bare slug as task model', { taskModel: 'google/gemini-2.5-flash' }],
		['a task model with :online', { taskModel: 'openrouter:google/gemini-2.5-flash:online' }],
		['a model that is not a string', { model: 5 }],
		['a task model that is not a string', { taskModel: false }]
	])('rejects %s', (_name, body) => {
		const result = adminClaudeAccessUpdateSchema.safeParse(body);
		expect(result.success).toBe(false);
	});

	test('names the field and the reason for an unknown model', () => {
		const result = adminClaudeAccessUpdateSchema.safeParse({ model: 'gpt-5' });
		expect(result.error?.issues[0]).toMatchObject({ path: ['model'], message: 'Unknown model' });
		const task = adminClaudeAccessUpdateSchema.safeParse({ taskModel: 'nope' });
		expect(task.error?.issues[0]).toMatchObject({ path: ['taskModel'], message: 'Unknown model' });
	});

	test.each([
		[
			'an ordered list',
			{
				model: 'claude-opus-5-5',
				fallbackModels: ['openrouter:openai/gpt-5-mini', 'claude-haiku-5-5']
			}
		],
		['a task list', { taskModel: 'claude-opus-5-5', taskFallbackModels: ['claude-haiku-5-5'] }],
		['fallbacks alone', { fallbackModels: ['claude-haiku-5-5'] }],
		['no fallbacks', { fallbackModels: [] }]
	])('accepts %s', (_name, body) => {
		expect(adminClaudeAccessUpdateSchema.safeParse(body).data).toEqual(body);
	});

	test.each([
		['an unknown fallback', { fallbackModels: ['gpt-5'] }],
		['a fallback that is null', { fallbackModels: [null] }],
		['no list', { taskFallbackModels: null }],
		['a fifth fallback', { fallbackModels: Array(5).fill('claude-haiku-5-5') }]
	])('rejects %s', (_name, body) => {
		expect(adminClaudeAccessUpdateSchema.safeParse(body).success).toBe(false);
	});

	test('needs at least one field', () => {
		const result = adminClaudeAccessUpdateSchema.safeParse({});
		expect(result.success).toBe(false);
		expect(messagesOf(result)).toEqual(['At least one field is required']);
	});

	test('a task model alone counts as a field', () => {
		expect(adminClaudeAccessUpdateSchema.safeParse({ taskModel: null }).success).toBe(true);
	});
});

describe('adminAiModelCreateSchema', () => {
	test.each([
		['openai/gpt-5-mini'],
		['openai/gpt-4o'],
		['google/gemini-2.5-flash'],
		['meta-llama/llama-3.3-70b-instruct:free'],
		['deepseek/deepseek-chat-v3.1'],
		['x-ai/grok-4'],
		['anthropic/claude-3.5-sonnet'],
		['qwen/qwen3-coder:exacto'],
		['0x/model.v2_a']
	])('accepts %s', (slug) => {
		const result = adminAiModelCreateSchema.safeParse({ slug });
		expect(result.success).toBe(true);
		expect(result.data).toEqual({ slug });
	});

	test('trims the slug', () => {
		expect(adminAiModelCreateSchema.parse({ slug: '  openai/gpt-5-mini \n' })).toEqual({
			slug: 'openai/gpt-5-mini'
		});
	});

	test.each([
		['uppercase letters', 'OpenAI/GPT-5'],
		['a missing author', 'gpt-5-mini'],
		['a missing model', 'openai/'],
		['a missing author before the slash', '/gpt-5-mini'],
		['an :online variant', 'openai/gpt-5-mini:online'],
		['an :online variant of a free model', 'meta-llama/llama-3.3-70b-instruct:free:online'],
		['an uppercase variant', 'openai/gpt-5-mini:Free'],
		['a second slash', 'openai/gpt/5'],
		['a space', 'openai/gpt 5'],
		['a catalog id', 'openrouter:openai/gpt-5-mini'],
		['a leading dash', '-openai/gpt-5'],
		['an empty slug', ''],
		['a blank slug', '   '],
		['a slug over 200 characters', `openai/${'a'.repeat(200)}`]
	])('rejects %s', (_name, slug) => {
		const result = adminAiModelCreateSchema.safeParse({ slug });
		expect(result.success).toBe(false);
	});

	test('explains what a slug looks like', () => {
		const result = adminAiModelCreateSchema.safeParse({ slug: 'gpt-5' });
		expect(messagesOf(result)).toEqual([
			'Use an OpenRouter model id such as openai/gpt-5-mini (no :online)'
		]);
	});

	test('needs a string slug', () => {
		expect(adminAiModelCreateSchema.safeParse({}).success).toBe(false);
		expect(adminAiModelCreateSchema.safeParse({ slug: null }).success).toBe(false);
		expect(adminAiModelCreateSchema.safeParse({ slug: 5 }).success).toBe(false);
	});
});

describe('adminAiModelIdSchema', () => {
	test.each(['openrouter:openai/gpt-5-mini', 'openrouter:meta-llama/llama-3.3-70b-instruct:free'])(
		'accepts %s',
		(id) => {
			expect(adminAiModelIdSchema.parse({ id })).toEqual({ id });
		}
	);

	test.each([
		'claude-opus-5-5',
		'openai/gpt-5-mini',
		'openrouter:gpt-5-mini',
		'openrouter:openai/gpt-5-mini:online',
		'openrouter:',
		''
	])('rejects %j', (id) => {
		const result = adminAiModelIdSchema.safeParse({ id });
		expect(result.success).toBe(false);
		expect(messagesOf(result)).toEqual(['Unknown model']);
	});

	test('needs an id', () => {
		expect(adminAiModelIdSchema.safeParse({}).success).toBe(false);
	});
});

describe('adminAiModelUpdateSchema', () => {
	const id = 'openrouter:openai/gpt-5-mini';

	test.each([
		['disabling', { enabled: false }],
		['enabling', { enabled: true }],
		['a label', { label: 'GPT-5 mini' }],
		['an input price', { inputUsdPerMtok: 0.25 }],
		['an output price', { outputUsdPerMtok: 2 }],
		['a cache read price', { cacheReadUsdPerMtok: 0.025 }],
		['a cache write price', { cacheWriteUsdPerMtok: 0.25 }],
		[
			'every field',
			{
				enabled: true,
				label: 'GPT-5 mini',
				inputUsdPerMtok: 0.25,
				outputUsdPerMtok: 2,
				cacheReadUsdPerMtok: 0.025,
				cacheWriteUsdPerMtok: 0.25
			}
		]
	])('accepts %s', (_name, patch) => {
		const result = adminAiModelUpdateSchema.safeParse({ id, ...patch });
		expect(result.success).toBe(true);
		expect(result.data).toEqual({ id, ...patch });
	});

	test('needs at least one field besides the id', () => {
		const result = adminAiModelUpdateSchema.safeParse({ id });
		expect(result.success).toBe(false);
		expect(messagesOf(result)).toEqual(['At least one field is required']);
	});

	test('a price of zero is a field', () => {
		expect(adminAiModelUpdateSchema.safeParse({ id, inputUsdPerMtok: 0 }).success).toBe(true);
	});

	test('a disabled flag is a field', () => {
		expect(adminAiModelUpdateSchema.safeParse({ id, enabled: false }).success).toBe(true);
	});

	test.each([
		['an Anthropic id', 'claude-opus-5-5'],
		['a bare slug', 'openai/gpt-5-mini'],
		['an :online id', 'openrouter:openai/gpt-5-mini:online'],
		['an empty id', '']
	])('rejects %s', (_name, badId) => {
		const result = adminAiModelUpdateSchema.safeParse({ id: badId, enabled: false });
		expect(result.success).toBe(false);
		expect(result.error?.issues[0]).toMatchObject({ path: ['id'], message: 'Unknown model' });
	});

	test('needs an id', () => {
		expect(adminAiModelUpdateSchema.safeParse({ enabled: false }).success).toBe(false);
	});

	test.each(['inputUsdPerMtok', 'outputUsdPerMtok', 'cacheReadUsdPerMtok', 'cacheWriteUsdPerMtok'])(
		'%s accepts 0 and 10000 and rejects anything outside',
		(field) => {
			expect(adminAiModelUpdateSchema.safeParse({ id, [field]: 0 }).success).toBe(true);
			expect(adminAiModelUpdateSchema.safeParse({ id, [field]: 0.075 }).success).toBe(true);
			expect(adminAiModelUpdateSchema.safeParse({ id, [field]: 10_000 }).success).toBe(true);
			expect(adminAiModelUpdateSchema.safeParse({ id, [field]: -0.000001 }).success).toBe(false);
			expect(adminAiModelUpdateSchema.safeParse({ id, [field]: -1 }).success).toBe(false);
			expect(adminAiModelUpdateSchema.safeParse({ id, [field]: 10_000.01 }).success).toBe(false);
			expect(adminAiModelUpdateSchema.safeParse({ id, [field]: '2.5' }).success).toBe(false);
			expect(adminAiModelUpdateSchema.safeParse({ id, [field]: null }).success).toBe(false);
			expect(adminAiModelUpdateSchema.safeParse({ id, [field]: Infinity }).success).toBe(false);
			expect(adminAiModelUpdateSchema.safeParse({ id, [field]: NaN }).success).toBe(false);
		}
	);

	test('trims the label and rejects a blank or oversized one', () => {
		expect(adminAiModelUpdateSchema.parse({ id, label: '  GPT-5 mini  ' }).label).toBe(
			'GPT-5 mini'
		);
		expect(adminAiModelUpdateSchema.safeParse({ id, label: '   ' }).success).toBe(false);
		expect(adminAiModelUpdateSchema.safeParse({ id, label: '' }).success).toBe(false);
		expect(adminAiModelUpdateSchema.safeParse({ id, label: 'x'.repeat(120) }).success).toBe(true);
		expect(adminAiModelUpdateSchema.safeParse({ id, label: 'x'.repeat(121) }).success).toBe(false);
	});

	test('rejects an enabled flag that is not a boolean', () => {
		expect(adminAiModelUpdateSchema.safeParse({ id, enabled: 'true' }).success).toBe(false);
		expect(adminAiModelUpdateSchema.safeParse({ id, enabled: null }).success).toBe(false);
	});
});
