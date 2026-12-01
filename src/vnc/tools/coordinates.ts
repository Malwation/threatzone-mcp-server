import type { RemoteSession } from '../../shared/remote-session.js';
import { VncError } from '../errors.js';

/**
 * Rejects a point that is not an integer pixel on the screen. RFB pointer events carry u16
 * coordinates: a negative value crashed the encoder, and a value past the edge was sent as is.
 */
export function assertOnScreen(session: RemoteSession, x: number, y: number, label = ''): void {
	const size = session.screenSize;
	if (!size) return;
	const what = label ? `${label} ` : '';
	if (!Number.isInteger(x) || !Number.isInteger(y)) {
		throw new VncError(`${what}(${x}, ${y}) must be whole pixel numbers.`, 'INVALID_COORDINATES');
	}
	if (x < 0 || y < 0 || x >= size.width || y >= size.height) {
		throw new VncError(
			`${what}(${x}, ${y}) is outside the screen. The screen is ${size.width}x${size.height}: ` +
				`use x 0-${size.width - 1} and y 0-${size.height - 1}.`,
			'INVALID_COORDINATES',
		);
	}
}
