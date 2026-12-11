import { Buffer } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import type { ToolContext } from '../../shared/tool-context.js';
import { apiRequest } from '../client.js';
import { ApiError, apiErrorResult, BadRequestError } from '../errors.js';

export const COMPLETION_SIGNAL =
	'Poll tz_submission_get until `finalized` is true (`lifecycle` is `done` or `failed`). Always set a timeout: the platform stamps only submissions updated in the last 24 hours, so an older submission can keep `finalized` false. An empty `reports` list is not done.';

const idempotencyKeySchema = z
	.string()
	.min(1)
	.max(128)
	.optional()
	.describe(
		'Retry key, 1 to 128 characters. Send the key from a failed submit again to retry it without a second submission. Omit it on a first submit.',
	);

class LocalInputError extends BadRequestError {}

function submitErrorResult(err: unknown, key: string): CallToolResult {
	const result = apiErrorResult(err);
	const first = result.content[0];
	const keyReused = err instanceof ApiError && err.code === 'IDEMPOTENCY_KEY_REUSED';
	const retryHelps = !(err instanceof LocalInputError) && !keyReused;
	if (!retryHelps || first?.type !== 'text') return result;
	const keyFreed = err instanceof ApiError && err.statusCode === 500;
	const advice = keyFreed
		? 'The API freed this key, and the submission can exist. Look for it with tz_submissions_list before you submit again.'
		: 'To retry without a second submission, call the tool again with idempotency_key set to this value.';
	return {
		content: [
			{
				type: 'text',
				text: `${first.text}\nIdempotency-Key: ${key}. ${advice}`,
			},
		],
		isError: true,
	};
}

const MAX_UPLOAD_BYTES = 100 * 1024 * 1024; // 100 MiB

interface FileSource {
	file_path?: string;
	file_base64?: string;
	filename?: string;
}

function expandTilde(p: string): string {
	if (p === '~') return os.homedir();
	if (p.startsWith('~/')) return path.join(os.homedir(), p.slice(2));
	return p;
}

async function loadFileForUpload(
	args: FileSource,
	ctx: ToolContext,
): Promise<{ bytes: Buffer; filename: string }> {
	if (ctx.transportMode === 'http') {
		// HTTP mode never reads the server disk, so only inline content is accepted.
		if (!args.file_base64) {
			throw new LocalInputError(
				'Provide file_base64 with the base64-encoded file content',
				'INVALID_FILE_SOURCE',
			);
		}
		return loadBase64(args.file_base64, args.filename);
	}

	const hasPath = Boolean(args.file_path);
	const hasB64 = Boolean(args.file_base64);
	if (hasPath === hasB64) {
		throw new LocalInputError(
			'Provide exactly one of file_path (preferred) or file_base64',
			'INVALID_FILE_SOURCE',
		);
	}

	if (hasPath) {
		const resolved = path.resolve(expandTilde(args.file_path as string));
		let stat: Awaited<ReturnType<typeof fs.stat>>;
		try {
			stat = await fs.stat(resolved);
		} catch (err) {
			throw new LocalInputError(
				`Cannot read file: ${resolved} (${(err as NodeJS.ErrnoException).code ?? 'unknown'})`,
				'FILE_NOT_READABLE',
			);
		}
		if (!stat.isFile()) {
			throw new LocalInputError(`Not a regular file: ${resolved}`, 'NOT_A_FILE');
		}
		if (stat.size > MAX_UPLOAD_BYTES) {
			throw new LocalInputError(
				`File too large: ${stat.size} bytes (max ${MAX_UPLOAD_BYTES})`,
				'FILE_TOO_LARGE',
			);
		}
		const bytes = await fs.readFile(resolved);
		const filename = args.filename ?? path.basename(resolved);
		return { bytes, filename };
	}

	return loadBase64(args.file_base64 as string, args.filename);
}

function loadBase64(
	fileBase64: string,
	filename: string | undefined,
): { bytes: Buffer; filename: string } {
	if (!filename) {
		throw new LocalInputError('filename is required when using file_base64', 'FILENAME_REQUIRED');
	}
	return { bytes: Buffer.from(fileBase64, 'base64'), filename };
}

const stdioFileSourceSchema = {
	file_path: z
		.string()
		.optional()
		.describe(
			'Absolute path (or ~/relative) to a file on the MCP server host. Preferred over file_base64 — avoids tool-call argument size limits. Exactly one of file_path or file_base64 must be set.',
		),
	file_base64: z
		.string()
		.optional()
		.describe(
			'Base64-encoded file content. Use only for small files (<~30 KB) or when file_path is unavailable. Larger payloads will time out the tool channel — use file_path instead.',
		),
	filename: z
		.string()
		.optional()
		.describe(
			'Original filename including extension. Required when using file_base64; inferred from file_path if omitted.',
		),
};

