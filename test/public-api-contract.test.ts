import * as assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import {
	callTool,
	connectApiTools,
	type MockPublicApi,
	type RecordedRequest,
	type SchemaProperty,
	startMockPublicApi,
	toolSchema,
} from './helpers/mock-public-api.js';

type Operation = { query: Record<string, string[] | null>; body: string[] };

const OPERATIONS: Record<string, Operation> = JSON.parse(
	readFileSync(
		join(__dirname, '..', '..', 'test', 'fixtures', 'public-api-operations.json'),
		'utf-8',
	),
);

const UUID = '11111111-1111-4111-8111-111111111111';
const SHA256 = 'a'.repeat(64);
const FILE = { file_base64: Buffer.from('x').toString('base64'), filename: 'x.bin' };
const CONFIGURATIONS = { preScript: 'x', startArguments: 'x', networkConfig: 'x' };
const SUBMISSION_FILTERS = {
	level: ['malicious'],
	type: 'file',
	sha256: SHA256,
	filename: 'x',
	startDate: '2026-01-01',
	endDate: '2026-02-01',
	private: true,
	tags: ['x'],
	family: ['x'],
	configExtracted: true,
	scope: 'all',
	reportType: 'dynamic',
	reportStatus: 'completed',
	environment: 'w10_x64',
	aiReportStatus: 'completed',
	search: 'x',
	minScore: 1,
	maxScore: 9,
};

