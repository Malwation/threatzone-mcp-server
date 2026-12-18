import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { apiRequest } from '../client.js';
import { apiErrorResult } from '../errors.js';
import { apiPath } from '../path.js';
import { LIST_ENVELOPE } from './list-envelope.js';

export function registerSubmissionThreatTools(server: McpServer): void {
	// --- tz_submission_mitre ---
	server.tool(
		'tz_submission_mitre',
		`MITRE ATT&CK techniques of the dynamic analysis. Each item has \`techniqueId\`, \`name\`, \`tacticIds\`, \`tacticNames\`, \`score\`, \`inVerdictChain\` and \`attempted\`. \`attempted\` is true when the sandbox did not confirm the evidence, for example a blocked connection. ${LIST_ENVELOPE} \`items\` is empty when no technique matched.`,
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
					path: apiPath`/submissions/${args.uuid}/mitre`,
					apiToken: args.api_token,
				});
				return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
			} catch (err) {
				return apiErrorResult(err);
			}
		},
	);

	// --- tz_submission_extracted_configs ---
	server.tool(
		'tz_submission_extracted_configs',
		'Malware configurations from the config extractors (C2 endpoints, keys, family settings). One item for each family and `configHash`. The same configuration on two artifacts is one item, and `artifacts` lists both. `c2s` gives each C2 entry as a string, and `c2Details` gives the same entries as `{raw, host, port, url}`. An empty `items` list means that no known family was found. See `families` in tz_submission_get.',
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
					path: apiPath`/submissions/${args.uuid}/extracted-configs`,
					apiToken: args.api_token,
				});
				return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
			} catch (err) {
				return apiErrorResult(err);
			}
		},
	);

	// --- tz_submission_eml_analysis ---
	server.tool(
		'tz_submission_eml_analysis',
		'Email analysis of the `.eml` artifacts of the submission: headers, attachments with hashes and artifact IDs, SPF, DKIM and DMARC results, body links, sender domain and QR codes. The route does not wait for the dynamic analysis. A submission without email artifacts returns an empty `items` list. Returns the list envelope on one page.',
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
					path: apiPath`/submissions/${args.uuid}/eml-analysis`,
					apiToken: args.api_token,
				});
				return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
			} catch (err) {
				return apiErrorResult(err);
			}
		},
	);
}
