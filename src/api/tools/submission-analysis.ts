import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { apiRequest } from '../client.js';
import { apiErrorResult } from '../errors.js';
import { apiPath } from '../path.js';
import { SUBMISSION_LEVELS } from './levels.js';
import { LIST_ENVELOPE, PAGE_PAGING } from './list-envelope.js';
import { oneOrMany, toList } from './one-or-many.js';

const IOC_TYPES = [
	'ip',
	'domain',
	'url',
	'email',
	'sha512',
	'sha256',
	'sha1',
	'md5',
	'registry',
	'path',
	'uuid',
	'mutex',
	'pipe',
	'scheduled_task',
	'service',
	'registry_value',
	'root_certificate',
	'config_hash',
	'file',
] as const;

const ARTIFACT_TYPES = [
	'sample',
	'compressed_file_entry',
	'malware_config',
	'memory_dump',
	'file_dump',
	'pcap',
	'deobfuscated_code',
	'process_dump',
	'unpacked_file',
	'yara_rule',
	'email_file',
	'email_attachment',
	'embedded_file',
	'unknown',
	'downloaded_file',
] as const;

const ARTIFACT_ANALYSIS_STATUSES = [
	'not_analyzed',
	'analyzing',
	'analyzed',
	'failed',
	'skipped',
] as const;

