import * as assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import {
	callTool,
	connectApiTools,
	type MockPublicApi,
	resultText,
	startMockPublicApi,
	toolAnnotations,
	toolSchema,
} from './helpers/mock-public-api.js';

const UUID = '11111111-1111-4111-8111-111111111111';
let api: MockPublicApi;

before(async () => {
	api = await startMockPublicApi();
	process.env.THREATZONE_API_BASE_URL = api.base;
	process.env.THREATZONE_API_TOKEN = 'tz_test-token-for-requests';
});

after(async () => {
	await api.close();
});

beforeEach(() => {
	api.requests.length = 0;
	api.respondWith(() => undefined);
});

test('tz_submission_behaviours sends pids, operations, types and processNameContains', async () => {
	const client = await connectApiTools('http');
	await callTool(client, 'tz_submission_behaviours', {
		uuid: UUID,
		pids: [1508, 2044],
		operations: ['WriteFile'],
		types: ['file', 'registry'],
		processNameContains: 'payload',
	});
	const [request] = api.requests;
	assert.equal(request.path, `/submissions/${UUID}/behaviours`);
	assert.deepEqual(request.query.getAll('pids'), ['1508', '2044']);
	assert.deepEqual(request.query.getAll('operations'), ['WriteFile']);
	assert.deepEqual(request.query.getAll('types'), ['file', 'registry']);
	assert.equal(request.query.get('processNameContains'), 'payload');
	for (const deprecated of ['pid', 'operation', 'type', 'processName']) {
		assert.equal(request.query.has(deprecated), false, `${deprecated} is not sent`);
	}
});

test('tz_submission_behaviours sends no key for an empty filter list', async () => {
	const client = await connectApiTools('http');
	await callTool(client, 'tz_submission_behaviours', { uuid: UUID, pids: [], types: [] });
	const [request] = api.requests;
	assert.equal(request.query.has('pids'), false);
	assert.equal(request.query.has('types'), false);
});

test('tz_submission_behaviours offers only the current filters', async () => {
	const client = await connectApiTools('http');
	const { properties } = await toolSchema(client, 'tz_submission_behaviours');
	for (const name of ['pids', 'operations', 'types', 'processNameContains']) {
		assert.ok(name in properties, `${name} is an argument`);
	}
	for (const name of ['pid', 'operation', 'type', 'processName']) {
		assert.equal(name in properties, false, `${name} is not an argument`);
	}
});

test('tz_network_configs_list calls /network-configs', async () => {
	const client = await connectApiTools('http');
	await callTool(client, 'tz_network_configs_list', {});
	assert.equal(api.requests[0].path, '/network-configs');
});

const PAGED_TOOLS = [
	'tz_submissions_list',
	'tz_submission_search_sha256',
	'tz_submission_indicators',
	'tz_submission_iocs',
	'tz_submission_yara_rules',
	'tz_submission_artifacts',
	'tz_submission_behaviours',
	'tz_submission_syscalls',
	'tz_network_dns',
	'tz_network_http',
	'tz_network_tcp',
	'tz_network_udp',
	'tz_network_threats',
	'tz_network_typed_credentials',
	'tz_submission_mitre',
];

test('list tools describe the list envelope and no flat shape', async () => {
	const client = await connectApiTools('http');
	for (const name of PAGED_TOOLS) {
		const { description } = await toolSchema(client, name);
		assert.match(
			description,
			/\{ items, total, page, pageSize, next \}/,
			`${name} names the envelope`,
		);
		assert.doesNotMatch(
			description,
			/totalPages|flat array|NOT paginated|does NOT paginate|techniques array/,
			`${name} has no old shape`,
		);
	}
});

test('tz_submission_search_sha256 sends page and limit', async () => {
	const client = await connectApiTools('http');
	const sha256 = 'a'.repeat(64);
	await callTool(client, 'tz_submission_search_sha256', { sha256, page: 2, limit: 50 });
	const [request] = api.requests;
	assert.equal(request.path, `/submissions/search/sha256/${sha256}`);
	assert.equal(request.query.get('page'), '2');
	assert.equal(request.query.get('pageSize'), '50');
	assert.equal(request.query.has('limit'), false);
});

test('tz_submission_artifacts sends page and limit', async () => {
	const client = await connectApiTools('http');
	await callTool(client, 'tz_submission_artifacts', { uuid: UUID, page: 3, limit: 100 });
	const [request] = api.requests;
	assert.equal(request.path, `/submissions/${UUID}/artifacts`);
	assert.equal(request.query.get('page'), '3');
	assert.equal(request.query.get('pageSize'), '100');
	assert.equal(request.query.has('limit'), false);
});

