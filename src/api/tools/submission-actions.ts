import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { apiRequest } from '../client.js';
import { apiErrorResult } from '../errors.js';
import { apiPath } from '../path.js';
import { DESTRUCTIVE_WRITE, NON_DESTRUCTIVE_WRITE } from './annotations.js';

const apiToken = z
	.string()
	.optional()
	.describe('Override THREATZONE_API_TOKEN env var for this call');

export function registerSubmissionActionTools(server: McpServer): void {
	// --- tz_submission_tag_add ---
	server.tool(
		'tz_submission_tag_add',
		'Add a user tag to a submission. Only the owner or a workspace admin can do this. A submission holds at most 3 user tags; a fourth returns 409 TAG_LIMIT_REACHED. A value that the submission already has returns 409 CONFLICT. Returns the tag list as the list envelope { items, total, page, pageSize, next }.',
		{
			uuid: z.string().describe('Submission UUID'),
			value: z.string().min(1).max(24).describe('Tag value, 1 to 24 characters.'),
			api_token: apiToken,
		},
		NON_DESTRUCTIVE_WRITE,
		async (args): Promise<CallToolResult> => {
			try {
				const data = await apiRequest({
					path: apiPath`/submissions/${args.uuid}/tags`,
					method: 'POST',
					body: { value: args.value },
					apiToken: args.api_token,
				});
				return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
			} catch (err) {
				return apiErrorResult(err);
			}
		},
	);

	// --- tz_submission_tag_remove ---
	server.tool(
		'tz_submission_tag_remove',
		'Remove a user tag from a submission. Only the owner or a workspace admin can do this. Returns the tag list as the list envelope { items, total, page, pageSize, next }.',
		{
			uuid: z.string().describe('Submission UUID'),
			value: z.string().min(1).describe('Tag value'),
			api_token: apiToken,
		},
		NON_DESTRUCTIVE_WRITE,
		async (args): Promise<CallToolResult> => {
			try {
				const data = await apiRequest({
					path: apiPath`/submissions/${args.uuid}/tags/${args.value}`,
					method: 'DELETE',
					apiToken: args.api_token,
				});
				return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
			} catch (err) {
				return apiErrorResult(err);
			}
		},
	);

	// --- tz_submission_private_set ---
	server.tool(
		'tz_submission_private_set',
		'Set the private flag of a submission. private=false makes the submission visible to other workspaces. Only the owner or a workspace admin can do this; a plan without private submissions returns 403 PLAN_FEATURE_NOT_ALLOWED. Returns the submission detail.',
		{
			uuid: z.string().describe('Submission UUID'),
			private: z.boolean().describe('true keeps the submission private'),
			api_token: apiToken,
		},
		NON_DESTRUCTIVE_WRITE,
		async (args): Promise<CallToolResult> => {
			try {
				const data = await apiRequest({
					path: apiPath`/submissions/${args.uuid}`,
					method: 'PATCH',
					body: { private: args.private },
					apiToken: args.api_token,
				});
				return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
			} catch (err) {
				return apiErrorResult(err);
			}
		},
	);

	// --- tz_submission_delete ---
	server.tool(
		'tz_submission_delete',
		'Delete a submission. The API cannot undo this. Only the owner or a workspace admin can do this. A submission under legal hold is not deleted (409 RETENTION_HELD).',
		{
			uuid: z.string().describe('Submission UUID'),
			api_token: apiToken,
		},
		DESTRUCTIVE_WRITE,
		async (args): Promise<CallToolResult> => {
			try {
				await apiRequest({
					path: apiPath`/submissions/${args.uuid}`,
					method: 'DELETE',
					apiToken: args.api_token,
				});
				return { content: [{ type: 'text', text: `Submission ${args.uuid} deleted.` }] };
			} catch (err) {
				return apiErrorResult(err);
			}
		},
	);

	// --- tz_dynamic_session_extend ---
	server.tool(
		'tz_dynamic_session_extend',
		`Extend the running dynamic analysis of a file submission by the step that the platform sets. Each call uses one of \`extensionsMax\` extensions. Returns { state, expiresAt, remainingSeconds, extensionsUsed, extensionsMax }: expiresAt is the ISO 8601 end time and remainingSeconds the seconds left now. If a call fails with a timeout, do not call extend again at once: read the session with tz_dynamic_session first. Errors: 403 PLAN_FEATURE_NOT_ALLOWED (the plan cannot extend a run), 409 SESSION_NOT_RUNNING (the run is not in progress), 409 SESSION_EXTENSION_LIMIT_REACHED (all extensions are used), 503 SESSION_SERVICE_UNAVAILABLE (retry after a short wait).`,
		{
			uuid: z.string().describe('Submission UUID'),
			api_token: apiToken,
		},
		NON_DESTRUCTIVE_WRITE,
		async (args): Promise<CallToolResult> => {
			try {
				const data = await apiRequest({
					path: apiPath`/submissions/${args.uuid}/dynamic/session/extend`,
					method: 'POST',
					apiToken: args.api_token,
				});
				return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
			} catch (err) {
				return apiErrorResult(err);
			}
		},
	);

	// --- tz_dynamic_session_stop ---
	server.tool(
		'tz_dynamic_session_stop',
		`Stop the running dynamic analysis now. This cannot be undone. Returns { state, expiresAt, remainingSeconds, extensionsUsed, extensionsMax }: expiresAt is the ISO 8601 end time and remainingSeconds the seconds left now. After a stop, state is stopped, expiresAt is the stop time and remainingSeconds is 0. If a call fails with a timeout, read the session with tz_dynamic_session before you call stop again. A run that is not in progress returns 409 SESSION_NOT_RUNNING. A repeated stop can return 200 or 503 SESSION_SERVICE_UNAVAILABLE until the run state settles.`,
		{
			uuid: z.string().describe('Submission UUID'),
			api_token: apiToken,
		},
		DESTRUCTIVE_WRITE,
		async (args): Promise<CallToolResult> => {
			try {
				const data = await apiRequest({
					path: apiPath`/submissions/${args.uuid}/dynamic/session/stop`,
					method: 'POST',
					apiToken: args.api_token,
				});
				return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
			} catch (err) {
				return apiErrorResult(err);
			}
		},
	);

	// --- tz_url_session_extend ---
	server.tool(
		'tz_url_session_extend',
		`Extend the running interactive URL-analysis session by the step that the platform sets. Each call uses one of \`extensionsMax\` extensions. Returns { state, expiresAt, remainingSeconds, extensionsUsed, extensionsMax }: expiresAt is the ISO 8601 end time and remainingSeconds the seconds left now. Errors: 404 SESSION_NOT_FOUND (no interactive session), 403 PLAN_FEATURE_NOT_ALLOWED, 409 SESSION_NOT_RUNNING, 409 SESSION_EXTENSION_LIMIT_REACHED, 503 SESSION_SERVICE_UNAVAILABLE.`,
		{
			uuid: z.string().describe('Submission UUID'),
			api_token: apiToken,
		},
		NON_DESTRUCTIVE_WRITE,
		async (args): Promise<CallToolResult> => {
			try {
				const data = await apiRequest({
					path: apiPath`/submissions/${args.uuid}/url-analysis/session/extend`,
					method: 'POST',
					apiToken: args.api_token,
				});
				return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
			} catch (err) {
				return apiErrorResult(err);
			}
		},
	);
}
