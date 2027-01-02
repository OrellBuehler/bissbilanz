import type Anthropic from '@anthropic-ai/sdk';
import { createHash } from 'node:crypto';
import { asc, eq, sql } from 'drizzle-orm';
import { getDB } from '../../db';
import type { TxOrDb } from '../../ownership';
import {
	chatConversations,
	chatPrompts,
	chatRawMessages,
	type ChatConversation
} from '../../schema';
import { loadTaskPhotos } from '../tasks/photos';
import { isWebFetchTool, taskServerTools } from '../models';
import {
	DEFAULT_ASSISTANT_OPTIONS,
	loadAssistantOptions,
	type AssistantOptions
} from '../assistant-options';
import { chatSystem, isStoredImage, wellFormedText, type StoredContentBlock } from './prompt';
import { chatToolDefinitions, listMcpTools } from './tools';

export type RawMessage = {
	role: 'user' | 'assistant';
	content: StoredContentBlock[];
	imageBytes?: number;
};

export async function loadRaw(db: TxOrDb, conversationId: string): Promise<RawMessage[]> {
	const rows = await db
		.select({ role: chatRawMessages.role, content: chatRawMessages.content })
		.from(chatRawMessages)
		.where(eq(chatRawMessages.conversationId, conversationId))
		.orderBy(asc(chatRawMessages.position));
	return rows.map((row) => ({
		role: row.role as RawMessage['role'],
		content: JSON.parse(row.content) as StoredContentBlock[]
	}));
}

export async function appendRaw(
	db: TxOrDb,
	conversationId: string,
	runId: string | null,
	messages: RawMessage[]
): Promise<void> {
	for (const message of messages) {
		const json = JSON.stringify(message.content);
		await db.execute(sql`
			INSERT INTO ${chatRawMessages} (conversation_id, position, role, content, run_id, bytes, image_bytes)
			SELECT ${conversationId}, coalesce(max(position), -1) + 1, ${message.role}, ${json}, ${runId}, ${Buffer.byteLength(json, 'utf8')}, ${message.imageBytes ?? 0}
			FROM ${chatRawMessages} WHERE conversation_id = ${conversationId}
		`);
	}
}

export async function transcriptSize(
	db: TxOrDb,
	conversationId: string
): Promise<{ bytes: number; imageBytes: number }> {
	const [row] = await db
		.select({
			bytes: sql<number>`coalesce(sum(${chatRawMessages.bytes}), 0)`.mapWith(Number),
			imageBytes: sql<number>`coalesce(sum(${chatRawMessages.imageBytes}), 0)`.mapWith(Number)
		})
		.from(chatRawMessages)
		.where(eq(chatRawMessages.conversationId, conversationId));
	return { bytes: row?.bytes ?? 0, imageBytes: row?.imageBytes ?? 0 };
}

const isToolUse = (block: unknown): block is Anthropic.ToolUseBlockParam =>
	!!block && typeof block === 'object' && (block as { type?: unknown }).type === 'tool_use';

export const toolUsesOf = (content: StoredContentBlock[]): Anthropic.ToolUseBlockParam[] =>
	content.filter(isToolUse);

/** The tool calls of the last assistant turn that no tool_result answers yet. */
export function danglingToolUses(raw: RawMessage[]): Anthropic.ToolUseBlockParam[] {
	const last = raw[raw.length - 1];
	if (!last || last.role !== 'assistant') return [];
	return toolUsesOf(last.content);
}

/**
 * Where the turn being answered starts: right after the last user message that
 * is more than tool results. Its thinking has to be sent back while its tool
 * calls are answered; the thinking of earlier turns may be left out.
 */
export function currentTurnStart(raw: RawMessage[]): number {
	for (let position = raw.length - 1; position >= 0; position--) {
		const message = raw[position]!;
		if (message.role === 'user' && message.content.some((block) => block.type !== 'tool_result')) {
			return position + 1;
		}
	}
	return 0;
}