test('tz_submission_iocs sends the type as the types query name', async () => {
	const client = await connectApiTools('http');
	await callTool(client, 'tz_submission_iocs', { uuid: UUID, type: 'ip' });
	const { query } = api.requests[0];
	assert.equal(query.get('types'), 'ip');
	assert.equal(query.has('type'), false);
});

test('tz_submission_iocs accepts the document types that the old list lacked', async () => {
	const client = await connectApiTools('http');
	await callTool(client, 'tz_submission_iocs', { uuid: UUID, type: 'file' });
	await callTool(client, 'tz_submission_iocs', { uuid: UUID, type: ['mutex', 'config_hash'] });
	await callTool(client, 'tz_submission_iocs', { uuid: UUID, type: [] });
	assert.deepEqual(api.requests[0].query.getAll('types'), ['file']);
	assert.deepEqual(api.requests[1].query.getAll('types'), ['mutex', 'config_hash']);
	assert.equal(api.requests[2].query.has('types'), false);
});

test('tz_submission_iocs rejects a type that is not in the document', async () => {
	const client = await connectApiTools('http');
	const result = await callTool(client, 'tz_submission_iocs', { uuid: UUID, type: 'bitcoin' });
	assert.equal(result.isError, true);
	assert.equal(api.requests.length, 0);
});

test('the report and AI report filters send the document enum values', async () => {
	const client = await connectApiTools('http');
	const filters = { reportType: 'url_analysis', reportStatus: 'clean_up', aiReportStatus: 'stale' };
	for (const tool of ['tz_submissions_list', 'tz_submissions_metrics']) {
		api.requests.length = 0;
		await callTool(client, tool, filters);
		const { query } = api.requests[0];
		assert.equal(query.get('reportType'), 'url_analysis');
		assert.equal(query.get('reportStatus'), 'clean_up');
		assert.equal(query.get('aiReportStatus'), 'stale');
		const bad = await callTool(client, tool, { reportStatus: 'finished' });
		assert.equal(bad.isError, true);
	}
});

test('tz_submission_artifacts sends several types and analysis statuses', async () => {
	const client = await connectApiTools('http');
	await callTool(client, 'tz_submission_artifacts', {
		uuid: UUID,
		type: ['pcap', 'downloaded_file'],
		analysisStatus: ['failed', 'skipped'],
	});
	const { query } = api.requests[0];
	assert.deepEqual(query.getAll('type'), ['pcap', 'downloaded_file']);
	assert.deepEqual(query.getAll('analysisStatus'), ['failed', 'skipped']);
});

test('tz_submissions_list sends filename as search and lets search win', async () => {
	const client = await connectApiTools('http');
	await callTool(client, 'tz_submissions_list', { filename: 'invoice' });
	await callTool(client, 'tz_submissions_list', { filename: 'invoice', search: 'other' });
	const [first, second] = api.requests;
	assert.equal(first.query.get('search'), 'invoice');
	assert.equal(first.query.has('filename'), false);
	assert.equal(second.query.get('search'), 'other');
});

test('tz_submission_yara_rules sends level, not category', async () => {
	const client = await connectApiTools('http');
	await callTool(client, 'tz_submission_yara_rules', { uuid: UUID, level: 'informative' });
	const [request] = api.requests;
	assert.equal(request.query.get('level'), 'informative');
	assert.equal(request.query.has('category'), false);
	const { properties } = await toolSchema(client, 'tz_submission_yara_rules');
	assert.equal('category' in properties, false);
	assert.deepEqual(properties.level.enum, [
		'unknown',
		'informative',
		'benign',
		'suspicious',
		'malicious',
	]);
});

test('level filters offer informative', async () => {
	const client = await connectApiTools('http');
	const list = await toolSchema(client, 'tz_submissions_list');
	assert.deepEqual(list.properties.level.items?.enum, [
		'unknown',
		'informative',
		'benign',
		'suspicious',
		'malicious',
	]);
	const indicators = await toolSchema(client, 'tz_submission_indicators');
	assert.deepEqual(indicators.properties.level.enum, [
		'unknown',
		'informative',
		'benign',
		'suspicious',
		'malicious',
	]);
	assert.doesNotMatch(list.description, /verdict/);
});