const TOOL_CALLS: ReadonlyArray<{ tool: string; args: Record<string, unknown> }> = [
	{ tool: 'tz_me', args: {} },
	{ tool: 'tz_quota', args: {} },
	{ tool: 'tz_config_metafields', args: {} },
	{ tool: 'tz_config_metafields_sandbox', args: {} },
	{ tool: 'tz_config_metafields_static', args: {} },
	{ tool: 'tz_config_metafields_cdr', args: {} },
	{ tool: 'tz_config_metafields_url', args: {} },
	{ tool: 'tz_config_metafields_open_in_browser', args: {} },
	{ tool: 'tz_config_environments', args: {} },
	{ tool: 'tz_network_configs_list', args: {} },
	{
		tool: 'tz_submissions_list',
		args: { page: 1, limit: 10, ...SUBMISSION_FILTERS, sort: 'createdAt', order: 'asc' },
	},
	{ tool: 'tz_submissions_metrics', args: SUBMISSION_FILTERS },
	{ tool: 'tz_submission_get', args: { uuid: UUID } },
	{ tool: 'tz_submission_search_sha256', args: { sha256: SHA256, page: 1, limit: 10 } },
	{ tool: 'tz_submission_summary', args: { uuid: UUID } },
	{
		tool: 'tz_submission_indicators',
		args: {
			uuid: UUID,
			page: 1,
			limit: 10,
			level: 'malicious',
			category: 'x',
			pid: 1,
			attackCode: 'T1055',
			format: 'markdown',
		},
	},
	{
		tool: 'tz_submission_iocs',
		args: {
			uuid: UUID,
			page: 1,
			limit: 10,
			type: ['mutex', 'file'],
			artifacts: ['a1', 'a2'],
			pid: 4,
			search: 'x',
			tier: 'all',
			group: 'value',
		},
	},
	{
		tool: 'tz_submission_yara_rules',
		args: { uuid: UUID, page: 1, limit: 10, level: 'malicious' },
	},
	{
		tool: 'tz_submission_artifacts',
		args: { uuid: UUID, page: 1, limit: 10, type: 'memory_dump', analysisStatus: 'not_analyzed' },
	},
	{ tool: 'tz_submission_artifact_get', args: { uuid: UUID, artifactId: 'a1' } },
	{ tool: 'tz_submission_processes', args: { uuid: UUID } },
	{ tool: 'tz_submission_process_tree', args: { uuid: UUID } },
	{
		tool: 'tz_submission_behaviours',
		args: {
			uuid: UUID,
			page: 1,
			limit: 10,
			pids: [1],
			operations: ['WriteFile'],
			types: ['file'],
			processNameContains: 'x',
		},
	},
	{ tool: 'tz_submission_syscalls', args: { uuid: UUID, page: 1, limit: 10 } },
	{ tool: 'tz_dynamic_session', args: { uuid: UUID } },
	{ tool: 'tz_dynamic_session_extend', args: { uuid: UUID } },
	{ tool: 'tz_dynamic_session_stop', args: { uuid: UUID } },
	{ tool: 'tz_url_session_extend', args: { uuid: UUID } },
	{ tool: 'tz_network_summary', args: { uuid: UUID } },
	{ tool: 'tz_network_dns', args: { uuid: UUID, limit: 10, skip: 1 } },
	{ tool: 'tz_network_http', args: { uuid: UUID, limit: 10, skip: 1 } },
	{ tool: 'tz_network_tcp', args: { uuid: UUID, limit: 10, skip: 1 } },
	{ tool: 'tz_network_udp', args: { uuid: UUID, limit: 10, skip: 1 } },
	{ tool: 'tz_network_threats', args: { uuid: UUID, limit: 10, skip: 1 } },
	{ tool: 'tz_network_typed_credentials', args: { uuid: UUID, limit: 10, skip: 1 } },
	{ tool: 'tz_submission_static_scan', args: { uuid: UUID } },
	{ tool: 'tz_submission_cdr', args: { uuid: UUID } },
	{ tool: 'tz_submission_signature_check', args: { uuid: UUID } },
	{ tool: 'tz_submission_mitre', args: { uuid: UUID } },
	{ tool: 'tz_submission_extracted_configs', args: { uuid: UUID } },
	{ tool: 'tz_submission_eml_analysis', args: { uuid: UUID } },
	{ tool: 'tz_submission_url_analysis', args: { uuid: UUID } },
	{ tool: 'tz_submission_url_similar', args: { uuid: UUID, limit: 10 } },
	{ tool: 'tz_submission_media_list', args: { uuid: UUID } },
	{ tool: 'tz_submission_tag_add', args: { uuid: UUID, value: 'x' } },
	{ tool: 'tz_submission_tag_remove', args: { uuid: UUID, value: 'x' } },
	{ tool: 'tz_submission_private_set', args: { uuid: UUID, private: true } },
	{ tool: 'tz_submission_delete', args: { uuid: UUID } },
	{ tool: 'tz_download_sample', args: { uuid: UUID } },
	{ tool: 'tz_download_artifact', args: { uuid: UUID, artifact_id: 'a1' } },
	{ tool: 'tz_download_pcap', args: { uuid: UUID } },
	{ tool: 'tz_download_yara_rule', args: { uuid: UUID } },
	{ tool: 'tz_download_html_report', args: { uuid: UUID } },
	{ tool: 'tz_download_cdr', args: { uuid: UUID } },
	{ tool: 'tz_download_screenshot', args: { uuid: UUID } },
	{ tool: 'tz_download_media', args: { uuid: UUID, file_id: 'f1' } },
	{ tool: 'tz_download_archive', args: { uuid: UUID, parts: ['raw-report', 'raw-eve'] } },
	{
		tool: 'tz_submit_sandbox',
		args: {
			...FILE,
			environment: 'w10_x64',
			metafields: { a: 1 },
			private: true,
			entrypoint: 'x',
			password: 'x',
			configurations: CONFIGURATIONS,
		},
	},
	{
		tool: 'tz_submit_static',
		args: { ...FILE, private: true, entrypoint: 'x', password: 'x', metafields: { a: 1 } },
	},
	{
		tool: 'tz_submit_cdr',
		args: { ...FILE, private: true, entrypoint: 'x', password: 'x', metafields: { a: 1 } },
	},
	{ tool: 'tz_submit_url', args: { url: 'https://example.com', private: true } },
	{
		tool: 'tz_submit_open_in_browser',
		args: {
			url: 'https://example.com',
			environment: 'w10_x64',
			metafields: { a: 1 },
			private: true,
			configurations: CONFIGURATIONS,
		},
	},
];

let api: MockPublicApi;

before(async () => {
	api = await startMockPublicApi();
	process.env.THREATZONE_API_BASE_URL = api.base;
	process.env.THREATZONE_API_TOKEN = 'tz_test-token-for-contract';
});

after(async () => {
	await api.close();
});

