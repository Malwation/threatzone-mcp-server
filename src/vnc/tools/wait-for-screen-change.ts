import { setTimeout as sleep } from 'node:timers/promises';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import type { Region } from '../protocol/protocol-types.js';
import type { SessionManager } from '../protocol/session-manager.js';

export interface WaitForScreenChangeArgs {
	timeout_ms?: number;
	region?: Region;
	session_id?: string;
}

/** Rects of one framebuffer update arrive back to back: compare after they settle. */
const SETTLE_MS = 50;

/** Bounding box of the pixels that differ between two RGBA buffers of the same region. */
function changedBox(a: Buffer, b: Buffer, width: number): Region | null {
	let minX = Number.POSITIVE_INFINITY;
	let minY = Number.POSITIVE_INFINITY;
	let maxX = -1;
	let maxY = -1;
	for (let i = 0; i < a.length; i += 4) {
		if (a.readUInt32LE(i) === b.readUInt32LE(i)) continue;
		const pixel = i / 4;
		const x = pixel % width;
		const y = Math.floor(pixel / width);
		minX = Math.min(minX, x);
		minY = Math.min(minY, y);
		maxX = Math.max(maxX, x);
		maxY = Math.max(maxY, y);
	}
	return maxX < 0 ? null : { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

/** `start`: when the tool call began. A retry after a reconnect keeps the first deadline. */
export async function handleWaitForScreenChange(
	args: WaitForScreenChangeArgs,
	sessionManager: SessionManager,
	start = Date.now(),
): Promise<CallToolResult> {
	const client = sessionManager.getSession(args.session_id);
	const timeout = args.timeout_ms ?? 5000;
	const deadline = start + timeout;

	// The reference is a fresh full frame, so the wait counts it and sees only later changes.
	const ref = await client.capturePixels(args.region, true);
	const width = args.region?.width ?? client.screenSize?.width ?? 0;

	const changed = async (): Promise<CallToolResult | null> => {
		const now = await client.capturePixels(args.region, false);
		if (now.equals(ref)) return null;
		const elapsed = Date.now() - start;
		const box = now.length === ref.length ? changedBox(ref, now, width) : null;
		const offsetX = args.region?.x ?? 0;
		const offsetY = args.region?.y ?? 0;
		const where = box
			? ` in the area x=${box.x + offsetX} y=${box.y + offsetY} ${box.width}x${box.height}`
			: '';
		return { content: [{ type: 'text', text: `Screen changed after ${elapsed}ms${where}` }] };
	};

	for (let remaining = deadline - Date.now(); remaining > 0; remaining = deadline - Date.now()) {
		client.requestFramebufferUpdate(true);
		if (!(await client.waitForRect(remaining))) break;
		await sleep(Math.min(SETTLE_MS, Math.max(0, deadline - Date.now())));
		const result = await changed();
		if (result) return result;
	}
	// A change can land between the last compare and the deadline.
	const last = await changed();
	if (last) return last;

	return {
		content: [
			{
				type: 'text',
				text: `No screen change detected within ${timeout}ms (waited ${Date.now() - start}ms)`,
			},
		],
	};
}