test('tz_submission_indicators sends level=unknown', async () => {
	const client = await connectApiTools('http');
	await callTool(client, 'tz_submission_indicators', { uuid: UUID, level: 'unknown' });
	const [request] = api.requests;
	assert.equal(request.path, `/submissions/${UUID}/indicators`);
	assert.equal(request.query.get('level'), 'unknown');
});

test('tz_submissions_list sends family and configExtracted', async () => {
	const client = await connectApiTools('http');
	await callTool(client, 'tz_submissions_list', {
		family: ['Coper', 'Octo'],
		configExtracted: true,
	});
	const [request] = api.requests;
	assert.equal(request.path, '/submissions');
	assert.deepEqual(request.query.getAll('family'), ['Coper', 'Octo']);
	assert.equal(request.query.get('configExtracted'), 'true');
});

test('detail, summary and config descriptions use the 1.5 names', async () => {
	const client = await connectApiTools('http');
	const detail = (await toolSchema(client, 'tz_submission_get')).description;
	for (const name of [
		'level',
		'levelReasons',
		'families',
		'configExtracted',
		'finalized',
		'lifecycle',
	]) {
		assert.ok(detail.includes(`\`${name}\``), `tz_submission_get names ${name}`);
	}
	assert.doesNotMatch(detail, /verdict/);
	const summary = (await toolSchema(client, 'tz_submission_summary')).description;
	assert.ok(summary.includes('`levelReasons`'));
	assert.doesNotMatch(summary, /verdict/);
	const configs = (await toolSchema(client, 'tz_submission_extracted_configs')).description;
	assert.ok(configs.includes('`configHash`'));
});

test('submit tools name finalized as the completion signal', async () => {
	const client = await connectApiTools('http');
	for (const name of [
		'tz_submit_sandbox',
		'tz_submit_static',
		'tz_submit_cdr',
		'tz_submit_url',
		'tz_submit_open_in_browser',
	]) {
		const { description } = await toolSchema(client, name);
		assert.ok(description.includes('`finalized` is true'), `${name} names finalized`);
	}
});

test('tz_submissions_list sends the release list filters with the document names', async () => {
	const client = await connectApiTools('http');
	await callTool(client, 'tz_submissions_list', {
		scope: 'workspace',
		reportType: 'dynamic',
		reportStatus: 'completed',
		environment: 'w10_x64',
		aiReportStatus: 'completed',
		search: 'invoice',
		minScore: 50,
		maxScore: 100,
	});
	const { query } = api.requests[0];
	assert.equal(query.get('scope'), 'workspace');
	assert.equal(query.get('reportType'), 'dynamic');
	assert.equal(query.get('reportStatus'), 'completed');
	assert.equal(query.get('environment'), 'w10_x64');
	assert.equal(query.get('aiReportStatus'), 'completed');
	assert.equal(query.get('search'), 'invoice');
	assert.equal(query.get('minScore'), '50');
	assert.equal(query.get('maxScore'), '100');
	assert.equal(query.has('q'), false);
});

test('tz_submissions_metrics calls /submissions/metrics with the list filters', async () => {
	const body = { total: 3, levels: { malicious: 3 } };
	api.respondWith((request) =>
		request.path === '/submissions/metrics' ? { status: 200, body } : undefined,
	);
	const client = await connectApiTools('http');
	const result = await callTool(client, 'tz_submissions_metrics', {
		level: ['malicious'],
		scope: 'workspace',
	});
	const [request] = api.requests;
	assert.equal(request.path, '/submissions/metrics');
	assert.deepEqual(request.query.getAll('level'), ['malicious']);
	assert.equal(request.query.get('scope'), 'workspace');
	assert.deepEqual(JSON.parse(resultText(result)), body);
});

test('tz_submissions_metrics offers the list filters and no paging', async () => {
	const client = await connectApiTools('http');
	const list = await toolSchema(client, 'tz_submissions_list');
	const metrics = await toolSchema(client, 'tz_submissions_metrics');
	for (const name of Object.keys(metrics.properties).filter((n) => n !== 'api_token')) {
		assert.ok(name in list.properties, `${name} is a list filter`);
	}
	for (const name of ['page', 'limit', 'sort', 'order']) {
		assert.equal(name in metrics.properties, false, `${name} is not a metrics argument`);
	}
	assert.deepEqual(list.properties.scope.enum, ['workspace', 'public', 'all']);
});

