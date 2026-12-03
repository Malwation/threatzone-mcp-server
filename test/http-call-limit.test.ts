import * as assert from 'node:assert/strict';
import { after, before, beforeEach, mock, test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import type { RemoteSession, RemoteSessionState } from '../src/shared/remote-session.js';
import type { TransportMode } from '../src/shared/tool-context.js';
import type { VncSessionConfig } from '../src/vnc/protocol/protocol-types.js';
import { SessionManager } from '../src/vnc/protocol/session-manager.js';
import { HTTP_CALL_LIMIT_MS, registerVncTools } from '../src/vnc/register.js';
import { handleWaitForScreenChange } from '../src/vnc/tools/wait-for-screen-change.js';

/** An idle screen: no rect ever arrives, so every wait runs to its deadline. */
class IdleClient implements RemoteSession {
	state: RemoteSessionState = 'disconnected';
	screenSize = { width: 4, height: 4 };
	readonly serverName = 'QEMU (vm)';
	keys = 0;
	pointer = 0;

	constructor(readonly config: VncSessionConfig) {}

	async connect(): Promise<void> {
		this.state = 'connected';
	}
	disconnect(): void {
		this.state = 'disconnected';
	}
	onClose(): void {
		// The fake never closes.
	}
	async screenshot(): Promise<Buffer> {
		return Buffer.from('png');
	}
	waitForRect(timeoutMs: number): Promise<boolean> {
		return new Promise((resolve) => setTimeout(() => resolve(false), timeoutMs));
	}
	async capturePixels(): Promise<Buffer> {
		return Buffer.alloc(4 * 4 * 4);
	}
	sendKey(): void {
		this.keys++;
	}
	sendPointer(): void {
		this.pointer++;
	}
	requestFramebufferUpdate(): void {
		// Idle: nothing to send.
	}
}

let client: IdleClient;
const manager = new SessionManager({
	createClient: (config) => {
		client = new IdleClient(config);
		return client;
	},
});
const mcp: Partial<Record<TransportMode, Client>> = {};

async function call(mode: TransportMode, name: string, args: Record<string, unknown>) {
	try {
		const res = (await mcp[mode]?.callTool({
			name,
			arguments: { session_id: 's', ...args },
		})) as CallToolResult;
		const text = res.content.map((c) => (c.type === 'text' ? c.text : '')).join('\n');
		return { text, isError: res.isError === true };
	} catch (err) {
		// A schema rejection counts as an error result, whether the SDK throws or returns it.
		return { text: err instanceof Error ? err.message : String(err), isError: true };
	}
}

before(async () => {
	for (const mode of ['http', 'stdio'] as const) {
		const server = new McpServer({ name: 'test', version: '0.0.0' });
		registerVncTools(server, { transportMode: mode }, manager);
		const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
		await server.connect(serverSide);
		mcp[mode] = new Client({ name: 'test-client', version: '0.0.0' });
		await mcp[mode]?.connect(clientSide);
	}
});

beforeEach(async () => {
	await manager.connectVnc({ host: 'h', port: 1, sessionId: 's' });
});

after(async () => {
	manager.disconnectAll();
	for (const c of Object.values(mcp)) await c?.close();
});

test('HTTP: wait_for_screen_change rejects timeout_ms over the limit, stdio does not', async () => {
	const over = await call('http', 'wait_for_screen_change', { timeout_ms: HTTP_CALL_LIMIT_MS + 1 });
	assert.equal(over.isError, true);
	assert.match(over.text, /60000/);

	const { tools } = (await mcp.http?.listTools()) ?? { tools: [] };
	const wait = tools.find((t) => t.name === 'wait_for_screen_change');
	assert.match(wait?.description ?? '', /timeout_ms is at most 60000: to wait longer, call again/);
	const stdio = (await mcp.stdio?.listTools())?.tools.find(
		(t) => t.name === 'wait_for_screen_change',
	);
	assert.doesNotMatch(stdio?.description ?? '', /at most/);
});

test('HTTP: type_text and mouse_drag reject calls whose delays pass the limit, before any input', async () => {
	const text = await call('http', 'type_text', { text: 'a'.repeat(5001) });
	assert.equal(text.isError, true);
	assert.match(text.text, /would take about 61 s\. In HTTP mode one call must end within 60 s/);
	assert.equal(client.keys, 0);

	const drag = await call('http', 'mouse_drag', {
		startX: 0,
		startY: 0,
		endX: 3,
		endY: 3,
		steps: 1000,
		delay_ms: 61,
	});
	assert.equal(drag.isError, true);
	assert.match(drag.text, /would take about 61 s/);
	assert.equal(client.pointer, 0);

	const ok = await call('http', 'type_text', { text: 'abc', delay_ms: 0 });
	assert.equal(ok.isError, false, ok.text);
});

test('the schema maximum of the delay arguments is HTTP only', async () => {
	const maximum = async (mode: TransportMode, tool: string, arg: string) => {
		const tools = (await mcp[mode]?.listTools())?.tools ?? [];
		const props = tools.find((t) => t.name === tool)?.inputSchema.properties ?? {};
		return (props[arg] as { maximum?: number } | undefined)?.maximum;
	};
	for (const [tool, arg] of [
		['wait_for_screen_change', 'timeout_ms'],
		['type_text', 'delay_ms'],
		['mouse_drag', 'delay_ms'],
	] as const) {
		assert.equal(
			await maximum('http', tool, arg),
			HTTP_CALL_LIMIT_MS,
			`${tool}.${arg} in HTTP mode`,
		);
		assert.equal(await maximum('stdio', tool, arg), undefined, `${tool}.${arg} in stdio mode`);
	}
});

test('wait_for_screen_change at the HTTP limit ends at its deadline (mocked clock)', async () => {
	mock.timers.enable({ apis: ['setTimeout', 'Date'] });
	try {
		const started = Date.now();
		let result: CallToolResult | undefined;
		const waiting = handleWaitForScreenChange(
			{ session_id: 's', timeout_ms: HTTP_CALL_LIMIT_MS },
			manager,
		).then((r) => {
			result = r;
		});
		for (let i = 0; i < 120 && !result; i++) {
			mock.timers.tick(1000);
			// Lets the handler's promise chain run between ticks; setImmediate is not mocked.
			await new Promise((resolve) => setImmediate(resolve));
		}
		await waiting;
		const text = result?.content[0]?.type === 'text' ? result.content[0].text : '';
		assert.equal(
			text,
			`No screen change detected within ${HTTP_CALL_LIMIT_MS}ms (waited ${HTTP_CALL_LIMIT_MS}ms)`,
		);
		assert.equal(Date.now() - started, HTTP_CALL_LIMIT_MS);
	} finally {
		mock.timers.reset();
	}
});
