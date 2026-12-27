import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { apiRequest } from '../client.js';
import { apiErrorResult } from '../errors.js';

export function registerAccountTools(server: McpServer): void {
	server.tool(
		'tz_me',
		'Get account information for the authenticated API token: user details, workspace, subscription plan, current usage counters (daily submissions, concurrent slots), and enabled analysis modules. The fields apiRequestCount and apiLimit are deprecated (sunset 2027-06-30) and mirror the create group only: call tz_quota for the usage and limits of every request group. This call belongs to the free group and does not use the monthly quota.',
		{
			api_token: z
				.string()
				.optional()
				.describe('Override THREATZONE_API_TOKEN env var for this call'),
		},
		async (args): Promise<CallToolResult> => {
			try {
				const data = await apiRequest({ path: '/me', apiToken: args.api_token });
				return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
			} catch (err) {
				return apiErrorResult(err);
			}
		},
	);

	server.tool(
		'tz_quota',
		'Get the API quota of the authenticated API token: for each request group (create, status, read, list_search, download, free) the monthly limit, the used count, the remaining count, and the per-minute limit. A limit of -1 is unlimited; a monthly limit of 0 means the plan does not include the group. The free group has monthly null (no monthly limit). A per-minute limit of -1 or 0 means no per-minute limit. Also returns the UTC month (period) and the time when the monthly counters reset (resetsAt). Call it before a large batch and when a tool returns QUOTA_EXCEEDED, RATE_LIMITED or QUOTA_GROUP_NOT_IN_PLAN. This call belongs to the free group and does not use the monthly quota.',
		{
			api_token: z
				.string()
				.optional()
				.describe('Override THREATZONE_API_TOKEN env var for this call'),
		},
		async (args): Promise<CallToolResult> => {
			try {
				const data = await apiRequest({ path: '/quota', apiToken: args.api_token });
				return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
			} catch (err) {
				return apiErrorResult(err);
			}
		},
	);
}