for (const tool of ['tz_submit_static', 'tz_submit_cdr']) {
	test(`${tool} sends metafields as a multipart JSON field`, async () => {
		const client = await connectApiTools('http');
		await callTool(client, tool, {
			file_base64: Buffer.from('x').toString('base64'),
			filename: 'x.bin',
			metafields: { example_key: 'value' },
		});
		const text = api.requests[0].body.toString('utf-8');
		assert.match(text, /name="metafields"\r\n\r\n\{"example_key":"value"\}\r\n/);
	});
}

for (const tool of ['tz_submit_sandbox', 'tz_submit_static', 'tz_submit_cdr']) {
	test(`${tool} sends every field before the file part`, async () => {
		const client = await connectApiTools('http');
		await callTool(client, tool, {
			file_base64: Buffer.from('x').toString('base64'),
			filename: 'x.bin',
			private: true,
			metafields: { timeout: 300 },
			...(tool === 'tz_submit_sandbox' ? { environment: 'w11_x64' } : {}),
		});
		const names = [
			...api.requests[0].body
				.toString('utf-8')
				.matchAll(/Content-Disposition: form-data; name="([^"]+)"/g),
		].map((match) => match[1]);
		assert.equal(names.at(-1), 'file');
		assert.ok(names.includes('private') && names.includes('metafields'));
	});
}

test('tz_submission_artifacts sends type and analysisStatus', async () => {
	const client = await connectApiTools('http');
	await callTool(client, 'tz_submission_artifacts', {
		uuid: UUID,
		type: 'memory_dump',
		analysisStatus: 'not_analyzed',
	});
	const { query } = api.requests[0];
	assert.equal(query.get('type'), 'memory_dump');
	assert.equal(query.get('analysisStatus'), 'not_analyzed');
});

test('tz_submission_artifact_get reads one artifact', async () => {
	const client = await connectApiTools('http');
	await callTool(client, 'tz_submission_artifact_get', { uuid: UUID, artifactId: 'a1' });
	const [request] = api.requests;
	assert.equal(request.method, 'GET');
	assert.equal(request.path, `/submissions/${UUID}/artifacts/a1`);
});

test('tz_submission_artifact_get shows ARTIFACT_NOT_FOUND', async () => {
	api.respondWith(() => ({
		status: 404,
		body: { statusCode: 404, message: 'Artifact not found', code: 'ARTIFACT_NOT_FOUND' },
	}));
	const result = await callTool(await connectApiTools('http'), 'tz_submission_artifact_get', {
		uuid: UUID,
		artifactId: 'a9',
	});
	assert.equal(resultText(result), 'Error [ARTIFACT_NOT_FOUND]: Artifact not found');
});

test('tz_network_typed_credentials calls the typed credentials route', async () => {
	const client = await connectApiTools('http');
	await callTool(client, 'tz_network_typed_credentials', { uuid: UUID, limit: 10, skip: 20 });
	const [request] = api.requests;
	assert.equal(request.path, `/submissions/${UUID}/network/typed-credentials`);
	assert.equal(request.query.get('pageSize'), '10');
	assert.equal(request.query.get('skip'), '20');
	assert.equal(request.query.get('limit'), null);
	const { description } = await toolSchema(client, 'tz_network_typed_credentials');
	assert.match(description, /\{ items, total, page, pageSize, next \}/);
});

test('tz_submission_url_similar calls the similar route with pageSize', async () => {
	const client = await connectApiTools('http');
	await callTool(client, 'tz_submission_url_similar', { uuid: UUID, limit: 50 });
	const [request] = api.requests;
	assert.equal(request.path, `/submissions/${UUID}/url-analysis/similar`);
	assert.equal(request.query.get('pageSize'), '50');
	assert.equal(request.query.has('limit'), false);
	const { properties } = await toolSchema(client, 'tz_submission_url_similar');
	assert.ok('limit' in properties);
});

const WRITE_TOOLS: ReadonlyArray<{
	tool: string;
	args: Record<string, unknown>;
	method: string;
	path: string;
	body?: unknown;
	destructive: boolean;
}> = [
	{
		tool: 'tz_submission_tag_add',
		args: { uuid: UUID, value: 'campaign-x' },
		method: 'POST',
		path: `/submissions/${UUID}/tags`,
		body: { value: 'campaign-x' },
		destructive: false,
	},
	{
		tool: 'tz_submission_tag_remove',
		args: { uuid: UUID, value: 'a/b c' },
		method: 'DELETE',
		path: `/submissions/${UUID}/tags/a%2Fb%20c`,
		destructive: false,
	},
	{
		tool: 'tz_submission_private_set',
		args: { uuid: UUID, private: true },
		method: 'PATCH',
		path: `/submissions/${UUID}`,
		body: { private: true },
		destructive: false,
	},
	{
		tool: 'tz_submission_delete',
		args: { uuid: UUID },
		method: 'DELETE',
		path: `/submissions/${UUID}`,
		destructive: true,
	},
];

