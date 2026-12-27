import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { apiRequest } from '../client.js';
import { apiErrorResult } from '../errors.js';
import { apiPath } from '../path.js';
import { LIST_ENVELOPE, NETWORK_BACKGROUND_NOTE, OFFSET_PAGING } from './list-envelope.js';

export function registerSubmissionNetworkTools(server: McpServer): void {
	// --- tz_network_summary ---
	server.tool(
		'tz_network_summary',
		'Network counts of the dynamic analysis: `dnsCount`, `httpCount`, `tcpCount`, `udpCount`, `threatCount`, `exfilRequestCount` and `typedCredentialCount`. When `countsAvailable` is false, the sandbox has no network evidence, so a count of 0 does not mean "no network activity". `availability.state` gives the cause. `expiredCategories` names the network data that the retention policy removed, so a count of 0 for such a category is not a result.',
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
					path: apiPath`/submissions/${args.uuid}/network/summary`,
					apiToken: args.api_token,
				});
				return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
			} catch (err) {
				return apiErrorResult(err);
			}
		},
	);

	// --- tz_network_dns ---
	server.tool(
		'tz_network_dns',
		`DNS queries of the dynamic analysis (host, type, rcode, records, answered). ${LIST_ENVELOPE} ${OFFSET_PAGING} ${NETWORK_BACKGROUND_NOTE}`,
		{
			uuid: z.string().describe('Submission UUID'),
			api_token: z
				.string()
				.optional()
				.describe('Override THREATZONE_API_TOKEN env var for this call'),
			limit: z
				.number()
				.int()
				.min(1)
				.max(1000)
				.optional()
				.describe('Rows per page (default 1000, max 1000).'),
			skip: z
				.number()
				.int()
				.min(0)
				.optional()
				.describe('Number of results to skip (for offset pagination)'),
		},
		async (args): Promise<CallToolResult> => {
			try {
				const data = await apiRequest({
					path: apiPath`/submissions/${args.uuid}/network/dns`,
					query: {
						pageSize: args.limit,
						skip: args.skip,
					},
					apiToken: args.api_token,
				});
				return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
			} catch (err) {
				return apiErrorResult(err);
			}
		},
	);

	// --- tz_network_http ---
	server.tool(
		'tz_network_http',
		`HTTP requests of the dynamic analysis (host, ip, port, method, path, answered). In a run without internet access, each connection attempt is a row with \`answered: false\`. ${LIST_ENVELOPE} ${OFFSET_PAGING} ${NETWORK_BACKGROUND_NOTE}`,
		{
			uuid: z.string().describe('Submission UUID'),
			api_token: z
				.string()
				.optional()
				.describe('Override THREATZONE_API_TOKEN env var for this call'),
			limit: z
				.number()
				.int()
				.min(1)
				.max(1000)
				.optional()
				.describe('Rows per page (default 1000, max 1000).'),
			skip: z
				.number()
				.int()
				.min(0)
				.optional()
				.describe('Number of results to skip (for offset pagination)'),
		},
		async (args): Promise<CallToolResult> => {
			try {
				const data = await apiRequest({
					path: apiPath`/submissions/${args.uuid}/network/http`,
					query: {
						pageSize: args.limit,
						skip: args.skip,
					},
					apiToken: args.api_token,
				});
				return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
			} catch (err) {
				return apiErrorResult(err);
			}
		},
	);

	// --- tz_network_tcp ---
	server.tool(
		'tz_network_tcp',
		`TCP connections observed during dynamic analysis (source IP/port, destination IP/port, byte counts). ${LIST_ENVELOPE} ${OFFSET_PAGING} ${NETWORK_BACKGROUND_NOTE}`,
		{
			uuid: z.string().describe('Submission UUID'),
			api_token: z
				.string()
				.optional()
				.describe('Override THREATZONE_API_TOKEN env var for this call'),
			limit: z
				.number()
				.int()
				.min(1)
				.max(1000)
				.optional()
				.describe('Rows per page (default 1000, max 1000).'),
			skip: z
				.number()
				.int()
				.min(0)
				.optional()
				.describe('Number of results to skip (for offset pagination)'),
		},
		async (args): Promise<CallToolResult> => {
			try {
				const data = await apiRequest({
					path: apiPath`/submissions/${args.uuid}/network/tcp`,
					query: {
						pageSize: args.limit,
						skip: args.skip,
					},
					apiToken: args.api_token,
				});
				return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
			} catch (err) {
				return apiErrorResult(err);
			}
		},
	);

	// --- tz_network_udp ---
	server.tool(
		'tz_network_udp',
		`UDP connections observed during dynamic analysis (source IP/port, destination IP/port, byte counts). ${LIST_ENVELOPE} ${OFFSET_PAGING} ${NETWORK_BACKGROUND_NOTE}`,
		{
			uuid: z.string().describe('Submission UUID'),
			api_token: z
				.string()
				.optional()
				.describe('Override THREATZONE_API_TOKEN env var for this call'),
			limit: z
				.number()
				.int()
				.min(1)
				.max(1000)
				.optional()
				.describe('Rows per page (default 1000, max 1000).'),
			skip: z
				.number()
				.int()
				.min(0)
				.optional()
				.describe('Number of results to skip (for offset pagination)'),
		},
		async (args): Promise<CallToolResult> => {
			try {
				const data = await apiRequest({
					path: apiPath`/submissions/${args.uuid}/network/udp`,
					query: {
						pageSize: args.limit,
						skip: args.skip,
					},
					apiToken: args.api_token,
				});
				return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
			} catch (err) {
				return apiErrorResult(err);
			}
		},
	);

	// --- tz_network_threats ---
	server.tool(
		'tz_network_threats',
		`Suricata-style network threat detections from dynamic analysis (signature, severity, src/dst). ${LIST_ENVELOPE} ${OFFSET_PAGING} ${NETWORK_BACKGROUND_NOTE}`,
		{
			uuid: z.string().describe('Submission UUID'),
			api_token: z
				.string()
				.optional()
				.describe('Override THREATZONE_API_TOKEN env var for this call'),
			limit: z
				.number()
				.int()
				.min(1)
				.max(1000)
				.optional()
				.describe('Rows per page (default 1000, max 1000).'),
			skip: z
				.number()
				.int()
				.min(0)
				.optional()
				.describe('Number of results to skip (for offset pagination)'),
		},
		async (args): Promise<CallToolResult> => {
			try {
				const data = await apiRequest({
					path: apiPath`/submissions/${args.uuid}/network/threats`,
					query: {
						pageSize: args.limit,
						skip: args.skip,
					},
					apiToken: args.api_token,
				});
				return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
			} catch (err) {
				return apiErrorResult(err);
			}
		},
	);

	// --- tz_network_typed_credentials ---
	server.tool(
		'tz_network_typed_credentials',
		`Credentials of the fake identity that Human Simulation typed into a login page, which the page then sent to another site. ${LIST_ENVELOPE} ${OFFSET_PAGING} tz_network_summary gives the count in \`typedCredentialCount\`.`,
		{
			uuid: z.string().describe('Submission UUID'),
			api_token: z
				.string()
				.optional()
				.describe('Override THREATZONE_API_TOKEN env var for this call'),
			limit: z
				.number()
				.int()
				.min(1)
				.max(1000)
				.optional()
				.describe('Rows per page (default 1000, max 1000).'),
			skip: z
				.number()
				.int()
				.min(0)
				.optional()
				.describe('Number of results to skip (for offset pagination)'),
		},
		async (args): Promise<CallToolResult> => {
			try {
				const data = await apiRequest({
					path: apiPath`/submissions/${args.uuid}/network/typed-credentials`,
					query: {
						pageSize: args.limit,
						skip: args.skip,
					},
					apiToken: args.api_token,
				});
				return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
			} catch (err) {
				return apiErrorResult(err);
			}
		},
	);
}
