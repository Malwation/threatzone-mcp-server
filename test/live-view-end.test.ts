import * as assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { type WebSocket, WebSocketServer } from 'ws';
import type { RemoteSession } from '../src/shared/remote-session.js';
import type { VncSessionConfig } from '../src/vnc/protocol/protocol-types.js';
import { SessionManager } from '../src/vnc/protocol/session-manager.js';
import { VncClient } from '../src/vnc/protocol/vnc-client.js';
import { registerVncTools } from '../src/vnc/register.js';

const UUID = '44444444-4444-4444-8444-444444444444';
const LIVE_TOKEN = 'gateway-live-token-fedcba9876543210';
const SESSION_ID = createHash('sha256').update(LIVE_TOKEN).digest('hex');

/** RFB ServerInit: 4x4, 32 bpp true color, named "QEMU (vm)". */
function serverInit(): Buffer {
	const name = Buffer.from('QEMU (vm)');
	const buf = Buffer.alloc(24 + name.length);
	buf.writeUInt16BE(4, 0);
	buf.writeUInt16BE(4, 2);
	buf[4] = 32;
	buf[5] = 24;
	buf[7] = 1;
	buf.writeUInt16BE(255, 8);
	buf.writeUInt16BE(255, 10);
	buf.writeUInt16BE(255, 12);
	buf[14] = 16;
	buf[15] = 8;
	buf.writeUInt32BE(name.length, 20);
	name.copy(buf, 24);
	return buf;
}

/** FramebufferUpdate with one raw 4x4 rect. */
function fullFrame(): Buffer {
	const head = Buffer.alloc(4 + 12);
	head.writeUInt16BE(1, 2);
	head.writeUInt16BE(4, 8);
	head.writeUInt16BE(4, 10);
	return Buffer.concat([head, Buffer.alloc(4 * 4 * 4)]);
}

/**
 * The live-view gateway. `accept`: RFB 3.8, security None; it answers a full (non-incremental) update
 * request and stays silent on incremental ones, like an idle QEMU. `refuse`: after the run ends, the
 * gateway accepts the WebSocket and closes it with 4502, as the live-view gateway does after the VM stops.
 */
let mode: 'accept' | 'refuse' = 'accept';
let upgrades = 0;
let onIncremental: (() => void) | null = null;
let onKey: (() => void) | null = null;
const gateway = new WebSocketServer({ port: 0, host: '127.0.0.1' });
gateway.on('connection', (ws: WebSocket) => {
	upgrades++;
	if (mode === 'refuse') {
		ws.close(4502, 'vnc connect failed');
		return;
	}
	let step = 0;
	ws.on('message', (data: Buffer) => {
		step++;
		if (step === 1) ws.send(Buffer.from([1, 1]));
		else if (step === 2) ws.send(Buffer.from([0, 0, 0, 0]));
		else if (step === 3) ws.send(serverInit());
		else if (data[0] === 3 && data.length === 10) {
			if (data[1] === 0) ws.send(fullFrame());
			else onIncremental?.();
		} else if (data[0] === 4) onKey?.();
	});
	ws.send(Buffer.from('RFB 003.008\n', 'ascii'));
});

let link = '';
const api = http.createServer((_req, res) => {
	res.writeHead(200, { 'Content-Type': 'application/json' });
	res.end(JSON.stringify({ state: 'running', vncAvailable: true, link, expiresAt: null }));
});

function createClient(config: VncSessionConfig): RemoteSession {
	return new VncClient(config, { connectTimeout: 5000, screenshotTimeout: 1000 });
}

let mcp: Client;
let manager: SessionManager;

async function call(name: string, args: Record<string, unknown>) {
	const res = (await mcp.callTool({ name, arguments: args })) as CallToolResult;
	const text = res.content.map((c) => (c.type === 'text' ? c.text : '')).join('\n');
	assert.ok(!text.includes(LIVE_TOKEN), 'no result holds the raw live-view token');
	return { text, isError: res.isError === true };
}

/** Closes the live socket at the first incremental update request, that is, inside the wait loop. */
function endRunDuringWait(code: number, reason: string, then: 'accept' | 'refuse'): void {
	onIncremental = () => {
		onIncremental = null;
		mode = then;
		for (const ws of gateway.clients) ws.close(code, reason);
	};
}

before(async () => {
	await once(gateway, 'listening');
	link = `ws://127.0.0.1:${(gateway.address() as AddressInfo).port}/cloudvnc?token=${LIVE_TOKEN}`;
	await new Promise<void>((resolve) => api.listen(0, '127.0.0.1', resolve));
	process.env.THREATZONE_API_BASE_URL = `http://127.0.0.1:${(api.address() as AddressInfo).port}/public-api`;
	process.env.THREATZONE_API_TOKEN = 'tz_test-token';

	manager = new SessionManager({ defaultSession: false, idleTimeoutMs: null, createClient });
	const server = new McpServer({ name: 'test', version: '0.0.0' });
	registerVncTools(server, { transportMode: 'http' }, manager);
	const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
	await server.connect(serverSide);
	mcp = new Client({ name: 'test-client', version: '0.0.0' });
	await mcp.connect(clientSide);
});

beforeEach(() => {
	mode = 'accept';
	upgrades = 0;
	manager.disconnectAll();
});

after(async () => {
	manager.disconnectAll();
	await mcp.close();
	for (const ws of gateway.clients) ws.terminate();
	gateway.close();
	api.close();
});

test('run ends during wait_for_screen_change: the call returns LIVE_VIEW_ENDED with the close code', async () => {
	assert.equal((await call('connect', { submission_uuid: UUID })).isError, false);
	endRunDuringWait(1000, 'run finished', 'refuse');

	const waited = await call('wait_for_screen_change', { session_id: SESSION_ID, timeout_ms: 3000 });
	assert.equal(waited.isError, true, waited.text);
	assert.match(waited.text, /live view of this session ended/);
	assert.match(waited.text, /code 4502 \(vnc connect failed\)/);
	assert.equal(upgrades, 2, 'the stored link is dialed once more');

	const gone = await call('screenshot', { session_id: SESSION_ID });
	assert.match(gone.text, /Session not found or ended/);
	assert.equal(upgrades, 2);
});

test('network blip during wait_for_screen_change: the call reconnects and runs again', async () => {
	assert.equal((await call('connect', { submission_uuid: UUID })).isError, false);
	endRunDuringWait(1001, 'going away', 'accept');

	const waited = await call('wait_for_screen_change', { session_id: SESSION_ID, timeout_ms: 1500 });
	assert.equal(waited.isError, false, waited.text);
	assert.match(waited.text, /No screen change detected within 1500ms/);
	assert.equal(upgrades, 2);

	const size = await call('get_screen_size', { session_id: SESSION_ID });
	assert.equal(size.text, '{"width":4,"height":4}');
});

test('network blip during type_text: the call returns CONNECTION_LOST, the session stays usable', async () => {
	assert.equal((await call('connect', { submission_uuid: UUID })).isError, false);
	onKey = () => {
		onKey = null;
		for (const ws of gateway.clients) ws.close(1001, 'going away');
	};

	const typed = await call('type_text', {
		session_id: SESSION_ID,
		text: 'abcdefghij',
		delay_ms: 50,
	});
	assert.equal(typed.isError, true);
	assert.match(typed.text, /connection closed during this call and is open again/);
	assert.equal(upgrades, 2, 'the input is not sent a second time');

	const size = await call('get_screen_size', { session_id: SESSION_ID });
	assert.equal(size.text, '{"width":4,"height":4}');
	assert.equal(upgrades, 2);
});
