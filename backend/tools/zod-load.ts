import { readdirSync } from 'node:fs';
import { join } from 'node:path';

export const root = join(import.meta.dir, '../..');

process.env.DATABASE_URL ??= 'postgres://user:password@127.0.0.1:1/unused';
process.env.SESSION_SECRET ??= 'x'.repeat(64);
process.env.PUBLIC_APP_URL ??= 'http://localhost:5173';

// superRefine wraps the user's function in a closure that cannot be read back.
Bun.plugin({
	name: 'zod-super-refine',
	setup(build) {
		// The messages only exist inside Vite, and no schema reads one.
		build.onLoad({ filter: /src\/lib\/paraglide\/messages\.js$/ }, () => ({
			contents: 'export const m = {};',
			loader: 'js'
		}));
		build.onLoad({ filter: /zod\/v4\/core\/api\.js$/ }, async ({ path }) => {
			const source = await Bun.file(path).text();
			const marker = 'return fn(payload.value, payload);\n    }, params);';
			if (!source.includes(marker)) throw new Error('zod superRefine changed');
			return {
				contents: source.replace(marker, `${marker}\n    ch._zod.userFn = fn;`),
				loader: 'js'
			};
		});
	}
});

export type Schema = { _zod: { def: any; [key: string]: any }; [key: string]: any };

const isSchema = (value: unknown): value is Schema =>
	!!value && typeof value === 'object' && !!(value as Schema)._zod?.def?.type;

/** Every exported request schema, keyed by the name Go parses it with. */
export async function loadSchemas(): Promise<Map<string, Schema>> {
	const schemas = new Map<string, Schema>();
	const owners = new Map<string, unknown>();
	const add = (name: string, schema: Schema, file: string) => {
		const owner = owners.get(name);
		if (owner === schema) return;
		if (owner) name = `${file}:${name}`;
		owners.set(name, schema);
		schemas.set(name, schema);
	};

	const dir = join(root, 'src/lib/server/validation');
	for (const file of readdirSync(dir).sort()) {
		if (!file.endsWith('.ts') || file === 'index.ts') continue;
		const module = await import(join(dir, file));
		for (const name of Object.keys(module).sort()) {
			if (isSchema(module[name])) add(name, module[name], file.slice(0, -3));
		}
	}

	const { createMcpServer } = await import(join(root, 'src/lib/server/mcp/server.ts'));
	const server = createMcpServer('00000000-0000-4000-8000-000000000000');
	const tools = server._registeredTools as Record<
		string,
		{ inputSchema?: Schema; outputSchema?: Schema }
	>;
	for (const [name, tool] of Object.entries(tools)) {
		if (tool.inputSchema) add(`mcp:${name}`, tool.inputSchema, 'mcp');
		if (tool.outputSchema) add(`mcp-output:${name}`, tool.outputSchema, 'mcp-output');
	}
	const prompts = server._registeredPrompts as Record<string, { argsSchema?: Schema }>;
	for (const [name, prompt] of Object.entries(prompts)) {
		if (prompt.argsSchema) add(`mcp-prompt:${name}`, prompt.argsSchema, 'mcp-prompt');
	}
	return schemas;
}

/** Private to meal-plan.ts and shopping-list.ts, so they are built again here as they are there. */
export async function addPrivateSchemas(schemas: Map<string, Schema>) {
	const { z } = await import('zod');
	const item = (name: string) => schemas.get(name) as any;
	schemas.set(
		'plannedMealsSchema',
		z.object({ meals: z.array(item('plannedMealUpsertSchema')).min(1).max(50) }) as any
	);
	schemas.set(
		'textsSchema',
		z.object({ items: z.array(z.string().trim().min(1).max(200)).min(1).max(50) }) as any
	);
	schemas.set('shoppingItemsSchema', z.array(item('shoppingItemUpsertSchema')) as any);
	await addTaskToolSchemas(schemas);
	const { PREVIEW_SCHEMAS } = await import(join(root, 'src/lib/server/claude/chat/previews.ts'));
	for (const [name, schema] of Object.entries(PREVIEW_SCHEMAS)) {
		schemas.set(`chat:${name}`, schema as unknown as Schema);
	}
}

/**
 * The inputs of the tools of an AI task and of a correction. The latter's are
 * private to correction-tools.ts, so they are built again here as they are there,
 * without the transform that turns absent nutrients into none.
 */
async function addTaskToolSchemas(schemas: Map<string, Schema>) {
	const { z } = await import('zod');
	const { inputSchemas, optionalNumber, NUTRIENT_KEYS } = await import(
		join(root, 'src/lib/server/claude/tasks/tools.ts')
	);
	for (const [name, schema] of Object.entries(inputSchemas)) {
		schemas.set(`task:${name}`, schema as Schema);
	}
	const correction = {
		get_task_entries: z.object({}),
		update_entry: z.strictObject({
			entryId: z.string().uuid(),
			servings: z.number().positive().nullish(),
			foodId: z.string().uuid().nullish(),
			mealType: z.string().min(1).max(50).nullish(),
			eatenAt: z.string().max(64).nullish(),
			quickName: z.string().min(1).max(200).nullish(),
			quickCalories: optionalNumber,
			quickProtein: optionalNumber,
			quickCarbs: optionalNumber,
			quickFat: optionalNumber,
			quickFiber: optionalNumber
		}),
		delete_entry: z.object({ entryId: z.string().uuid() }),
		update_food: z.strictObject({
			foodId: z.string().uuid(),
			name: z.string().nullish(),
			brand: z.string().nullish(),
			servingSize: z.number().nullish(),
			servingUnit: z.string().nullish(),
			calories: z.number().nullish(),
			protein: z.number().nullish(),
			carbs: z.number().nullish(),
			fat: z.number().nullish(),
			fiber: z.number().nullish(),
			nutrients: z
				.array(
					z.object({
						nutrient: z.enum(NUTRIENT_KEYS as [string, ...string[]]),
						amount: z.number().nullable()
					})
				)
				.nullish(),
			ingredientsText: z.string().nullish()
		}),
		reply_to_user: z.object({ message: z.string().trim().min(1).max(2000) }),
		log_food: z.strictObject(inputSchemas.log_food.omit({ quantityDescription: true }).shape)
	};
	for (const [name, schema] of Object.entries(correction)) {
		schemas.set(`correction:${name}`, schema as unknown as Schema);
	}
	schemas.set('task:eatenAt', z.string().datetime({ offset: true }) as unknown as Schema);
}
