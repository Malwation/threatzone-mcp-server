import * as assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { type WebSocket, WebSocketServer } from 'ws';
import type { Region, RemoteSession, RemoteSessionState } from '../src/shared/remote-session.js';
import type { VncSessionConfig } from '../src/vnc/protocol/protocol-types.js';
import { SessionManager } from '../src/vnc/protocol/session-manager.js';
import { VncClient } from '../src/vnc/protocol/vnc-client.js';
import { registerVncTools } from '../src/vnc/register.js';

const SHIFT = 0xffe1;
const WIDTH = 1920;
const HEIGHT = 1080;

/** Records key and pointer events. `pixels` stands in for the framebuffer of wait_for_screen_change. */
class RecordingClient implements RemoteSession {
	readonly transport = 'vnc' as const;
	state: RemoteSessionState = 'disconnected';
	screenSize = { width: WIDTH, height: HEIGHT };
	keys: [number, boolean][] = [];
	pointer: [number, number, number][] = [];
	pixels = Buffer.alloc(WIDTH * HEIGHT * 4);
	refreshes = 0;

	constructor(
		readonly config: VncSessionConfig,
		readonly serverName: string,
	) {}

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
	/** Like an idle VNC server: no rect before the timeout. */
	async waitForRect(timeoutMs: number): Promise<boolean> {
		await sleep(timeoutMs);
		return false;
	}
	async capturePixels(region?: Region, refresh?: boolean): Promise<Buffer> {
		if (refresh) {
			this.refreshes++;
			await sleep(200);
		}
		if (!region) return Buffer.from(this.pixels);
		const out = Buffer.alloc(region.width * region.height * 4);
		for (let row = 0; row < region.height; row++) {
			const start = ((region.y + row) * WIDTH + region.x) * 4;
			this.pixels.copy(out, row * region.width * 4, start, start + region.width * 4);
		}
		return out;
	}
	sendKey(keysym: number, down: boolean): void {
		this.keys.push([keysym, down]);
	}
	sendPointer(x: number, y: number, mask: number): void {
		this.pointer.push([x, y, mask]);
	}
	sendDeviceButton(): void {
		// Not used by these tests.
	}
	updateClipboard(): void {
		// Not used by these tests.
	}
	getClipboard(): string | null {
		return null;
	}
	requestFramebufferUpdate(): void {
		// The fake has no server to ask.
	}
}

let serverName = 'QEMU (11111111-1111-4111-8111-111111111111)';
let client: RecordingClient;
let manager: SessionManager;
let mcp: Client;

async function call(name: string, args: Record<string, unknown>) {
	const res = (await mcp.callTool({
		name,
		arguments: { session_id: 's', ...args },
	})) as CallToolResult;
	const text = res.content.map((c) => (c.type === 'text' ? c.text : '')).join('\n');
	return { text, isError: res.isError === true };
}

before(async () => {
	manager = new SessionManager({
		createClient: (config) => {
			client = new RecordingClient(config, serverName);
			return client;
		},
	});
	const server = new McpServer({ name: 'test', version: '0.0.0' });
	registerVncTools(server, { transportMode: 'stdio' }, manager);
	const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
	await server.connect(serverSide);
	mcp = new Client({ name: 'test-client', version: '0.0.0' });
	await mcp.connect(clientSide);
});

beforeEach(async () => {
	serverName = 'QEMU (11111111-1111-4111-8111-111111111111)';
	await manager.connectVnc({ host: 'h', port: 1, sessionId: 's' });
});

after(async () => {
	manager.disconnectAll();
	await mcp.close();
});

/** One character: [keysym, shifted]. */
function typed(keys: [number, boolean][]): [number, boolean][] {
	const out: [number, boolean][] = [];
	let shift = false;
	for (const [keysym, down] of keys) {
		if (keysym === SHIFT) shift = down;
		else if (down) out.push([keysym, shift]);
	}
	return out;
}