for (const { tool, args, method, path, body, destructive } of WRITE_TOOLS) {
	test(`${tool} sends ${method} ${path}`, async () => {
		const client = await connectApiTools('http');
		await callTool(client, tool, args);
		const [request] = api.requests;
		assert.equal(request.method, method);
		assert.equal(request.path, path);
		if (body !== undefined) assert.deepEqual(JSON.parse(request.body.toString('utf-8')), body);
		assert.equal(request.headers['idempotency-key'], undefined);
		const annotations = await toolAnnotations(client, tool);
		assert.equal(annotations?.readOnlyHint, false);
		assert.equal(annotations?.destructiveHint, destructive);
	});
}

test('tz_submission_delete prints a confirmation for a 204 answer', async () => {
	api.respondWith(() => ({ status: 204, body: undefined }));
	const result = await callTool(await connectApiTools('http'), 'tz_submission_delete', {
		uuid: UUID,
	});
	assert.equal(result.isError, undefined);
	assert.equal(resultText(result), `Submission ${UUID} deleted.`);
});

test('a fourth user tag shows TAG_LIMIT_REACHED', async () => {
	api.respondWith(() => ({
		status: 409,
		body: {
			statusCode: 409,
			message: 'A submission can have at most 3 user tags',
			code: 'TAG_LIMIT_REACHED',
		},
	}));
	const result = await callTool(await connectApiTools('http'), 'tz_submission_tag_add', {
		uuid: UUID,
		value: 'd',
	});
	assert.equal(result.isError, true);
	assert.match(resultText(result), /^Error \[TAG_LIMIT_REACHED\]/);
});

const SESSION_TOOLS = [
	{
		tool: 'tz_dynamic_session_extend',
		path: `/submissions/${UUID}/dynamic/session/extend`,
		destructive: false,
	},
	{
		tool: 'tz_dynamic_session_stop',
		path: `/submissions/${UUID}/dynamic/session/stop`,
		destructive: true,
	},
	{
		tool: 'tz_url_session_extend',
		path: `/submissions/${UUID}/url-analysis/session/extend`,
		destructive: false,
	},
];

for (const { tool, path, destructive } of SESSION_TOOLS) {
	test(`${tool} posts ${path}`, async () => {
		const client = await connectApiTools('http');
		await callTool(client, tool, { uuid: UUID });
		const [request] = api.requests;
		assert.equal(request.method, 'POST');
		assert.equal(request.path, path);
		assert.equal(request.body.length, 0);
		assert.equal(request.headers['idempotency-key'], undefined);
		assert.equal((await toolAnnotations(client, tool))?.destructiveHint, destructive);
	});
}

for (const { tool } of SESSION_TOOLS) {
	test(`${tool} names the session fields`, async () => {
		const { description } = await toolSchema(await connectApiTools('http'), tool);
		assert.ok(
			description.includes('{ state, expiresAt, remainingSeconds, extensionsUsed, extensionsMax }'),
		);
		assert.doesNotMatch(description, /\bstatus\b/);
	});
}

test('tz_dynamic_session_extend passes the SessionStateDto through unchanged', async () => {
	const body = {
		state: 'running',
		expiresAt: '2026-12-07T09:38:20.000Z',
		remainingSeconds: 240,
		extensionsUsed: 1,
		extensionsMax: 3,
	};
	api.respondWith(() => ({ status: 200, body }));
	const result = await callTool(await connectApiTools('http'), 'tz_dynamic_session_extend', {
		uuid: UUID,
	});
	assert.deepEqual(JSON.parse(resultText(result)), body);
});

test('tz_dynamic_session_stop shows the stop values', async () => {
	const body = {
		state: 'stopped',
		expiresAt: '2026-12-07T09:33:20.000Z',
		remainingSeconds: 0,
		extensionsUsed: 1,
		extensionsMax: 3,
	};
	api.respondWith(() => ({ status: 200, body }));
	const shown = JSON.parse(
		resultText(
			await callTool(await connectApiTools('http'), 'tz_dynamic_session_stop', { uuid: UUID }),
		),
	);
	assert.equal(shown.state, 'stopped');
	assert.equal(shown.remainingSeconds, 0);
	assert.notEqual(shown.expiresAt, null);
});

