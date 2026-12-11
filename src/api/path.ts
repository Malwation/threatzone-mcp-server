import { BadRequestError } from './errors.js';

const DOT_SEGMENT = /^(\.|%2e)(\.|%2e)?$/i;

function pathSegment(value: string | number): string {
	const text = String(value);
	if (text === '' || text === '.' || DOT_SEGMENT.test(text) || /^\.+$/.test(text)) {
		throw new BadRequestError(
			'A path value is empty or is a dot segment.',
			'INVALID_PATH_PARAMETER',
		);
	}
	return encodeURIComponent(text);
}

export function apiPath(
	strings: TemplateStringsArray,
	...values: ReadonlyArray<string | number>
): string {
	const encoded = values.map(pathSegment);
	return strings.reduce((result, part, index) => result + part + (encoded[index] ?? ''), '');
}
