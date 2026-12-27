import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { apiRequest } from '../client.js';
import { apiErrorResult } from '../errors.js';
import { apiPath } from '../path.js';
import { LIST_ENVELOPE, PAGE_PAGING } from './list-envelope.js';
import { SUBMISSION_FILTERS, submissionFilterQuery } from './submission-filters.js';

export function registerSubmissionBrowseTools(server: McpServer): void {
	// --- tz_submissions_list ---
	server.tool(
		'tz_submissions_list',
		`List submissions with filters: level, family, configExtracted, scope, reportType, reportStatus, environment, aiReportStatus, search, minScore, maxScore, type, sha256, filename, date range, private flag, tags. Each row has \`score\`, \`level\`, \`levelReasons\`, \`family\`, \`families\`, \`configExtracted\`. ${LIST_ENVELOPE} ${PAGE_PAGING}`,
		{
			api_token: z
				.string()
				.optional()
				.describe('Override THREATZONE_API_TOKEN env var for this call'),
			page: z.number().int().min(1).optional().describe('Page number (1-based, default 1)'),
			limit: z
				.number()
				.int()
				.min(1)
				.max(100)
				.optional()
				.describe('Items per page (max 100, default 20)'),
			...SUBMISSION_FILTERS,
			sort: z.enum(['createdAt']).optional().describe('Sort field (default createdAt)'),
			order: z.enum(['asc', 'desc']).optional().describe('Sort direction (default desc)'),
		},
		async (args): Promise<CallToolResult> => {
			try {
				const data = await apiRequest({
					path: '/submissions',
					query: {
						page: args.page,
						pageSize: args.limit,
						...submissionFilterQuery(args),
						sort: args.sort,
						order: args.order,
					},
					apiToken: args.api_token,
				});
				return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
			} catch (err) {
				return apiErrorResult(err);
			}
		},
	);

	// --- tz_submissions_metrics ---
	server.tool(
		'tz_submissions_metrics',
		'Count submissions that match the list filters. Returns `{ total, levels }`: the total and the count per level. Use it instead of paging through tz_submissions_list to count.',
		{
			api_token: z
				.string()
				.optional()
				.describe('Override THREATZONE_API_TOKEN env var for this call'),
			...SUBMISSION_FILTERS,
		},
		async (args): Promise<CallToolResult> => {
			try {
				const data = await apiRequest({
					path: '/submissions/metrics',
					query: submissionFilterQuery(args),
					apiToken: args.api_token,
				});
				return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
			} catch (err) {
				return apiErrorResult(err);
			}
		},
	);

	// --- tz_submission_get ---
	server.tool(
		'tz_submission_get',
		'Get the full submission detail by UUID: file metadata, hashes, `level` and `score`, `levelReasons` (codes that explain a weak level, for example a crashed sample), `families` (one object per family: `name`, `source`, `artifacts`, `rules`) with `family` and `configExtracted`, the attached reports (dynamic/static/cdr/url_analysis) with status and score, the indicator rollup and the MITRE techniques. `finalized` is true when the result is final; `lifecycle` is `queued`, `running`, `finalizing`, `done` or `failed`. `availability` lists the retention state of each data category (`category`, `state`: `available`, `expired`, `unresolved`, `not_produced` or `partial`, item counts, `expiresAt`, `expiredAt`, `expiryReason`): do not request details of an `expired` category. `availability` null or absent means that the state is not known, not that the data expired: request the data as usual.',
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
					path: apiPath`/submissions/${args.uuid}`,
					apiToken: args.api_token,
				});
				return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
			} catch (err) {
				return apiErrorResult(err);
			}
		},
	);

	// --- tz_submission_search_sha256 ---
	server.tool(
		'tz_submission_search_sha256',
		`Find submissions with this exact SHA-256 (your workspace and public submissions of other workspaces), newest first. ${LIST_ENVELOPE} ${PAGE_PAGING}`,
		{
			sha256: z.string().length(64).describe('SHA256 hex hash (64 characters)'),
			page: z.number().int().min(1).optional().describe('1-based page (default 1)'),
			limit: z
				.number()
				.int()
				.min(1)
				.max(100)
				.optional()
				.describe('Items per page (max 100, default 20)'),
			api_token: z
				.string()
				.optional()
				.describe('Override THREATZONE_API_TOKEN env var for this call'),
		},
		async (args): Promise<CallToolResult> => {
			try {
				const data = await apiRequest({
					path: apiPath`/submissions/search/sha256/${args.sha256}`,
					query: { page: args.page, pageSize: args.limit },
					apiToken: args.api_token,
				});
				return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
			} catch (err) {
				return apiErrorResult(err);
			}
		},
	);
}
