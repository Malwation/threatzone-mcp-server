import { setTimeout as sleep } from 'node:timers/promises';
import type { RemoteSession } from '../../shared/remote-session.js';
import { VncError } from '../errors.js';

const SHIFT_L = 0xffe1;
const RETURN = 0xff0d;
const TAB = 0xff09;

/** Characters that need Shift on the US layout. QEMU never adds Shift: the client must press it. */
const US_SHIFTED = new Set('~!@#$%^&*()_+{}|:"<>?ABCDEFGHIJKLMNOPQRSTUVWXYZ');

export interface KeyStroke {
	keysym: number;
	shift: boolean;
}

/**
 * Whether the server can type characters outside ASCII. QEMU's VNC server (Windows sandbox VMs,
 * desktop name "QEMU" or "QEMU (<vm name>)") maps keysyms through a fixed US keymap and drops the rest
 * without an error; RTC maps keys to US physical keys. Other VNC servers (TigerVNC, macOS) accept
 * Unicode keysyms (0x01000000 + code point).
 */
export function acceptsUnicodeKeysyms(session: RemoteSession): boolean {
	return session.transport === 'vnc' && !/^QEMU(?: \(|$)/.test(session.serverName ?? '');
}

/**
 * Plans the keystrokes for `text` on a US keyboard layout: Shift for shifted characters, Return for
 * a newline (`\n`, `\r\n`, `\r`), Tab for `\t`. Throws before anything is sent when a character
 * cannot be typed, so the text never arrives half typed.
 */
export function planText(text: string, unicodeKeysyms: boolean): KeyStroke[] {
	const strokes: KeyStroke[] = [];
	const bad = new Set<string>();
	for (const char of text.replace(/\r\n?/g, '\n')) {
		const cp = char.codePointAt(0) ?? 0;
		if (char === '\n') strokes.push({ keysym: RETURN, shift: false });
		else if (char === '\t') strokes.push({ keysym: TAB, shift: false });
		else if (cp >= 0x20 && cp <= 0x7e) strokes.push({ keysym: cp, shift: US_SHIFTED.has(char) });
		else if (cp > 0x7f && unicodeKeysyms) strokes.push({ keysym: 0x01000000 + cp, shift: false });
		else bad.add(describe(char));
	}
	if (bad.size > 0) {
		const why = unicodeKeysyms
			? 'Control characters other than newline and tab cannot be typed.'
			: 'This live view types only ASCII characters, newline and tab: its server maps keys through a US keyboard layout and drops other characters.';
		throw new VncError(
			`Cannot type ${[...bad].join(', ')}. Nothing was typed. ${why}`,
			'UNTYPEABLE_TEXT',
		);
	}
	return strokes;
}

function describe(char: string): string {
	const cp = char.codePointAt(0) ?? 0;
	const hex = `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`;
	return cp < 0x20 || cp === 0x7f ? hex : `'${char}' (${hex})`;
}

/** Sends the keystrokes, with `delayMs` after each character. */
export async function sendStrokes(
	session: RemoteSession,
	strokes: KeyStroke[],
	delayMs: number,
): Promise<void> {
	for (const { keysym, shift } of strokes) {
		if (shift) session.sendKey(SHIFT_L, true);
		session.sendKey(keysym, true);
		session.sendKey(keysym, false);
		if (shift) session.sendKey(SHIFT_L, false);
		if (delayMs > 0) await sleep(delayMs);
	}
}

/** Types `text` on the session (see planText). */
export async function typeText(session: RemoteSession, text: string, delayMs = 12): Promise<void> {
	await sendStrokes(session, planText(text, acceptsUnicodeKeysyms(session)), delayMs);
}