test('dynamic extend and stop point to tz_dynamic_session after a timeout', async () => {
	const client = await connectApiTools('http');
	for (const tool of ['tz_dynamic_session_extend', 'tz_dynamic_session_stop']) {
		const { description } = await toolSchema(client, tool);
		assert.ok(description.includes('tz_dynamic_session '), `${tool} names tz_dynamic_session`);
	}
});

test('tz_dynamic_session reads the dynamic session', async () => {
	const client = await connectApiTools('http');
	await callTool(client, 'tz_dynamic_session', { uuid: UUID });
	const [request] = api.requests;
	assert.equal(request.method, 'GET');
	assert.equal(request.path, `/submissions/${UUID}/dynamic/session`);
	assert.equal(request.headers['idempotency-key'], undefined);
	const annotations = await toolAnnotations(client, 'tz_dynamic_session');
	assert.equal(annotations?.readOnlyHint, true);
	assert.equal(annotations?.destructiveHint, false);
});

test('tz_dynamic_session never shows the live-view token', async () => {
	const body = {
		state: 'running',
		vncAvailable: true,
		link: 'wss://live.example.test/vnc/abc?token=SECRET-TOKEN-123&x=1',
		expiresAt: '2030-01-01T00:00:00.000Z',
		remainingSeconds: 240,
		extensionsUsed: 1,
		extensionsMax: 3,
	};
	api.respondWith(() => ({ status: 200, body }));
	const result = await callTool(await connectApiTools('http'), 'tz_dynamic_session', {
		uuid: UUID,
	});
	const text = resultText(result);
	assert.equal(result.isError, undefined);
	assert.ok(!text.includes('SECRET-TOKEN-123'), 'the token is not in the output');
	assert.ok(!text.includes('token='), 'the query is not in the output');
	assert.deepEqual(JSON.parse(text), { ...body, link: 'wss://live.example.test/vnc/abc' });
});

test('tz_dynamic_session keeps a null link', async () => {
	const body = { state: 'starting', vncAvailable: false, link: null, expiresAt: null };
	api.respondWith(() => ({ status: 200, body }));
	const result = await callTool(await connectApiTools('http'), 'tz_dynamic_session', {
		uuid: UUID,
	});
	assert.deepEqual(JSON.parse(resultText(result)), body);
});

const SUBMIT_CALLS: ReadonlyArray<{ tool: string; args: Record<string, unknown> }> = [
	{
		tool: 'tz_submit_sandbox',
		args: { file_base64: Buffer.from('x').toString('base64'), filename: 'x.bin' },
	},
	{
		tool: 'tz_submit_static',
		args: { file_base64: Buffer.from('x').toString('base64'), filename: 'x.bin' },
	},
	{
		tool: 'tz_submit_cdr',
		args: { file_base64: Buffer.from('x').toString('base64'), filename: 'x.pdf' },
	},
	{ tool: 'tz_submit_url', args: { url: 'https://example.org/' } },
	{ tool: 'tz_submit_open_in_browser', args: { url: 'https://example.org/' } },
];
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

for (const { tool, args } of SUBMIT_CALLS) {
	test(`${tool} sends an Idempotency-Key`, async () => {
		const client = await connectApiTools('http');
		await callTool(client, tool, args);
		assert.match(String(api.requests[0].headers['idempotency-key']), UUID_V4);
		api.requests.length = 0;
		await callTool(client, tool, { ...args, idempotency_key: 'k-1' });
		assert.equal(api.requests[0].headers['idempotency-key'], 'k-1');
	});
}

test('a failed submit prints the key to retry with', async () => {
	api.respondWith(() => ({
		status: 503,
		body: { statusCode: 503, message: 'Dispatch failed', code: 'DISPATCH_FAILED' },
	}));
	const result = await callTool(await connectApiTools('http'), 'tz_submit_url', {
		url: 'https://example.org/',
	});
	const key = String(api.requests[0].headers['idempotency-key']);
	assert.equal(result.isError, true);
	assert.match(resultText(result), /^Error \[DISPATCH_FAILED\]: Dispatch failed/);
	assert.ok(resultText(result).includes(`Idempotency-Key: ${key}.`));
});

test('read tools send no Idempotency-Key', async () => {
	await callTool(await connectApiTools('http'), 'tz_submissions_list', {});
	assert.equal(api.requests[0].headers['idempotency-key'], undefined);
});