export type ImageCache = Map<string, string | null>;

const isThinking = (block: StoredContentBlock) =>
	block.type === 'thinking' || block.type === 'redacted_thinking';

/** Whether a turn says anything the API can replay: an assistant turn of only thinking does not. */
export const hasReplayableContent = (message: RawMessage): boolean =>
	message.content.some((block) => message.role !== 'assistant' || !isThinking(block));

/** Whether a turn from position from up to (not including) to holds thinking. */
export const holdsThinking = (raw: RawMessage[], from: number, to: number): boolean =>
	raw.slice(from, to).some((message) => message.content.some(isThinking));

/**
 * The transcript as the API takes it: stored image references become base64
 * images, and thinking blocks of turns before stripThinkingBefore (bound to an
 * earlier prompt of the conversation) are left out, from the front only. A
 * turn left empty is skipped; the API joins the user turns around it.
 */
export async function hydrate(
	userId: string,
	raw: RawMessage[],
	images: ImageCache,
	stripThinkingBefore = 0
): Promise<{ messages: Anthropic.MessageParam[]; imageCount: number }> {
	const missing = [
		...new Set(
			raw.flatMap((message) => message.content.filter(isStoredImage).map((block) => block.upload))
		)
	].filter((upload) => !images.has(upload));
	if (missing.length > 0) {
		const loaded = await loadTaskPhotos(
			userId,
			missing.map((upload) => `/uploads/${upload}`)
		);
		missing.forEach((upload, index) => images.set(upload, loaded[index] ?? null));
	}
	let imageCount = 0;
	const messages = raw.flatMap((message, position): Anthropic.MessageParam[] => {
		let photo = 0;
		const kept =
			position < stripThinkingBefore
				? message.content.filter((block) => !isThinking(block))
				: message.content;
		if (kept.length === 0) return [];
		const content = kept.map((block): Anthropic.ContentBlockParam => {
			if (!isStoredImage(block)) return block;
			photo++;
			const data = images.get(block.upload);
			if (!data) return { type: 'text', text: `Photo ${photo} is unavailable.` };
			imageCount++;
			return { type: 'image', source: { type: 'base64', media_type: 'image/webp', data } };
		});
		return [{ role: message.role, content }];
	});
	return { messages, imageCount };
}

// What repairMessages changed in a rebuilt history.
export type HistoryRepair =
	| 'empty_text'
	| 'lone_surrogate'
	| 'orphan_tool_result'
	| 'tool_result_order'
	| 'missing_tool_result'
	| 'waiting_server_tool'
	| 'undefined_server_tool';

export type HistoryRepairs = Partial<Record<HistoryRepair, number>>;

/**
 * Whether a repair says that something went wrong. A server tool call is left
 * waiting whenever a run is stopped, fails or is overtaken by a new message
 * beside it, and the stored history keeps it, so every later run drops it again.
 */
export const isUnexpectedRepair = (repairs: HistoryRepairs): boolean =>
	Object.keys(repairs).some((kind) => kind !== 'waiting_server_tool');

export const MISSING_TOOL_RESULT =
	'Outcome unknown: no result was recorded for this call. Check the data before retrying.';

type Block = Anthropic.ContentBlockParam;
type Turn = { message: Anthropic.MessageParam; content: Block[] | string };

const count = (repairs: HistoryRepairs, kind: HistoryRepair, times = 1) => {
	if (times > 0) repairs[kind] = (repairs[kind] ?? 0) + times;
};

const blocksOf = (turn: Turn): Block[] =>
	typeof turn.content === 'string'
		? turn.content
			? [{ type: 'text', text: turn.content }]
			: []
		: turn.content;

const answeredId = (block: Block): string | null =>
	'tool_use_id' in block && typeof block.tool_use_id === 'string' ? block.tool_use_id : null;

