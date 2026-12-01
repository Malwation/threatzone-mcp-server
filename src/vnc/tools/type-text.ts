import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import type { SessionManager } from '../protocol/session-manager.js';
import { acceptsUnicodeKeysyms, planText, sendStrokes } from '../protocol/text-input.js';

export interface TypeTextArgs {
	text: string;
	delay_ms?: number;
	session_id?: string;
}

export async function handleTypeText(
	args: TypeTextArgs,
	sessionManager: SessionManager,
): Promise<CallToolResult> {
	const client = sessionManager.getSession(args.session_id);
	const strokes = planText(args.text, acceptsUnicodeKeysyms(client));
	await sendStrokes(client, strokes, args.delay_ms ?? 12);
	return {
		content: [{ type: 'text', text: `Typed ${strokes.length} characters` }],
	};
}