test('write tools encode the uuid so it cannot change the route', async () => {
	const client = await connectApiTools('http');
	await callTool(client, 'tz_submission_tag_remove', { uuid: `${UUID}?`, value: 'x' });
	await callTool(client, 'tz_dynamic_session_extend', { uuid: `${UUID}/dynamic/session/stop?` });
	assert.deepEqual(
		api.requests.map((r) => `${r.method} ${r.path}`),
		[
			`DELETE /submissions/${UUID}%3F/tags/x`,
			`POST /submissions/${UUID}%2Fdynamic%2Fsession%2Fstop%3F/dynamic/session/extend`,
		],
	);
});

test('an idempotency key reuse error does not tell the model to resend the key', async () => {
	api.respondWith(() => ({
		status: 422,
		body: { statusCode: 422, message: 'Key reused', code: 'IDEMPOTENCY_KEY_REUSED' },
	}));
	const result = await callTool(await connectApiTools('http'), 'tz_submit_url', {
		url: 'https://example.org/',
	});
	assert.equal(result.isError, true);
	assert.match(resultText(result), /^Error \[IDEMPOTENCY_KEY_REUSED\]/);
	assert.ok(!resultText(result).includes('Idempotency-Key:'));
});

test('a local submit error before any request shows no retry key', async () => {
	const result = await callTool(await connectApiTools('http'), 'tz_submit_sandbox', {});
	assert.equal(result.isError, true);
	assert.equal(api.requests.length, 0);
	assert.ok(!resultText(result).includes('Idempotency-Key:'));
});

test('a submit that fails before an API answer prints the key to retry with', async () => {
	const saved = process.env.THREATZONE_API_BASE_URL;
	process.env.THREATZONE_API_BASE_URL = 'http://127.0.0.1:1/public-api';
	try {
		const result = await callTool(await connectApiTools('http'), 'tz_submit_url', {
			url: 'https://example.org/',
			idempotency_key: 'k-net',
		});
		assert.equal(result.isError, true);
		assert.ok(resultText(result).includes('Idempotency-Key: k-net.'));
	} finally {
		process.env.THREATZONE_API_BASE_URL = saved;
	}
});

const PENDING_BODY = {
	status: 'accepted',
	message: 'YARA rule generation is in progress. Retry shortly.',
	retryAfter: 10,
};