function wellFormedResult(block: Anthropic.ToolResultBlockParam): Anthropic.ToolResultBlockParam {
	if (typeof block.content === 'string') {
		const content = wellFormedText(block.content);
		return content === block.content ? block : { ...block, content };
	}
	if (!block.content) return block;
	let changed = false;
	const content = block.content.map((part) => {
		if (part.type !== 'text' || wellFormedText(part.text) === part.text) return part;
		changed = true;
		return { ...part, text: wellFormedText(part.text) };
	});
	return changed ? { ...block, content } : block;
}

function cleanBlocks(blocks: Block[], repairs: HistoryRepairs): Block[] {
	return blocks.flatMap((block): Block[] => {
		if (block.type === 'text') {
			if (block.text === '') {
				count(repairs, 'empty_text');
				return [];
			}
			const text = wellFormedText(block.text);
			if (text === block.text) return [block];
			count(repairs, 'lone_surrogate');
			return [{ ...block, text }];
		}
		if (block.type !== 'tool_result') return [block];
		const fixed = wellFormedResult(block);
		if (fixed !== block) count(repairs, 'lone_surrogate');
		return [fixed];
	});
}

function groupsOf(turns: Turn[]): Turn[][] {
	const groups: Turn[][] = [];
	for (const turn of turns) {
		const last = groups[groups.length - 1];
		if (last && last[0]!.message.role === turn.message.role) last.push(turn);
		else groups.push([turn]);
	}
	return groups;
}

/**
 * Makes a user group answer exactly the client tool calls of the assistant
 * group before it: one tool_result each, ahead of any other content. A call
 * nothing answered gets an error result; a result for no call is dropped.
 */
function answerCalls(group: Turn[], calls: string[], repairs: HistoryRepairs): boolean {
	const expected = new Set(calls);
	const seen = new Set<string>();
	const results: Block[] = [];
	let dropped = 0;
	let ordered = true;
	let other = false;
	for (const block of group.flatMap(blocksOf)) {
		if (block.type !== 'tool_result') {
			other = true;
			continue;
		}
		if (!expected.has(block.tool_use_id) || seen.has(block.tool_use_id)) {
			dropped++;
			continue;
		}
		if (other) ordered = false;
		seen.add(block.tool_use_id);
		results.push(block);
	}
	const missing = calls.filter((id) => !seen.has(id));
	if (dropped === 0 && ordered && missing.length === 0) return false;
	count(repairs, 'orphan_tool_result', dropped);
	if (!ordered) count(repairs, 'tool_result_order');
	count(repairs, 'missing_tool_result', missing.length);
	const answers: Block[] = [
		...results,
		...missing.map((id): Anthropic.ToolResultBlockParam => ({
			type: 'tool_result',
			tool_use_id: id,
			content: MISSING_TOOL_RESULT,
			is_error: true
		}))
	];
	group.forEach((turn, index) => {
		const rest = blocksOf(turn).filter((block) => block.type !== 'tool_result');
		turn.content = index === 0 ? [...answers, ...rest] : rest;
	});
	return true;
}

/**
 * A server tool call still waiting for the API to run it can only be resumed by
 * a last user turn of only tool results and with its tool still in the request
 * (otherwise "… but no `web_fetch` tool was provided"); else the call is dropped.
 * The result of a resumed call opens the next assistant turn, so a call is
 * answered by a result anywhere in the history.
 */
function dropStuckServerCalls(
	group: Turn[],
	later: Turn[][],
	answered: ReadonlySet<string | null>,
	tools: ReadonlySet<string> | undefined,
	repairs: HistoryRepairs
): boolean {
	const blocks = group.flatMap(blocksOf);
	const followed =
		later.length > 1 || later[0]!.flatMap(blocksOf).some((block) => block.type !== 'tool_result');
	const stuck = new Map<string, HistoryRepair>();
	for (const block of blocks) {
		if (block.type !== 'server_tool_use' || answered.has(block.id)) continue;
		if (followed) stuck.set(block.id, 'waiting_server_tool');
		else if (tools && !tools.has(block.name)) stuck.set(block.id, 'undefined_server_tool');
	}
	if (stuck.size === 0) return false;
	for (const turn of group) {
		turn.content = blocksOf(turn).filter(
			(block) => block.type !== 'server_tool_use' || !stuck.has(block.id)
		);
	}
	for (const kind of stuck.values()) count(repairs, kind);
	return true;
}