function findOperation(method: string, path: string): [string, Operation] | undefined {
	const matches = Object.entries(OPERATIONS).filter(([key]) => {
		const [keyMethod, template] = key.split(' ');
		const pattern = new RegExp(`^${template.replace(/\{[^}]+\}/g, '[^/]+')}$`);
		return keyMethod === method && pattern.test(path);
	});
	const placeholders = (key: string): number => key.split('{').length - 1;
	return matches.sort(([a], [b]) => placeholders(a) - placeholders(b))[0];
}

async function recordAll(): Promise<{ tool: string; request: RecordedRequest }[]> {
	const client = await connectApiTools('stdio');
	const recorded: { tool: string; request: RecordedRequest }[] = [];
	for (const { tool, args } of TOOL_CALLS) {
		api.requests.length = 0;
		await callTool(client, tool, args);
		assert.equal(api.requests.length, 1, `${tool} sends one request`);
		recorded.push({ tool, request: api.requests[0] });
	}
	return recorded;
}

test('TOOL_CALLS covers every tz_* tool', async () => {
	const { tools } = await (await connectApiTools('stdio')).listTools();
	const apiTools = tools
		.map((t) => t.name)
		.filter((name) => name.startsWith('tz_'))
		.sort();
	assert.deepEqual(TOOL_CALLS.map((c) => c.tool).sort(), apiTools);
});

const LOCAL_ARGS = new Set(['api_token', 'save_to', 'file_path', 'idempotency_key']);

test('TOOL_CALLS passes every argument of every tz_* tool', async () => {
	const client = await connectApiTools('stdio');
	for (const { tool, args } of TOOL_CALLS) {
		const { properties } = await toolSchema(client, tool);
		const missing = Object.keys(properties).filter((key) => !LOCAL_ARGS.has(key) && !(key in args));
		assert.deepEqual(missing, [], `${tool}: TOOL_CALLS does not pass ${missing.join(', ')}`);
	}
});

test('every filter of the submission list reaches the query', async () => {
	const client = await connectApiTools('stdio');
	api.requests.length = 0;
	await callTool(client, 'tz_submissions_list', { ...SUBMISSION_FILTERS });
	assert.equal(api.requests.length, 1);
	const query = api.requests[0].query;
	for (const key of Object.keys(SUBMISSION_FILTERS).filter((name) => name !== 'filename')) {
		assert.ok(query.has(key), `${key} is missing from the query`);
	}
});

test('every tz_* tool calls an operation of the public API document', async () => {
	for (const { tool, request } of await recordAll()) {
		assert.ok(
			findOperation(request.method, request.path),
			`${tool}: ${request.method} ${request.path} is not in the document`,
		);
	}
});

test('every query parameter a tz_* tool sends is declared', async () => {
	for (const { tool, request } of await recordAll()) {
		const [key, operation] = findOperation(request.method, request.path) ?? [
			'',
			{ query: {}, body: [] },
		];
		for (const name of new Set(request.query.keys())) {
			assert.ok(name in operation.query, `${tool}: query ${name} is not declared on ${key}`);
		}
	}
});

test('every body field a submit tool sends is declared', async () => {
	for (const { tool, request } of await recordAll()) {
		if (request.body.length === 0) continue;
		const [key, operation] = findOperation(request.method, request.path) ?? [
			'',
			{ query: {}, body: [] },
		];
		const text = request.body.toString('utf-8');
		const fields = request.contentType?.startsWith('application/json')
			? Object.keys(JSON.parse(text))
			: [...text.matchAll(/[ ;]name="([^"]+)"/g)].map((m) => m[1]);
		for (const field of new Set(fields)) {
			assert.ok(
				operation.body.includes(field),
				`${tool}: body field ${field} is not declared on ${key}`,
			);
		}
	}
});