test('type_text: every US shifted character is typed with Shift, including ~ | " @ #', async () => {
	const res = await call('type_text', { text: '!@#$~|"aA1', delay_ms: 0 });
	assert.equal(res.isError, false, res.text);
	assert.deepEqual(typed(client.keys), [
		[0x21, true],
		[0x40, true],
		[0x23, true],
		[0x24, true],
		[0x7e, true],
		[0x7c, true],
		[0x22, true],
		[0x61, false],
		[0x41, true],
		[0x31, false],
	]);
	// 8 shifted characters: one Shift press and one release each.
	assert.equal(client.keys.filter(([k]) => k === SHIFT).length, 16);
});

test('type_text: newline and tab become Return and Tab', async () => {
	const res = await call('type_text', { text: 'a\nb\r\nc\td', delay_ms: 0 });
	assert.equal(res.isError, false, res.text);
	assert.equal(res.text, 'Typed 7 characters');
	assert.deepEqual(
		typed(client.keys).map(([k]) => k),
		[0x61, 0xff0d, 0x62, 0xff0d, 0x63, 0xff09, 0x64],
	);
});

test('type_text: non-ASCII on QEMU fails before anything is typed', async () => {
	const res = await call('type_text', { text: 'abcçşğü€', delay_ms: 0 });
	assert.equal(res.isError, true);
	assert.match(
		res.text,
		/Cannot type 'ç' \(U\+00E7\), 'ş' \(U\+015F\), 'ğ' \(U\+011F\), 'ü' \(U\+00FC\), '€' \(U\+20AC\)\. Nothing was typed\./,
	);
	assert.deepEqual(client.keys, []);
});

test('type_text: non-ASCII on a keysym server (not QEMU) uses Unicode keysyms', async () => {
	serverName = 'TigerVNC';
	await manager.connectVnc({ host: 'h', port: 1, sessionId: 's' });
	const res = await call('type_text', { text: 'ç€', delay_ms: 0 });
	assert.equal(res.isError, false, res.text);
	assert.deepEqual(typed(client.keys), [
		[0x010000e7, false],
		[0x010020ac, false],
	]);
});

test('type_text: control characters other than newline and tab are rejected', async () => {
	const res = await call('type_text', { text: 'a\u0007b', delay_ms: 0 });
	assert.equal(res.isError, true);
	assert.match(res.text, /Cannot type U\+0007/);
	assert.deepEqual(client.keys, []);
});

test('pointer tools reject points outside the screen and non-integer points', async () => {
	for (const [name, args] of [
		['mouse_click', { x: 5000, y: 5000 }],
		['mouse_click', { x: -1, y: 10 }],
		['mouse_click', { x: 1920, y: 0 }],
		['mouse_click', { x: 1.5, y: 2 }],
		['mouse_move', { x: 0, y: 1080 }],
		['scroll', { x: -5, y: 5, direction: 'down' }],
		['mouse_drag', { startX: 10, startY: 10, endX: 2000, endY: 10 }],
	] as const) {
		const res = await call(name, args);
		assert.equal(res.isError, true, `${name} ${JSON.stringify(args)}`);
		assert.match(res.text, /outside the screen|whole pixel numbers/);
		assert.doesNotMatch(res.text, /RangeError|out of range/);
	}
	assert.deepEqual(client.pointer, []);
	const res = await call('mouse_click', { x: 5000, y: 5000 });
	assert.match(res.text, /The screen is 1920x1080: use x 0-1919 and y 0-1079/);

	const ok = await call('mouse_click', { x: 1919, y: 1079 });
	assert.equal(ok.isError, false, ok.text);
});

test('mouse_drag keeps a curve that a control point pulls off the screen on the screen', async () => {
	const res = await call('mouse_drag', {
		startX: 0,
		startY: 500,
		endX: 100,
		endY: 500,
		controlPoints: [{ x: 50, y: -5000 }],
		delay_ms: 0,
	});
	assert.equal(res.isError, false, res.text);
	assert.ok(client.pointer.every(([x, y]) => x >= 0 && y >= 0 && x < WIDTH && y < HEIGHT));
	assert.ok(
		client.pointer.some(([, y]) => y === 0),
		'the clamped step sits on the top edge',
	);
});

