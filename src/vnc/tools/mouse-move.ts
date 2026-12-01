import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import type { SessionManager } from '../protocol/session-manager.js';
import { assertOnScreen } from './coordinates.js';

export interface MouseMoveArgs {
	x: number;
	y: number;
	session_id?: string;
}

export function handleMouseMove(
	args: MouseMoveArgs,
	sessionManager: SessionManager,
): CallToolResult {
	const client = sessionManager.getSession(args.session_id);
	assertOnScreen(client, args.x, args.y);
	client.sendPointer(args.x, args.y, 0);

	return {
		content: [{ type: 'text', text: `Moved mouse to (${args.x}, ${args.y})` }],
	};
}
