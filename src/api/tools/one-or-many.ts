import { z } from 'zod';

export function oneOrMany<T extends readonly [string, ...string[]]>(
	values: T,
	options: { minItems?: number } = {},
) {
	const list = z.array(z.enum(values));
	return z.union([
		z.enum(values),
		options.minItems === undefined ? list : list.min(options.minItems),
	]);
}

export function toList(value: string | string[] | undefined): string[] | undefined {
	return typeof value === 'string' ? [value] : value;
}
