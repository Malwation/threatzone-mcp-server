import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { apiRequest } from '../client.js';
import { apiErrorResult } from '../errors.js';
import { apiPath } from '../path.js';

export function registerSubmissionUrlTools(server: McpServer): void {
	// --- tz_submission_url_analysis ---
	server.tool(
		'tz_submission_url_analysis',
		'Full URL analysis report (page screenshot reference, certificate, redirect chain, threat verdict). Returns 409 URL_ANALYSIS_REPORT_UNAVAILABLE for non-URL submissions or incomplete analyses. Check `tz_submission_get` `type` field first to confirm the submission is `url`.',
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
					path: apiPath`/submissions/${args.uuid}/url-analysis`,
					apiToken: args.api_token,
				});
				return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
			} catch (err) {
				return apiErrorResult(err);
			}
		},
	);

	// --- tz_submission_url_similar ---
	server.tool(
		'tz_submission_url_similar',
		`Other URL analyses whose pages share page fingerprints with this one. Returns the list envelope on one page: \`next\` is always null, and \`total\` can be larger than the item count. Raise \`limit\` (max 50) to read more. The list holds only reports that you can open. URL submissions only; another submission type returns 409 URL_ANALYSIS_REPORT_UNAVAILABLE.`,
		{
			uuid: z.string().describe('Submission UUID'),
			limit: z
				.number()
				.int()
				.min(1)
				.max(50)
				.optional()
				.describe('Items to return (max 50, default 20)'),
			api_token: z
				.string()
				.optional()
				.describe('Override THREATZONE_API_TOKEN env var for this call'),
		},
		async (args): Promise<CallToolResult> => {
			try {
				const data = await apiRequest({
					path: apiPath`/submissions/${args.uuid}/url-analysis/similar`,
					query: { pageSize: args.limit },
					apiToken: args.api_token,
				});
				return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
			} catch (err) {
				return apiErrorResult(err);
			}
		},
	);

	// --- tz_submission_media_list ---
	server.tool(
		'tz_submission_media_list',
		'List the media files of the submission: the screenshots and the screen recording of a sandbox run, or the frames and the session recording of a URL analysis. Pass the `id` of an item (not `name`) as `file_id` to tz_download_media. Returns the list envelope on one page.',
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
					path: apiPath`/submissions/${args.uuid}/media`,
					apiToken: args.api_token,
				});
				return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
			} catch (err) {
				return apiErrorResult(err);
			}
		},
	);
}
