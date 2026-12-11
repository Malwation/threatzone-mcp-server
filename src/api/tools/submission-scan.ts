import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { apiRequest } from '../client.js';
import { apiErrorResult } from '../errors.js';
import { apiPath } from '../path.js';

export function registerSubmissionScanTools(server: McpServer): void {
	// --- tz_submission_static_scan ---
	server.tool(
		'tz_submission_static_scan',
		'Static scan report of the submission: `format`, `level`, `score`, `fileInfo` and the fields of the file format, for example `peExeHeaders`, `imports` and `peExeSections` for a PE file. The fields of other formats are null.',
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
					path: apiPath`/submissions/${args.uuid}/static-scan`,
					apiToken: args.api_token,
				});
				return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
			} catch (err) {
				return apiErrorResult(err);
			}
		},
	);

	// --- tz_submission_cdr ---
	server.tool(
		'tz_submission_cdr',
		'CDR (Content Disarm and Reconstruction) result: `status`, the `sanitized` and `removed` element lists, `sanitizedFileInfo` (name, hashes and `downloadLink` of the clean file) and `elapsedSeconds`. To download the clean file, use tz_download_cdr.',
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
					path: apiPath`/submissions/${args.uuid}/cdr`,
					apiToken: args.api_token,
				});
				return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
			} catch (err) {
				return apiErrorResult(err);
			}
		},
	);

	// --- tz_submission_signature_check ---
	server.tool(
		'tz_submission_signature_check',
		'Code-signing check for each artifact. Each item has `artifactId` and `data`: `signed`, `verified`, `verificationStatus` (`verified`, `unsigned`, `invalid_signature`, `revoked_certificate`, `expired_certificate`, `self_signed_certificate`, `untrusted_certificate`, `not_verified`, `failed` or `unknown`) and the certificates.',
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
					path: apiPath`/submissions/${args.uuid}/signature-check`,
					apiToken: args.api_token,
				});
				return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
			} catch (err) {
				return apiErrorResult(err);
			}
		},
	);
}
