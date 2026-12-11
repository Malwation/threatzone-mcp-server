import { z } from 'zod';
import { SUBMISSION_LEVELS } from './levels.js';

const REPORT_TYPES = ['dynamic', 'static', 'cdr', 'url_analysis'] as const;
const REPORT_STATUSES = [
	'error',
	'not_started',
	'accepted',
	'in_progress',
	'clean_up',
	'completed',
] as const;
const AI_REPORT_STATUSES = ['in_progress', 'completed', 'failed', 'stale'] as const;

export const SUBMISSION_FILTERS = {
	level: z
		.array(z.enum(SUBMISSION_LEVELS))
		.optional()
		.describe('Filter by threat level (can specify multiple)'),
	type: z.enum(['file', 'url']).optional().describe('Filter by submission type'),
	sha256: z.string().optional().describe('SHA256 hash, exact match.'),
	filename: z
		.string()
		.optional()
		.describe(
			'Old name of `search`. The tool sends it as the free-text `search` query (file name, URL or UUID prefix); when `search` is also set, `search` is used.',
		),
	startDate: z.string().optional().describe('ISO 8601 start date filter (createdAt >= startDate)'),
	endDate: z.string().optional().describe('ISO 8601 end date filter (createdAt <= endDate)'),
	private: z.boolean().optional().describe('true = private only, false = public only'),
	tags: z.array(z.string()).optional().describe('Filter by tags (submissions matching any tag)'),
	family: z
		.array(z.string())
		.optional()
		.describe('Malware family names (case-insensitive, any of them)'),
	configExtracted: z
		.boolean()
		.optional()
		.describe('true = a config extractor named a family; false = no config named a family'),
	scope: z
		.enum(['workspace', 'public', 'all'])
		.optional()
		.describe(
			'workspace = the submissions of your workspace, private and public; public = the public submissions of every workspace, yours included; all = both (default)',
		),
	reportType: z
		.enum(REPORT_TYPES)
		.optional()
		.describe('Only submissions with a report of this type.'),
	reportStatus: z
		.enum(REPORT_STATUSES)
		.optional()
		.describe(
			'Only submissions with a report in this status. With reportType, the report of that type has the status.',
		),
	environment: z
		.string()
		.optional()
		.describe('Sandbox environment key from tz_config_environments'),
	aiReportStatus: z
		.enum(AI_REPORT_STATUSES)
		.optional()
		.describe('Only submissions whose AI report has this status.'),
	search: z
		.string()
		.max(255)
		.optional()
		.describe(
			'Free text, max 255 characters. Matches part of the file name or the URL, without case. Hex digits and dashes also match the start of the UUID.',
		),
	minScore: z
		.number()
		.int()
		.min(0)
		.max(100)
		.optional()
		.describe(
			'Lowest submission score, 0 to 100, inclusive. A submission without a score does not match.',
		),
	maxScore: z
		.number()
		.int()
		.min(0)
		.max(100)
		.optional()
		.describe(
			'Highest submission score, 0 to 100, inclusive. A submission without a score does not match.',
		),
};

export type SubmissionFilterArgs = {
	[K in keyof typeof SUBMISSION_FILTERS]?: z.infer<(typeof SUBMISSION_FILTERS)[K]>;
};

export function submissionFilterQuery(
	args: SubmissionFilterArgs,
): Record<string, string | number | boolean | string[] | undefined> {
	return {
		level: args.level,
		type: args.type,
		sha256: args.sha256,
		startDate: args.startDate,
		endDate: args.endDate,
		private: args.private,
		tags: args.tags,
		family: args.family,
		configExtracted: args.configExtracted,
		scope: args.scope,
		reportType: args.reportType,
		reportStatus: args.reportStatus,
		environment: args.environment,
		aiReportStatus: args.aiReportStatus,
		search: args.search ?? args.filename,
		minScore: args.minScore,
		maxScore: args.maxScore,
	};
}