// Real time on purpose: the bug was the wall-clock length of the call.
test('wait_for_screen_change: the timeout covers the whole call, reference frame included', async () => {
	const started = Date.now();
	const res = await call('wait_for_screen_change', { timeout_ms: 600 });
	const took = Date.now() - started;
	assert.match(res.text, /No screen change detected within 600ms/);
	assert.ok(took < 800, `took ${took}ms`);
	assert.equal(client.refreshes, 1);
});

test('wait_for_screen_change: reports a change and where it is', async () => {
	setTimeout(() => {
		client.pixels.writeUInt32LE(0xffffffff, (300 * WIDTH + 100) * 4);
	}, 350);
	const res = await call('wait_for_screen_change', { timeout_ms: 2000 });
	assert.match(res.text, /Screen changed after \d+ms in the area x=100 y=300 1x1/);

	const inRegion = await call('wait_for_screen_change', {
		timeout_ms: 400,
		region: { x: 0, y: 0, width: 50, height: 50 },
	});
	assert.match(inRegion.text, /No screen change detected/);
});

/** RFB 3.8 server with security None and the ServerInit name of the Windows sandbox QEMU. */
test('VncClient: reads the QEMU desktop name and sends Shift for @ over RFB', async () => {
	const name = Buffer.from('QEMU (ee7d37d3-646f-4d5b-bdb1-7052a35daecb)');
	const init = Buffer.alloc(24 + name.length);
	init.writeUInt16BE(800, 0);
	init.writeUInt16BE(600, 2);
	init[4] = 32;
	init[5] = 24;
	init[7] = 1;
	init.writeUInt16BE(255, 8);
	init.writeUInt16BE(255, 10);
	init.writeUInt16BE(255, 12);
	init[14] = 16;
	init[15] = 8;
	init.writeUInt32BE(name.length, 20);
	name.copy(init, 24);

	// Each client write is one WebSocket message; KeyEvent is type 4: down flag, u32 keysym.
	const keys: string[] = [];
	let fourKeys: () => void = () => undefined;
	const gotKeys = new Promise<void>((resolve) => {
		fourKeys = resolve;
	});
	const gateway = new WebSocketServer({ port: 0, host: '127.0.0.1' });
	gateway.on('connection', (ws: WebSocket) => {
		let step = 0;
		ws.on('message', (data: Buffer) => {
			step++;
			if (step === 1) ws.send(Buffer.from([1, 1]));
			else if (step === 2) ws.send(Buffer.from([0, 0, 0, 0]));
			else if (step === 3) ws.send(init);
			else if (data[0] === 4 && data.length === 8) {
				keys.push(`${data[1] ? 'down' : 'up'} 0x${data.readUInt32BE(4).toString(16)}`);
				if (keys.length === 4) fourKeys();
			}
		});
		ws.send(Buffer.from('RFB 003.008\n', 'ascii'));
	});
	await once(gateway, 'listening');
	const port = (gateway.address() as AddressInfo).port;

	const vnc = new VncClient({
		host: '127.0.0.1',
		port,
		wsUrl: `ws://127.0.0.1:${port}/`,
		sessionId: 'r',
	});
	try {
		const mgr = new SessionManager({ createClient: () => vnc });
		await mgr.connectVnc({ host: '127.0.0.1', port, sessionId: 'r' });
		assert.equal(vnc.serverName, name.toString());
		const server = new McpServer({ name: 't', version: '0' });
		registerVncTools(server, { transportMode: 'stdio' }, mgr);
		const [a, b] = InMemoryTransport.createLinkedPair();
		await server.connect(a);
		const c = new Client({ name: 'c', version: '0' });
		await c.connect(b);
		const res = (await c.callTool({
			name: 'type_text',
			arguments: { text: '@', session_id: 'r' },
		})) as CallToolResult;
		assert.notEqual(res.isError, true);
		await gotKeys;
		assert.deepEqual(keys, ['down 0xffe1', 'down 0x40', 'up 0x40', 'up 0xffe1']);
		await c.close();
		mgr.disconnectAll();
	} finally {
		vnc.disconnect();
		for (const ws of gateway.clients) ws.terminate();
		gateway.close();
	}
});