const httpFileSourceSchema = {
	file_base64: z
		.string()
		.optional()
		.describe(
			'Required. Base64-encoded content of the entire file. Large payloads can hit the tool-call argument size limit of your MCP client.',
		),
	filename: z.string().optional().describe('Required. Original filename including extension.'),
};

// HTTP mode leaves file_path out of the schema: the model never sees it and the SDK strips it from calls.
function fileSourceSchema(ctx: ToolContext): typeof stdioFileSourceSchema {
	return ctx.transportMode === 'stdio'
		? stdioFileSourceSchema
		: (httpFileSourceSchema as typeof stdioFileSourceSchema);
}

export function registerSubmitTools(server: McpServer, ctx: ToolContext): void {
	// --- tz_submit_sandbox ---
	server.tool(
		'tz_submit_sandbox',
		`Create a sandbox analysis submission (full static + dynamic). Consumes one daily submission slot from your plan. Returns the submission UUID and message. ${COMPLETION_SIGNAL}`,
		{
			...fileSourceSchema(ctx),
			api_token: z.string().optional(),
			idempotency_key: idempotencyKeySchema,
			environment: z
				.string()
				.optional()
				.describe(
					'Sandbox OS environment key (e.g. w10_x64). Use tz_config_environments to discover available keys.',
				),
			metafields: z
				.record(z.unknown())
				.optional()
				.describe('Plan-dependent key/value pairs. Use tz_config_metafields_sandbox to discover.'),
			private: z
				.boolean()
				.optional()
				.describe('Make submission visible only to your workspace (default false)'),
			entrypoint: z
				.string()
				.optional()
				.describe(
					'For archive files: path inside the archive to execute (e.g. "malware.exe", "folder/script.js")',
				),
			password: z
				.string()
				.optional()
				.describe('Password of an encrypted archive. Default: infected.'),
			configurations: z
				.object({
					preScript: z.string().optional(),
					startArguments: z.string().optional(),
					networkConfig: z
						.string()
						.optional()
						.describe('MongoDB ObjectId of a network config from tz_network_configs_list'),
				})
				.optional()
				.describe('Advanced execution configuration (plan-dependent)'),
		},
		async (args): Promise<CallToolResult> => {
			const key = args.idempotency_key ?? randomUUID();
			try {
				const { bytes, filename } = await loadFileForUpload(args, ctx);
				const formData = new FormData();
				formData.append('file', new Blob([bytes]), filename);
				if (args.environment) formData.append('environment', args.environment);
				if (args.metafields) formData.append('metafields', JSON.stringify(args.metafields));
				if (args.private !== undefined) formData.append('private', String(args.private));
				if (args.entrypoint) formData.append('entrypoint', args.entrypoint);
				if (args.password) formData.append('password', args.password);
				if (args.configurations)
					formData.append('configurations', JSON.stringify(args.configurations));

				const data = await apiRequest({
					path: '/submissions/sandbox',
					method: 'POST',
					body: formData,
					apiToken: args.api_token,
					headers: { 'Idempotency-Key': key },
				});
				return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
			} catch (err) {
				return submitErrorResult(err, key);
			}
		},
	);

	// --- tz_submit_static ---
	server.tool(
		'tz_submit_static',
		`Create a static-only analysis submission. Faster than sandbox (no dynamic execution). Returns the submission UUID and message. ${COMPLETION_SIGNAL}`,
		{
			...fileSourceSchema(ctx),
			api_token: z.string().optional(),
			idempotency_key: idempotencyKeySchema,
			private: z
				.boolean()
				.optional()
				.describe('Make submission visible only to your workspace (default false)'),
			entrypoint: z
				.string()
				.optional()
				.describe(
					'For archive files: path inside the archive to execute (e.g. "malware.exe", "folder/script.js")',
				),
			password: z
				.string()
				.optional()
				.describe('Password of an encrypted archive. Default: infected.'),
			metafields: z
				.record(z.unknown())
				.optional()
				.describe(
					'Plan-dependent key/value pairs. Use tz_config_metafields_static to discover. The plan defaults apply only when the request sends `metafields`.',
				),
		},
		async (args): Promise<CallToolResult> => {
			const key = args.idempotency_key ?? randomUUID();
			try {
				const { bytes, filename } = await loadFileForUpload(args, ctx);
				const formData = new FormData();
				formData.append('file', new Blob([bytes]), filename);
				if (args.private !== undefined) formData.append('private', String(args.private));
				if (args.entrypoint) formData.append('entrypoint', args.entrypoint);
				if (args.password) formData.append('password', args.password);
				if (args.metafields) formData.append('metafields', JSON.stringify(args.metafields));

				const data = await apiRequest({
					path: '/submissions/static',
					method: 'POST',
					body: formData,
					apiToken: args.api_token,
					headers: { 'Idempotency-Key': key },
				});
				return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
			} catch (err) {
				return submitErrorResult(err, key);
			}
		},
	);

	// --- tz_submit_cdr ---
	server.tool(
		'tz_submit_cdr',
		`Create a CDR (Content Disarm & Reconstruction) submission. The output is a sanitized version of the input document with active content removed. Returns the submission UUID. ${COMPLETION_SIGNAL} Download the sanitized file via tz_download_cdr. The workspace needs the CDR module (403 FORBIDDEN otherwise). An email container (EML, MSG, PST, OST, MBOX) returns 422 UNSUPPORTED_FILE_TYPE.`,
		{
			...fileSourceSchema(ctx),
			api_token: z.string().optional(),
			idempotency_key: idempotencyKeySchema,
			private: z
				.boolean()
				.optional()
				.describe('Make submission visible only to your workspace (default false)'),
			entrypoint: z
				.string()
				.optional()
				.describe('For archive files: path inside the archive to extract and process'),
			password: z
				.string()
				.optional()
				.describe('Password of an encrypted archive. Default: infected.'),
			metafields: z
				.record(z.unknown())
				.optional()
				.describe(
					'Plan-dependent key/value pairs. Use tz_config_metafields_cdr to discover. The plan defaults apply only when the request sends `metafields`.',
				),
		},
		async (args): Promise<CallToolResult> => {
			const key = args.idempotency_key ?? randomUUID();
			try {
				const { bytes, filename } = await loadFileForUpload(args, ctx);
				const formData = new FormData();
				formData.append('file', new Blob([bytes]), filename);
				if (args.private !== undefined) formData.append('private', String(args.private));
				if (args.entrypoint) formData.append('entrypoint', args.entrypoint);
				if (args.password) formData.append('password', args.password);
				if (args.metafields) formData.append('metafields', JSON.stringify(args.metafields));

				const data = await apiRequest({
					path: '/submissions/cdr',
					method: 'POST',
					body: formData,
					apiToken: args.api_token,
					headers: { 'Idempotency-Key': key },
				});
				return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
			} catch (err) {
				return submitErrorResult(err, key);
			}
		},
	);

	// --- tz_submit_url ---
	server.tool(
		'tz_submit_url',
		`Create a URL analysis submission. The crawler fetches the URL, captures screenshot, follows redirects, checks certs and threat lists. Only submit URLs you have authorisation to analyse. ${COMPLETION_SIGNAL}`,
		{
			url: z
				.string()
				.url()
				.describe(
					'Absolute URL to analyse (HTTP/HTTPS). Shortened URLs are auto-expanded and followed.',
				),
			api_token: z.string().optional(),
			idempotency_key: idempotencyKeySchema,
			private: z
				.boolean()
				.optional()
				.describe('Make submission visible only to your workspace (default false)'),
		},
		async (args): Promise<CallToolResult> => {
			const key = args.idempotency_key ?? randomUUID();
			try {
				const data = await apiRequest({
					path: '/submissions/url-analysis',
					method: 'POST',
					body: { url: args.url, private: args.private },
					apiToken: args.api_token,
					headers: { 'Idempotency-Key': key },
				});
				return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
			} catch (err) {
				return submitErrorResult(err, key);
			}
		},
	);

	// --- tz_submit_open_in_browser ---
	server.tool(
		'tz_submit_open_in_browser',
		`Create an "open in browser" submission. The URL becomes the entrypoint for a sandboxed browser session — useful for credential-harvesting kits and exploit pages. Returns the submission UUID. ${COMPLETION_SIGNAL}`,
		{
			url: z.string().url().describe('Absolute URL to open inside the sandboxed browser'),
			api_token: z.string().optional(),
			idempotency_key: idempotencyKeySchema,
			environment: z
				.string()
				.optional()
				.describe(
					'Sandbox OS environment key from tz_config_environments. Without it, the API uses the open_in_browser default environment of your plan.',
				),
			metafields: z.record(z.unknown()).optional(),
			private: z
				.boolean()
				.optional()
				.describe('Make submission visible only to your workspace (default false)'),
			configurations: z
				.object({
					preScript: z.string().optional(),
					startArguments: z.string().optional(),
					networkConfig: z.string().optional(),
				})
				.optional(),
		},
		async (args): Promise<CallToolResult> => {
			const key = args.idempotency_key ?? randomUUID();
			try {
				const data = await apiRequest({
					path: '/submissions/open-in-browser',
					method: 'POST',
					body: {
						url: args.url,
						private: args.private,
						environment: args.environment,
						metafields: args.metafields,
						configurations: args.configurations,
					},
					apiToken: args.api_token,
					headers: { 'Idempotency-Key': key },
				});
				return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
			} catch (err) {
				return submitErrorResult(err, key);
			}
		},
	);
}
