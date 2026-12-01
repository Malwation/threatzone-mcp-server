import * as zlib from 'node:zlib';

/** ExtendedClipboard pseudo-encoding 0xC0A1E5CE as a signed 32-bit value (RFB community spec, noVNC). */
export const EXTENDED_CLIPBOARD_ENCODING = -1063131698;

const FORMAT_TEXT = 1 << 0;
const ACTION_CAPS = 1 << 24;
const ACTION_REQUEST = 1 << 25;
const ACTION_PEEK = 1 << 26;
const ACTION_NOTIFY = 1 << 27;
const ACTION_PROVIDE = 1 << 28;
const MAX_TEXT_BYTES = 10 * 1024 * 1024;
const CLIENT_CUT_TEXT = 6;

/**
 * Client side of the ExtendedClipboard extension, text format only.
 * A message is ServerCutText/ClientCutText whose length field is negative: abs(length) payload bytes,
 * u32 flags (action bits 24-31, format bits 0-15), then action data.
 */
export class ExtendedClipboard {
	/** The server sent its caps, so ClientCutText must use the extended format. */
	supported = false;
	private serverActions = 0;
	private localText: string | null = null;

	constructor(
		private readonly send: (message: Buffer) => void,
		private readonly onText: (text: string) => void,
	) {}

	/** Handles the payload of an extended ServerCutText message. */
	handle(payload: Buffer): void {
		if (payload.length < 4) return;
		const flags = payload.readUInt32BE(0);
		const text = (flags & FORMAT_TEXT) !== 0;

		if (flags & ACTION_CAPS) {
			this.supported = true;
			this.serverActions = flags & 0xff000000;
			this.sendMessage(
				ACTION_CAPS | ACTION_REQUEST | ACTION_PEEK | ACTION_NOTIFY | ACTION_PROVIDE | FORMAT_TEXT,
				u32(MAX_TEXT_BYTES),
			);
			return;
		}
		if (flags & ACTION_NOTIFY) {
			if (text) this.sendMessage(ACTION_REQUEST | FORMAT_TEXT);
			return;
		}
		if (flags & ACTION_PROVIDE) {
			if (!text) return;
			let data: Buffer;
			try {
				data = zlib.inflateSync(payload.subarray(4));
			} catch {
				return;
			}
			if (data.length < 4) return;
			const size = data.readUInt32BE(0);
			const raw = data.subarray(4, 4 + size).toString('utf-8');
			this.onText(raw.replace(/\0+$/, '').replace(/\r\n/g, '\n'));
			return;
		}
		if (flags & ACTION_REQUEST) {
			if (text && this.localText !== null) this.provide(this.localText);
			return;
		}
		if (flags & ACTION_PEEK) {
			this.sendMessage(ACTION_NOTIFY | (this.localText !== null ? FORMAT_TEXT : 0));
		}
	}

	/** Offers text to the server: notify (the server then requests it) or, without notify, provide at once. */
	setText(text: string): void {
		this.localText = text;
		if (this.serverActions & ACTION_NOTIFY) this.sendMessage(ACTION_NOTIFY | FORMAT_TEXT);
		else this.provide(text);
	}

	private provide(text: string): void {
		const utf8 = Buffer.from(`${text.replace(/\r?\n/g, '\r\n')}\0`, 'utf-8');
		const body = zlib.deflateSync(Buffer.concat([u32(utf8.length), utf8]));
		this.sendMessage(ACTION_PROVIDE | FORMAT_TEXT, body);
	}

	private sendMessage(flags: number, data: Buffer = Buffer.alloc(0)): void {
		const payload = Buffer.concat([u32(flags), data]);
		const header = Buffer.alloc(8);
		header[0] = CLIENT_CUT_TEXT;
		header.writeInt32BE(-payload.length, 4);
		this.send(Buffer.concat([header, payload]));
	}
}

function u32(value: number): Buffer {
	const buf = Buffer.alloc(4);
	buf.writeUInt32BE(value >>> 0, 0);
	return buf;
}
