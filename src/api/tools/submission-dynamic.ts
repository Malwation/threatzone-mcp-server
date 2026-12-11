import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { redactUrl } from '../../vnc/protocol/redact.js';
import { apiRequest } from '../client.js';
import { apiErrorResult } from '../errors.js';
import { apiPath } from '../path.js';
import { READ_ONLY } from './annotations.js';
import { LIST_ENVELOPE, PAGE_PAGING } from './list-envelope.js';

function redactSessionLink(data: unknown): unknown {
	if (typeof data !== 'object' || data === null || !('link' in data)) {
		return data;
	}
	const { link } = data;
	return typeof link === 'string' ? { ...data, link: redactUrl(link) } : data;
}

export function registerSubmissionDynamicTools(server: McpServer): void {
	// --- tz_submission_processes ---
	server.tool(
		'tz_submission_processes',
		'Flat process list captured during dynamic analysis: PID, parent PID, image path, command line, lifetime.',
		{
			uuid: z.string().describe('Submission UUID'),
			api_token: z
				.string()
				.optional()
				.describe('Override THREATZONE_API_TOKEN env var for this call'),
		},
		async (args): Promise<CallToolResult> => {
			try {
				const data = await apiRequest({
					path: apiPath`/submissions/${args.uuid}/processes`,
					apiToken: args.api_token,
				});
				return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
			} catch (err) {
				return apiErrorResult(err);
			}
		},
	);

	// --- tz_submission_process_tree ---
	server.tool(
		'tz_submission_process_tree',
		'Process spawn tree (parent–child relationships) captured during dynamic analysis.',
		{
			uuid: z.string().describe('Submission UUID'),
			api_token: z
				.string()
				.optional()
				.describe('Override THREATZONE_API_TOKEN env var for this call'),
		},
		async (args): Promise<CallToolResult> => {
			try {
				const data = await apiRequest({
					path: apiPath`/submissions/${args.uuid}/processes/tree`,
					apiToken: args.api_token,
				});
				return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
			} catch (err) {
				return apiErrorResult(err);
			}
		},
	);

	// --- tz_submission_behaviours ---
	server.tool(
		'tz_submission_behaviours',
		`Behaviour events captured during dynamic analysis (file/registry/network/process/mutex). ${LIST_ENVELOPE} ${PAGE_PAGING} The pids, operations, types and processNameContains filters read the behaviour index: a new run can answer 503 BEHAVIOUR_INDEX_BUILDING; wait the seconds in details.retryAfterSeconds and retry.`,
		{
			uuid: z.string().describe('Submission UUID'),
			api_token: z
				.string()
				.optional()
				.describe('Override THREATZONE_API_TOKEN env var for this call'),
			page: z.number().int().min(1).optional().describe('1-based page (default 1)'),
			limit: z
				.number()
				.int()
				.min(1)
				.max(500)
				.optional()
				.describe('Items per page (default 100, max 500).'),
			pids: z
				.array(z.number().int().min(0))
				.optional()
				.describe('Process IDs. Returns the events of any of these processes.'),
			operations: z
				.array(z.string())
				.optional()
				.describe('Operation names, any of them, case-insensitive (e.g. WriteFile).'),
			types: z
				.array(z.string())
				.optional()
				.describe('Event types, any of them (registry, file, network, process, mutex, …).'),
			processNameContains: z
				.string()
				.optional()
				.describe('Text that the process name contains, case-insensitive.'),
		},
		async (args): Promise<CallToolResult> => {
			try {
				const data = await apiRequest({
					path: apiPath`/submissions/${args.uuid}/behaviours`,
					query: {
						page: args.page,
						pageSize: args.limit,
						pids: args.pids?.map(String),
						operations: args.operations,
						types: args.types,
						processNameContains: args.processNameContains,
					},
					apiToken: args.api_token,
				});
				return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
			} catch (err) {
				return apiErrorResult(err);
			}
		},
	);

	// --- tz_submission_syscalls ---
	server.tool(
		'tz_submission_syscalls',
		`Raw syscall trace from dynamic analysis (default \`limit=500\`). ${LIST_ENVELOPE} ${PAGE_PAGING}`,
		{
			uuid: z.string().describe('Submission UUID'),
			api_token: z
				.string()
				.optional()
				.describe('Override THREATZONE_API_TOKEN env var for this call'),
			page: z.number().int().min(1).optional().describe('1-based page (default 1)'),
			limit: z
				.number()
				.int()
				.min(1)
				.max(2000)
				.optional()
				.describe('Lines per page (default 500, max 2000).'),
		},
		async (args): Promise<CallToolResult> => {
			try {
				const data = await apiRequest({
					path: apiPath`/submissions/${args.uuid}/syscalls`,
					query: {
						page: args.page,
						pageSize: args.limit,
					},
					apiToken: args.api_token,
				});
				return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
			} catch (err) {
				return apiErrorResult(err);
			}
		},
	);

	// --- tz_dynamic_session ---
	server.tool(
		'tz_dynamic_session',
		'Read the live view state of the sandbox run of a file submission: `state` (`running` or `unavailable`), `vncAvailable`, `link`, `expiresAt` (ISO 8601 UTC), `remainingSeconds`, `extensionsUsed` and `extensionsMax`. `link` is null when the run is not running and for a caller who is not the submitter or a workspace admin. The tool removes the query from `link`, so the live-view token never shows. Use the connect tool to open the live view. A URL submission returns 409 DYNAMIC_REPORT_UNAVAILABLE.',
		{
			uuid: z.string().describe('Submission UUID'),
			api_token: z
				.string()
				.optional()
				.describe('Override THREATZONE_API_TOKEN env var for this call'),
		},
		READ_ONLY,
		async (args): Promise<CallToolResult> => {
			try {
				const data = await apiRequest({
					path: apiPath`/submissions/${args.uuid}/dynamic/session`,
					apiToken: args.api_token,
				});
				return {
					content: [{ type: 'text', text: JSON.stringify(redactSessionLink(data), null, 2) }],
				};
			} catch (err) {
				return apiErrorResult(err);
			}
		},
	);
}