function pairTurns(
	turns: Turn[],
	tools: ReadonlySet<string> | undefined,
	repairs: HistoryRepairs
): boolean {
	const groups = groupsOf(turns);
	const answered = new Set(turns.flatMap(blocksOf).map(answeredId));
	let changed = false;
	groups.forEach((group, index) => {
		if (group[0]!.message.role === 'user') {
			if (index === 0) changed = answerCalls(group, [], repairs) || changed;
			return;
		}
		const next = groups[index + 1];
		if (!next) return;
		changed =
			dropStuckServerCalls(group, groups.slice(index + 1), answered, tools, repairs) || changed;
		const calls = group
			.flatMap(blocksOf)
			.flatMap((block) => (block.type === 'tool_use' ? [block.id] : []));
		changed = answerCalls(next, calls, repairs) || changed;
	});
	return changed;
}

const sameContent = (content: Block[] | string, original: Anthropic.MessageParam['content']) =>
	content === original ||
	(Array.isArray(original) &&
		Array.isArray(content) &&
		content.length === original.length &&
		content.every((block, index) => block === original[index]));

/**
 * The rebuilt history as the Messages API accepts it. Each fix touches only
 * what the API rejects, so a valid history passes unchanged (its thinking
 * blocks keep the prefix they were made with), and the same history is always
 * repaired the same way: empty text blocks go, lone surrogate halves in text
 * and tool results become U+FFFD, every client tool call of an assistant turn
 * gets exactly one tool_result at the start of the next user turn (consecutive
 * turns of one role count as one, as the API joins them), and a server tool
 * call still waiting for the API to run it is dropped once anything but tool
 * results follows it or the request can no longer run it (its name is not in
 * tools, see callableToolNames). The calls of a last assistant turn are left as they are: a paused
 * turn ends a continuation on purpose.
 *
 * Thinking blocks are never changed. An empty text block dropped from the turn
 * being answered changes what its later thinking followed; the API rejects the
 * empty block itself, and the thinking of that turn has to be sent back while
 * its tool calls are answered, so there is nothing better to send.
 */
export function repairMessages(
	messages: Anthropic.MessageParam[],
	tools?: ReadonlySet<string>
): { messages: Anthropic.MessageParam[]; repairs: HistoryRepairs } {
	const repairs: HistoryRepairs = {};
	let turns: Turn[] = messages.map((message) => ({
		message,
		content:
			typeof message.content === 'string' ? message.content : cleanBlocks(message.content, repairs)
	}));
	for (let pass = 0; pass < 4; pass++) {
		turns = turns.filter((turn) => blocksOf(turn).length > 0);
		if (!pairTurns(turns, tools, repairs)) break;
	}
	turns = turns.filter((turn) => blocksOf(turn).length > 0);
	return {
		messages: turns.map(({ message, content }) =>
			sameContent(content, message.content)
				? message
				: ({ ...message, content } as Anthropic.MessageParam)
		),
		repairs
	};
}

export type PromptSnapshot = {
	id: string;
	system: Anthropic.TextBlockParam[];
	tools: Anthropic.ToolUnion[];
};

const promptId = (model: string, system: unknown, tools: unknown) =>
	createHash('sha256').update(JSON.stringify({ model, system, tools })).digest('hex');

export async function buildPromptSnapshot(
	model: string,
	options: AssistantOptions = DEFAULT_ASSISTANT_OPTIONS
): Promise<PromptSnapshot> {
	const tools: Anthropic.ToolUnion[] = [
		...taskServerTools(model, options.webResearch),
		...chatToolDefinitions(await listMcpTools())
	];
	const system = chatSystem(options, tools);
	return { id: promptId(model, system, tools), system, tools };
}