const ENUM_ARGS = [
	{ tool: 'tz_submissions_list', arg: 'level', operation: 'GET /submissions', query: 'level' },
	{ tool: 'tz_submissions_list', arg: 'scope', operation: 'GET /submissions', query: 'scope' },
	{ tool: 'tz_submissions_list', arg: 'type', operation: 'GET /submissions', query: 'type' },
	{ tool: 'tz_submissions_list', arg: 'sort', operation: 'GET /submissions', query: 'sort' },
	{
		tool: 'tz_submissions_metrics',
		arg: 'type',
		operation: 'GET /submissions/metrics',
		query: 'type',
	},
	{ tool: 'tz_submissions_list', arg: 'order', operation: 'GET /submissions', query: 'order' },
	{
		tool: 'tz_submissions_metrics',
		arg: 'level',
		operation: 'GET /submissions/metrics',
		query: 'level',
	},
	{
		tool: 'tz_submissions_metrics',
		arg: 'scope',
		operation: 'GET /submissions/metrics',
		query: 'scope',
	},
	{
		tool: 'tz_submission_indicators',
		arg: 'level',
		operation: 'GET /submissions/{uuid}/indicators',
		query: 'level',
	},
	{
		tool: 'tz_submission_yara_rules',
		arg: 'level',
		operation: 'GET /submissions/{uuid}/yara-rules',
		query: 'level',
	},
	{
		tool: 'tz_submission_iocs',
		arg: 'type',
		operation: 'GET /submissions/{uuid}/iocs',
		query: 'types',
	},
	{
		tool: 'tz_download_archive',
		arg: 'parts',
		operation: 'GET /submissions/{uuid}/download/archive',
		query: 'parts',
	},
	{
		tool: 'tz_submission_iocs',
		arg: 'tier',
		operation: 'GET /submissions/{uuid}/iocs',
		query: 'tier',
	},
	{
		tool: 'tz_submission_iocs',
		arg: 'group',
		operation: 'GET /submissions/{uuid}/iocs',
		query: 'group',
	},
	{
		tool: 'tz_submission_indicators',
		arg: 'format',
		operation: 'GET /submissions/{uuid}/indicators',
		query: 'format',
	},
	{
		tool: 'tz_submission_artifacts',
		arg: 'type',
		operation: 'GET /submissions/{uuid}/artifacts',
		query: 'type',
	},
	{
		tool: 'tz_submission_artifacts',
		arg: 'analysisStatus',
		operation: 'GET /submissions/{uuid}/artifacts',
		query: 'analysisStatus',
	},
	...['tz_submissions_list', 'tz_submissions_metrics'].flatMap((tool) =>
		['reportType', 'reportStatus', 'aiReportStatus'].map((arg) => ({
			tool,
			arg,
			operation: tool === 'tz_submissions_list' ? 'GET /submissions' : 'GET /submissions/metrics',
			query: arg,
		})),
	),
];

function enumValues(property: SchemaProperty): string[] {
	return [
		...(property.enum ?? property.items?.enum ?? []),
		...(property.anyOf ?? []).flatMap(enumValues),
	];
}

test('the array branch of a one-or-many argument carries the enum itself', async () => {
	const client = await connectApiTools('stdio');
	for (const { tool, arg } of ENUM_ARGS) {
		const { anyOf } = (await toolSchema(client, tool)).properties[arg];
		if (!anyOf) continue;
		const [single, list] = anyOf;
		assert.ok((single.enum ?? []).length > 0, `${tool}.${arg}: the single branch has no enum`);
		assert.deepEqual(list.items?.enum, single.enum, `${tool}.${arg}: the array branch differs`);
	}
});

test('tools/list has no $ref', async () => {
	const client = await connectApiTools('stdio');
	const { tools } = await client.listTools();
	assert.doesNotMatch(JSON.stringify(tools), /"\$ref"/);
});

test('tool enums are subsets of the document enums', async () => {
	const client = await connectApiTools('stdio');
	for (const { tool, arg, operation, query } of ENUM_ARGS) {
		const toolValues = enumValues((await toolSchema(client, tool)).properties[arg]);
		assert.ok(toolValues.length > 0, `${tool}.${arg} has no enum`);
		const documentValues = OPERATIONS[operation]?.query[query] ?? [];
		for (const value of toolValues) {
			assert.ok(
				documentValues.includes(value),
				`${tool}.${arg}: ${value} is not in ${operation} ${query}`,
			);
		}
	}
});

test('tool enums equal the document enums', async () => {
	const client = await connectApiTools('stdio');
	for (const { tool, arg, operation, query } of ENUM_ARGS) {
		const toolValues = new Set(enumValues((await toolSchema(client, tool)).properties[arg]));
		const documentValues = new Set(OPERATIONS[operation]?.query[query] ?? []);
		assert.deepEqual(
			[...documentValues].filter((value) => !toolValues.has(value)),
			[],
			`${tool}.${arg} misses values of ${operation} ${query}`,
		);
	}
});
