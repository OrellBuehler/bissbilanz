/**
 * The documented rules a Messages API request's history must follow, checked
 * the way a mock API would reject it with a 400:
 *
 * - Consecutive user or assistant turns are combined into one turn.
 * - A text block is never empty (TextBlockParam.text, minLength 1).
 * - Every client tool_use is answered by one tool_result in the next user turn,
 *   and the tool_result blocks come before anything else in it.
 * - A tool_result answers a tool_use of the turn right before it.
 * - A server tool call still waiting for the API to run it (no result block in
 *   its turn or a later one: the answer that ran it opens with the result) may
 *   only be followed by a last turn of tool_result blocks, and its tool has to
 *   be in the request ("… but no `web_fetch` tool was provided"), when tools
 *   are given. Web search and fetch from 2026 on bring code execution along.
 * - The history ends with a user turn: Claude 4.6 and later reject a prefilled
 *   assistant turn. A paused turn (a waiting server tool, no client call
 *   waiting) is the one assistant turn a request may end with.
 */
import type Anthropic from '@anthropic-ai/sdk';

type Block = Anthropic.ContentBlockParam;

const blocksOf = (message: Anthropic.MessageParam): Block[] =>
	typeof message.content === 'string' ? [{ type: 'text', text: message.content }] : message.content;

const answeredId = (block: Block): string | null =>
	'tool_use_id' in block && typeof block.tool_use_id === 'string' ? block.tool_use_id : null;

export function messagesApiViolations(
	messages: Anthropic.MessageParam[],
	tools?: Anthropic.MessageCreateParams['tools']
): string[] {
	const provided = tools && new Set(tools.flatMap((tool) => ('name' in tool ? [tool.name] : [])));
	if (tools?.some((tool) => 'type' in tool && /^web_(search|fetch)_2026/.test(tool.type ?? ''))) {
		provided!.add('code_execution');
	}
	const turns: { role: string; blocks: Block[] }[] = [];
	for (const message of messages) {
		const last = turns[turns.length - 1];
		if (last?.role === message.role) last.blocks.push(...blocksOf(message));
		else turns.push({ role: message.role, blocks: [...blocksOf(message)] });
	}
	const answered = new Set(turns.flatMap((turn) => turn.blocks.map(answeredId)));
	const violations: string[] = [];
	if (turns[0]?.role !== 'user') violations.push('the history does not start with a user turn');
	turns.forEach((turn, index) => {
		for (const block of turn.blocks) {
			if (block.type === 'text' && block.text.length === 0) {
				violations.push(`turn ${index}: empty text block`);
			}
		}
		if (turn.role === 'user') {
			if (index === 0) {
				for (const block of turn.blocks) {
					if (block.type === 'tool_result') {
						violations.push(`turn 0: tool_result ${block.tool_use_id} answers no tool_use`);
					}
				}
			}
			return;
		}
		const calls = turn.blocks.flatMap((block) => (block.type === 'tool_use' ? [block.id] : []));
		const waiting = turn.blocks.flatMap((block) =>
			block.type === 'server_tool_use' && !answered.has(block.id) ? [block.id] : []
		);
		for (const block of turn.blocks) {
			if (block.type === 'server_tool_use' && waiting.includes(block.id) && provided) {
				if (!provided.has(block.name)) {
					violations.push(
						`server tool ${block.id} is waiting but no ${block.name} tool was provided`
					);
				}
			}
		}
		const next = turns[index + 1];
		if (!next) {
			for (const id of calls) violations.push(`tool_use ${id} has no tool_result`);
			if (calls.length === 0 && waiting.length === 0) {
				violations.push('the history ends with an assistant turn (prefill)');
			}
			return;
		}
		const firstOther = next.blocks.findIndex((block) => block.type !== 'tool_result');
		const results = next.blocks.flatMap((block, position) =>
			block.type === 'tool_result' ? [{ id: block.tool_use_id, position }] : []
		);
		const seen = new Set<string>();
		for (const { id, position } of results) {
			if (!calls.includes(id)) violations.push(`turn ${index + 1}: unexpected tool_result ${id}`);
			else if (seen.has(id)) violations.push(`turn ${index + 1}: duplicate tool_result ${id}`);
			if (firstOther !== -1 && position > firstOther) {
				violations.push(`turn ${index + 1}: tool_result ${id} after other content`);
			}
			seen.add(id);
		}
		for (const id of calls) {
			if (!seen.has(id)) violations.push(`tool_use ${id} has no tool_result`);
		}
		if (waiting.length > 0 && (firstOther !== -1 || index + 2 < turns.length)) {
			violations.push(
				`turn ${index + 1}: server tool ${waiting.join(', ')} is waiting but more than tool results follow`
			);
		}
	});
	return violations;
}