/** The same prompt without web fetch, from fromPosition on (not stored yet). */
export function withoutWebFetch(
	model: string,
	snapshot: PromptSnapshot,
	fromPosition: number
): PromptSnapshot & { fromPosition: number } {
	const tools = snapshot.tools.filter((tool) => !isWebFetchTool(tool));
	return {
		id: promptId(model, snapshot.system, tools),
		system: snapshot.system,
		tools,
		fromPosition
	};
}

/** Makes snapshot the prompt the conversation replays from fromPosition on. */
export async function storePromptSnapshot(
	conversationId: string,
	model: string,
	snapshot: PromptSnapshot,
	fromPosition: number,
	db: TxOrDb = getDB()
): Promise<void> {
	await db
		.insert(chatPrompts)
		.values({
			id: snapshot.id,
			model,
			system: JSON.stringify(snapshot.system),
			tools: JSON.stringify(snapshot.tools)
		})
		.onConflictDoNothing({ target: chatPrompts.id });
	await db
		.update(chatConversations)
		.set({ promptId: snapshot.id, promptFromPosition: fromPosition })
		.where(eq(chatConversations.id, conversationId));
}

/**
 * The prompt a conversation replays. It is frozen per conversation and model:
 * thinking blocks are bound to the system prompt and tools they were produced
 * with, so a deploy that changes either must not reach a running conversation.
 * A new model starts a new prompt at the current transcript length; thinking
 * blocks before it are no longer replayed. The user's assistant options are
 * read when the prompt is built, so changing one reaches new conversations only.
 */
export async function ensurePromptSnapshot(
	conversation: ChatConversation,
	model: string,
	options: { transcriptLength?: number } = {}
): Promise<PromptSnapshot & { fromPosition: number }> {
	const db = getDB();
	if (conversation.promptId) {
		const [stored] = await db
			.select()
			.from(chatPrompts)
			.where(eq(chatPrompts.id, conversation.promptId));
		if (stored && stored.model === model) {
			return {
				id: stored.id,
				system: JSON.parse(stored.system) as Anthropic.TextBlockParam[],
				tools: JSON.parse(stored.tools) as Anthropic.ToolUnion[],
				fromPosition: conversation.promptFromPosition
			};
		}
	}
	const snapshot = await buildPromptSnapshot(
		model,
		await loadAssistantOptions(conversation.userId)
	);
	const fromPosition = conversation.promptId ? (options.transcriptLength ?? 0) : 0;
	await storePromptSnapshot(conversation.id, model, snapshot, fromPosition);
	return { ...snapshot, fromPosition };
}

/** Breakpoints on the last tool, the system prompt and the newest user turn (3 of 4). */
export function withCacheBreakpoints(
	snapshot: PromptSnapshot,
	messages: Anthropic.MessageParam[]
): {
	system: Anthropic.TextBlockParam[];
	tools: Anthropic.ToolUnion[];
	messages: Anthropic.MessageParam[];
} {
	const cache = { type: 'ephemeral' as const };
	const tools = snapshot.tools.map((tool, index) =>
		index === snapshot.tools.length - 1
			? ({ ...tool, cache_control: cache } as Anthropic.ToolUnion)
			: tool
	);
	const system = snapshot.system.map((block, index) =>
		index === snapshot.system.length - 1 ? { ...block, cache_control: cache } : block
	);
	let lastUser = -1;
	messages.forEach((message, index) => {
		if (message.role === 'user') lastUser = index;
	});
	const withBreakpoint = messages.map((message, index) => {
		if (index !== lastUser || typeof message.content === 'string') return message;
		const blocks = [...message.content];
		const tail = blocks[blocks.length - 1];
		if (!tail) return message;
		blocks[blocks.length - 1] = { ...tail, cache_control: cache } as Anthropic.ContentBlockParam;
		return { ...message, content: blocks } as Anthropic.MessageParam;
	});
	return { system, tools, messages: withBreakpoint };
}