for (const mode of ['stdio', 'http'] as const) {
	test(`tz_download_yara_rule returns a 202 body as text in ${mode} mode`, async () => {
		api.respondWith(() => ({ status: 202, body: PENDING_BODY }));
		const dir = await mkdtemp(join(tmpdir(), 'tz-pending-'));
		const target = join(dir, 'rule.yar');
		try {
			const args = mode === 'stdio' ? { uuid: UUID, save_to: target } : { uuid: UUID };
			const result = await callTool(await connectApiTools(mode), 'tz_download_yara_rule', args);
			assert.notEqual(result.isError, true);
			assert.equal(resultText(result), JSON.stringify(PENDING_BODY));
			assert.equal(existsSync(target), false);
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});
}

test('a download answer of 200 still returns the file', async () => {
	api.respondWith(() => ({ status: 200, body: { ok: true } }));
	const result = await callTool(await connectApiTools('http'), 'tz_download_yara_rule', {
		uuid: UUID,
	});
	assert.equal(JSON.parse(resultText(result)).size, JSON.stringify({ ok: true }).length);
});

test('tz_download_yara_rule describes the 202 answer', async () => {
	const { description } = await toolSchema(await connectApiTools('http'), 'tz_download_yara_rule');
	assert.ok(
		description.includes(
			'While the file is in generation, the API answers 202 with a JSON body that says when to call again.',
		),
	);
});

for (const status of [502, 503]) {
	test(`a ${status} on submit keeps the retry text`, async () => {
		api.respondWith(() => ({
			status,
			body: { statusCode: status, message: 'Down', code: 'DISPATCH_FAILED' },
		}));
		const result = await callTool(await connectApiTools('http'), 'tz_submit_url', {
			url: 'https://example.org/',
			idempotency_key: 'k-5xx',
		});
		assert.ok(
			resultText(result).includes(
				'Idempotency-Key: k-5xx. To retry without a second submission, call the tool again with idempotency_key set to this value.',
			),
		);
	});
}

test('a 500 on submit tells the caller to look for the submission', async () => {
	api.respondWith(() => ({
		status: 500,
		body: { statusCode: 500, message: 'Boom', code: 'INTERNAL_ERROR' },
	}));
	const result = await callTool(await connectApiTools('http'), 'tz_submit_url', {
		url: 'https://example.org/',
		idempotency_key: 'k-500',
	});
	assert.equal(result.isError, true);
	assert.ok(
		resultText(result).includes(
			'Idempotency-Key: k-500. The API freed this key, and the submission can exist. Look for it with tz_submissions_list before you submit again.',
		),
	);
	assert.ok(!resultText(result).includes('To retry without a second submission'));
});

test('tz_submission_iocs sends artifacts, pid, search, tier and group', async () => {
	const client = await connectApiTools('http');
	await callTool(client, 'tz_submission_iocs', {
		uuid: UUID,
		artifacts: ['a1', 'a2'],
		pid: 4120,
		search: 'evil',
		tier: 'all',
		group: 'value',
	});
	const { query } = api.requests[0];
	assert.deepEqual(query.getAll('artifacts'), ['a1', 'a2']);
	assert.equal(query.get('pid'), '4120');
	assert.equal(query.get('search'), 'evil');
	assert.equal(query.get('tier'), 'all');
	assert.equal(query.get('group'), 'value');
});

test('tz_submission_iocs sends no key for an empty artifacts list', async () => {
	await callTool(await connectApiTools('http'), 'tz_submission_iocs', {
		uuid: UUID,
		artifacts: [],
	});
	assert.equal(api.requests[0].query.has('artifacts'), false);
});

test('tz_submission_iocs rejects a bad tier, a bad group and a long search', async () => {
	const client = await connectApiTools('http');
	for (const args of [{ tier: 'x' }, { group: 'x' }, { search: 'a'.repeat(513) }]) {
		const result = await callTool(client, 'tz_submission_iocs', { uuid: UUID, ...args });
		assert.equal(result.isError, true);
	}
	assert.equal(api.requests.length, 0);
});

test('tz_submission_iocs describes the defaults of tier and group', async () => {
	const { properties } = await toolSchema(await connectApiTools('http'), 'tz_submission_iocs');
	const described = (name: string): string =>
		String((properties[name] as { description?: string }).description);
	assert.match(described('tier'), /default `ioc`/);
	assert.match(described('group'), /default `file`/);
	assert.ok(described('group').includes('tier=all&group=value'));
});

test('tz_submission_indicators sends format=markdown', async () => {
	await callTool(await connectApiTools('http'), 'tz_submission_indicators', {
		uuid: UUID,
		format: 'markdown',
	});
	assert.equal(api.requests[0].query.get('format'), 'markdown');
});

test('tz_submission_indicators rejects a format that is not markdown', async () => {
	const result = await callTool(await connectApiTools('http'), 'tz_submission_indicators', {
		uuid: UUID,
		format: 'html',
	});
	assert.equal(result.isError, true);
	assert.equal(api.requests.length, 0);
});

test('tz_download_archive sends the path and the parts query', async () => {
	const client = await connectApiTools('http');
	await callTool(client, 'tz_download_archive', { uuid: UUID, parts: 'raw-eve' });
	await callTool(client, 'tz_download_archive', {
		uuid: UUID,
		parts: ['raw-report', 'raw-network'],
	});
	assert.equal(api.requests[0].path, `/submissions/${UUID}/download/archive`);
	assert.deepEqual(api.requests[0].query.getAll('parts'), ['raw-eve']);
	assert.deepEqual(api.requests[1].query.getAll('parts'), ['raw-report', 'raw-network']);
});

test('tz_download_archive needs at least one known part', async () => {
	const client = await connectApiTools('http');
	for (const parts of [[], 'raw-x', ['raw-eve', 'x']]) {
		const result = await callTool(client, 'tz_download_archive', { uuid: UUID, parts });
		assert.equal(result.isError, true);
	}
	assert.equal(api.requests.length, 0);
});

test('tz_download_archive has save_to in stdio mode only', async () => {
	const stdio = await toolSchema(await connectApiTools('stdio'), 'tz_download_archive');
	const http = await toolSchema(await connectApiTools('http'), 'tz_download_archive');
	assert.ok('save_to' in stdio.properties);
	assert.ok(!('save_to' in http.properties));
	assert.ok(!http.description.includes('save_to'));
	assert.ok(http.description.includes('downloadReport'));
	assert.ok(http.description.includes('raw-report'));
	assert.ok(http.description.includes('404'));
});
