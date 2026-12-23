import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { McpToolError } from '../shared/errors.js';
import { retentionHint } from './retention-hints.js';

// Base for all Public API errors — preserves the machine-readable code
// so LLM clients can branch on e.g. SUBMISSION_NOT_FOUND vs RATE_LIMIT_EXCEEDED.
export class ApiError extends McpToolError {
	readonly statusCode: number;
	readonly details?: unknown;

	constructor(message: string, code: string, statusCode: number, details?: unknown) {
		super(message, code);
		this.name = 'ApiError';
		this.statusCode = statusCode;
		this.details = details;
	}
}

// HTTP 401
export class UnauthorizedError extends ApiError {
	constructor(message: string) {
		super(message, 'UNAUTHORIZED', 401);
		this.name = 'UnauthorizedError';
	}
}

export class ForbiddenError extends ApiError {
	constructor(message: string, code = 'FORBIDDEN', details?: unknown) {
		super(message, code, 403, details);
		this.name = 'ForbiddenError';
	}
}

export class NotFoundError extends ApiError {
	constructor(message: string, code = 'NOT_FOUND', details?: unknown) {
		super(message, code, 404, details);
		this.name = 'NotFoundError';
	}
}

export class BadRequestError extends ApiError {
	constructor(message: string, code = 'BAD_REQUEST', details?: unknown) {
		super(message, code, 400, details);
		this.name = 'BadRequestError';
	}
}

// HTTP 409 — DYNAMIC_REPORT_UNAVAILABLE, URL_ANALYSIS_REPORT_UNAVAILABLE, etc.
export class ConflictError extends ApiError {
	constructor(message: string, code: string, details?: unknown) {
		super(message, code, 409, details);
		this.name = 'ConflictError';
	}
}

// HTTP 410 — RETENTION_EXPIRED
export class GoneError extends ApiError {
	constructor(message: string, code: string, details?: unknown) {
		super(message, code, 410, details);
		this.name = 'GoneError';
	}
}

// HTTP 422 — validation failures on POST bodies
export class UnprocessableError extends ApiError {
	constructor(message: string, code = 'UNPROCESSABLE_ENTITY', details?: unknown) {
		super(message, code, 422, details);
		this.name = 'UnprocessableError';
	}
}

// HTTP 429 — RATE_LIMIT_EXCEEDED, SUBMISSION_LIMIT_EXCEEDED, QUOTA_EXCEEDED, RATE_LIMITED
export class RateLimitError extends ApiError {
	constructor(message: string, code = 'RATE_LIMIT_EXCEEDED', details?: unknown) {
		super(message, code, 429, details);
		this.name = 'RateLimitError';
	}
}

// HTTP 500 / generic server error
export class InternalApiError extends ApiError {
	constructor(message: string, code = 'INTERNAL_ERROR', statusCode = 500, details?: unknown) {
		super(message, code, statusCode, details);
		this.name = 'InternalApiError';
	}
}

function detailField(details: unknown, key: string): unknown {
	return typeof details === 'object' && details !== null
		? (details as Record<string, unknown>)[key]
		: undefined;
}

function quotaHint(err: ApiError): string {
	const group = detailField(err.details, 'group');
	const groupText = typeof group === 'string' ? `the ${group} group` : 'a request group';
	const limit = detailField(err.details, 'limit');
	const limitText = typeof limit === 'number' ? ` (limit ${limit})` : '';
	const resetsAt = detailField(err.details, 'resetsAt');
	const retryAfter = detailField(err.details, 'retryAfterSeconds');
	switch (err.code) {
		case 'QUOTA_EXCEEDED': {
			const resetText =
				typeof resetsAt === 'string'
					? `It resets at ${resetsAt}.`
					: 'It resets at the start of the next UTC month.';
			return `Hint: The monthly limit of ${groupText}${limitText} is used up. ${resetText} Do not retry before then. Other groups can still work: call tz_quota.`;
		}
		case 'RATE_LIMITED': {
			const waitText =
				typeof retryAfter === 'number'
					? `Wait ${retryAfter} seconds, then retry.`
					: 'Wait a short time, then retry.';
			return `Hint: Too many requests of ${groupText} in one minute${limitText}. ${waitText} Poll less often.`;
		}
		case 'QUOTA_GROUP_NOT_IN_PLAN':
			return `Hint: The plan does not include ${groupText}. Do not retry. Other groups can still work: call tz_quota.`;
		default:
			return '';
	}
}

export function apiErrorResult(err: unknown): CallToolResult {
	if (err instanceof ApiError) {
		const detailsLine =
			err.details === undefined || err.details === null
				? ''
				: `\nDetails: ${JSON.stringify(err.details)}`;
		const hint = quotaHint(err) || retentionHint(err);
		const hintLine = hint === '' ? '' : `\n${hint}`;
		return {
			content: [
				{ type: 'text', text: `Error [${err.code}]: ${err.message}${detailsLine}${hintLine}` },
			],
			isError: true,
		};
	}
	const message = err instanceof Error ? err.message : String(err);
	return { content: [{ type: 'text', text: `Error: ${message}` }], isError: true };
}
