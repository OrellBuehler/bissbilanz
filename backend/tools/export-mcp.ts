/**
 * What the MCP server lists, recorded from the SDK as a client gets it:
 *
 *   bun backend/tools/export-mcp.ts
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { root } from './zod-load';

const { createMcpServer } = await import(join(root, 'src/lib/server/mcp/server.ts'));
const { listMcpTools } = await import(join(root, 'src/lib/server/claude/chat/tools.ts'));

const user = '00000000-0000-4000-8000-000000000000';
const answers: any[] = [];
const transport: any = {
	start: async () => {},
	close: async () => {},
	send: async (message: any) => answers.push(message)
};
await createMcpServer(user).connect(transport);

const ask = async (method: string, params?: object) => {
	const id = answers.length + 1;
	transport.onmessage({ jsonrpc: '2.0', id, method, params });
	while (answers.length < id) await Bun.sleep(1);
	const answer = answers[id - 1];
	if (!answer.result) throw new Error(`${method}: ${JSON.stringify(answer.error)}`);
	return answer.result;
};

const initialize = await ask('initialize', {
	protocolVersion: '',
	capabilities: {},
	clientInfo: { name: 'export', version: '0' }
});
const definitions = {
	initialize,
	tools: await ask('tools/list'),
	prompts: await ask('prompts/list'),
	resources: await ask('resources/list'),
	resourceTemplates: await ask('resources/templates/list'),
	// What the SDK's client makes of the tools: its schema orders the keys anew.
	clientTools: await listMcpTools()
};
writeFileSync(
	join(root, 'backend/internal/mcp/definitions.json'),
	JSON.stringify(definitions) + '\n'
);
console.log(`mcp: ${definitions.tools.tools.length} tools`);
process.exit(0);