export function registerSubmissionAnalysisTools(server: McpServer): void {
	// --- tz_submission_summary ---
	server.tool(
		'tz_submission_summary',
		'Submission counts in one call: `score`, `level`, `levelReasons`, `finalized`, `family` and `families`, the indicator count per level, the counts of behaviour events, syscalls, IoCs, YARA rules, configs, artifacts and MITRE techniques, and the network counts. `network` is null when the submission has no completed dynamic report. For the status of each report, use tz_submission_get.',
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
					path: apiPath`/submissions/${args.uuid}/summary`,
					apiToken: args.api_token,
				});
				return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
			} catch (err) {
				return apiErrorResult(err);
			}
		},
	);

	// --- tz_submission_indicators ---
	server.tool(
		'tz_submission_indicators',
		`Indicators of the submission: the rule hits of the dynamic analysis and the rows of the other engines (static scan, YARA, config extractor, IoC extractor, signature check, CDR, email and URL analysis). \`source\` names the engine of a row. \`levels\` gives the count for each level. ${LIST_ENVELOPE} ${PAGE_PAGING}`,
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
				.max(100)
				.optional()
				.describe('Items per page (default 20, max 100).'),
			level: z.enum(SUBMISSION_LEVELS).optional().describe('Filter by indicator threat level'),
			category: z
				.string()
				.optional()
				.describe('Only indicators whose `category` list contains this value.'),
			pid: z.number().int().optional().describe('Filter by process ID'),
			attackCode: z
				.string()
				.optional()
				.describe('Filter by MITRE ATT&CK technique code (e.g. T1055)'),
			format: z
				.enum(['markdown'])
				.optional()
				.describe(
					'Set `markdown` to get the structured markdown text of a dynamic row in `description`. Without it, `description` is one short plain text.',
				),
		},
		async (args): Promise<CallToolResult> => {
			try {
				const data = await apiRequest({
					path: apiPath`/submissions/${args.uuid}/indicators`,
					query: {
						page: args.page,
						pageSize: args.limit,
						level: args.level,
						category: args.category,
						pid: args.pid,
						attackCode: args.attackCode,
						format: args.format,
					},
					apiToken: args.api_token,
				});
				return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
			} catch (err) {
				return apiErrorResult(err);
			}
		},
	);

	// --- tz_submission_iocs ---
	server.tool(
		'tz_submission_iocs',
		`Indicators of Compromise of the submission: IPs, domains, URLs, files and hashes, registry keys, paths, mutexes and more. The tool returns the report set: the IoC tier, one item for each IoC row, without labelled values. Without filters, its \`total\` equals \`iocCount\` of tz_submission_summary. ${LIST_ENVELOPE} ${PAGE_PAGING}`,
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
				.max(100)
				.optional()
				.describe('Items per page (default 20, max 100).'),
			type: oneOrMany(IOC_TYPES)
				.optional()
				.describe(
					'IoC type, or a list of types. In the default listing a file is one item of type `file`; its hashes are in `file`.',
				),
			artifacts: z
				.array(z.string())
				.max(1000)
				.optional()
				.describe(
					'Only values found in one of these artifacts (up to 1000 ids from tz_submission_artifacts).',
				),
			pid: z
				.number()
				.int()
				.optional()
				.describe('Only values that the process with this PID used, wrote or created.'),
			search: z
				.string()
				.max(512)
				.optional()
				.describe('Only values that contain this text, in any letter case (max 512 characters).'),
			tier: z
				.enum(['ioc', 'strings', 'all'])
				.optional()
				.describe(
					'Which tier to list (default `ioc`). `strings` lists values that only strings found in the files hold. `all` lists both tiers, each item with its `tier`. `tier=all&group=value` lists every stored value.',
				),
			group: z
				.enum(['value', 'file'])
				.optional()
				.describe(
					'How to group items (default `file`). `file` lists one item for each IoC row, and a file is one item of type `file`. `value` lists one item for each stored type and value, and each hash of a file is its own item. `tier=all&group=value` lists every stored value.',
				),
		},
		async (args): Promise<CallToolResult> => {
			try {
				const data = await apiRequest({
					path: apiPath`/submissions/${args.uuid}/iocs`,
					query: {
						page: args.page,
						pageSize: args.limit,
						types: toList(args.type),
						artifacts: args.artifacts,
						pid: args.pid,
						search: args.search,
						tier: args.tier,
						group: args.group,
					},
					apiToken: args.api_token,
				});
				return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
			} catch (err) {
				return apiErrorResult(err);
			}
		},
	);

	// --- tz_submission_yara_rules ---
	server.tool(
		'tz_submission_yara_rules',
		`YARA rule matches of the submission. Each item has \`level\` (threat level), \`tag\` (engine class) and \`family\`. ${LIST_ENVELOPE} ${PAGE_PAGING}`,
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
				.max(100)
				.optional()
				.describe('Items per page (default 20, max 100).'),
			level: z.enum(SUBMISSION_LEVELS).optional().describe('Filter by the level of the YARA match'),
		},
		async (args): Promise<CallToolResult> => {
			try {
				const data = await apiRequest({
					path: apiPath`/submissions/${args.uuid}/yara-rules`,
					query: {
						page: args.page,
						pageSize: args.limit,
						level: args.level,
					},
					apiToken: args.api_token,
				});
				return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
			} catch (err) {
				return apiErrorResult(err);
			}
		},
	);

	// --- tz_submission_artifacts ---
	server.tool(
		'tz_submission_artifacts',
		`Artifacts of the submission: the sample, dropped and downloaded files, memory dumps, PCAPs, generated YARA rules and other extracted files. Without \`page\` and \`limit\` the API returns every artifact on one page. With either of them it returns one page (default 20, max 100). ${LIST_ENVELOPE} ${PAGE_PAGING}`,
		{
			uuid: z.string().describe('Submission UUID'),
			page: z.number().int().min(1).optional().describe('1-based page (default 1)'),
			limit: z
				.number()
				.int()
				.min(1)
				.max(100)
				.optional()
				.describe('Items per page (max 100, default 20)'),
			type: oneOrMany(ARTIFACT_TYPES)
				.optional()
				.describe('Artifact type or a list of types, for example memory_dump or downloaded_file.'),
			analysisStatus: oneOrMany(ARTIFACT_ANALYSIS_STATUSES)
				.optional()
				.describe(
					'Analysis status of the artifact, or a list. An artifact without an engine job is not_analyzed.',
				),
			api_token: z
				.string()
				.optional()
				.describe('Override THREATZONE_API_TOKEN env var for this call'),
		},
		async (args): Promise<CallToolResult> => {
			try {
				const data = await apiRequest({
					path: apiPath`/submissions/${args.uuid}/artifacts`,
					query: {
						page: args.page,
						pageSize: args.limit,
						type: toList(args.type),
						analysisStatus: toList(args.analysisStatus),
					},
					apiToken: args.api_token,
				});
				return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
			} catch (err) {
				return apiErrorResult(err);
			}
		},
	);

	// --- tz_submission_artifact_get ---
	server.tool(
		'tz_submission_artifact_get',
		'One artifact of the submission by id, with the same fields as an item of tz_submission_artifacts. Returns 404 ARTIFACT_NOT_FOUND when the id is not an artifact of this submission.',
		{
			uuid: z.string().describe('Submission UUID'),
			artifactId: z.string().describe('Artifact id from tz_submission_artifacts'),
			api_token: z
				.string()
				.optional()
				.describe('Override THREATZONE_API_TOKEN env var for this call'),
		},
		async (args): Promise<CallToolResult> => {
			try {
				const data = await apiRequest({
					path: apiPath`/submissions/${args.uuid}/artifacts/${args.artifactId}`,
					apiToken: args.api_token,
				});
				return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
			} catch (err) {
				return apiErrorResult(err);
			}
		},
	);
}
