import * as assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import {
	callTool,
	connectApiTools,
	type MockPublicApi,
	resultText,
	startMockPublicApi,
} from './helpers/mock-public-api.js';

const UUID = '11111111-1111-4111-8111-111111111111';
const FIXTURES = join(__dirname, '..', '..', 'test', 'fixtures', 'retention');

interface ContractFixture {
	readonly status: number;
	readonly body: {
		readonly code: string;
		readonly message: string;
		readonly details?: Record<string, unknown>;
	};
}

const EXPECTED_HINTS: Record<string, RegExp> = {
	'retention-conflict.409.json': /Retry one time\.$/,
	'retention-expired.410.json':
		/Hint: The dynamic_details data expired at 2026-12-01T00:00:00\.000Z \(reason: age\)\. Do not retry/,
	'retention-held.409.json': /under legal hold and was not deleted\. Do not retry\./,
	'retention-not-produced.404.json': /did not produce this data\. Do not retry\.$/,
	'retention-unresolved.503.json':
		/not known to be expired\. Wait 30 seconds, then retry one time\./,
	'storage-pressure.503.json':
		/the analysis was not started\. Do not retry in a loop\. Wait 60 seconds/,
	'storage-unavailable.503.json':
		/Hint: The storage is temporarily unavailable\. Wait 5 seconds, then retry one time\. If the error stays, tell the user\.$/,
};

let api: MockPublicApi;

before(async () => {
	api = await startMockPublicApi();
	process.env.THREATZONE_API_BASE_URL = api.base;
	process.env.THREATZONE_API_TOKEN = 'tz_test-token-for-retention';
});

after(async () => {
	await api.close();
});

function contract(file: string): ContractFixture {
	return JSON.parse(readFileSync(join(FIXTURES, file), 'utf-8')) as ContractFixture;
}

async function processesError(status: number, body: unknown): Promise<string> {
	api.respondWith(() => ({ status, body }));
	api.requests.length = 0;
	const result = await callTool(await connectApiTools('http'), 'tz_submission_processes', {
		uuid: UUID,
	});
	assert.equal(result.isError, true);
	assert.equal(api.requests.length, 1, 'the server sends one request');
	return resultText(result);
}

test('every contract fixture has an expected hint', () => {
	assert.deepEqual(readdirSync(FIXTURES).sort(), Object.keys(EXPECTED_HINTS).sort());
});

for (const [file, hint] of Object.entries(EXPECTED_HINTS)) {
	test(`${file} keeps the code and the details and adds a hint`, async () => {
		const { status, body } = contract(file);
		const text = await processesError(status, body);
		assert.ok(text.startsWith(`Error [${body.code}]: ${body.message}`), text);
		if (body.details !== undefined) {
			assert.ok(text.includes(`Details: ${JSON.stringify(body.details)}`), text);
		}
		assert.match(text, hint);
	});
}

test('RETENTION_EXPIRED without details still says not to retry', async () => {
	const text = await processesError(410, {
		statusCode: 410,
		message: 'Expired',
		code: 'RETENTION_EXPIRED',
	});
	assert.match(text, /Hint: The data expired\. Do not retry/);
});

test('an unknown category and reason are printed as sent', async () => {
	const text = await processesError(410, {
		statusCode: 410,
		message: 'Expired',
		code: 'RETENTION_EXPIRED',
		details: { category: 'future_kind', expiredAt: null, reason: 'future_reason' },
	});
	assert.match(text, /Hint: The future_kind data expired \(reason: future_reason\)\. Do not retry/);
});

test('RETENTION_UNRESOLVED without details still gives a wait', async () => {
	const text = await processesError(503, {
		statusCode: 503,
		message: 'Unknown',
		code: 'RETENTION_UNRESOLVED',
	});
	assert.match(text, /Wait a short time, then retry one time\./);
});

test('STORAGE_UNAVAILABLE on a report read prints the wait of the route', async () => {
	const text = await processesError(503, {
		statusCode: 503,
		message: 'Behaviour data is temporarily unavailable. Retry the request.',
		code: 'STORAGE_UNAVAILABLE',
		details: { retryAfterSeconds: 30 },
	});
	assert.match(text, /storage is temporarily unavailable\. Wait 30 seconds, then retry one time\./);
	assert.doesNotMatch(text, /sample|submission/);
});

test('another error code has no hint', async () => {
	const text = await processesError(404, {
		statusCode: 404,
		message: 'Submission not found',
		code: 'NOT_FOUND',
	});
	assert.equal(text, 'Error [NOT_FOUND]: Submission not found');
});

test('an expired download returns the hint and no file', async () => {
	const { status, body } = contract('retention-expired.410.json');
	api.respondWith(() => ({ status, body }));
	const result = await callTool(await connectApiTools('http'), 'tz_download_pcap', { uuid: UUID });
	assert.equal(result.isError, true);
	assert.match(resultText(result), /^Error \[RETENTION_EXPIRED\]/);
	assert.match(resultText(result), /Do not retry/);
});

test('a submit under storage pressure is sent once and keeps the idempotency key', async () => {
	const { status, body } = contract('storage-pressure.503.json');
	api.respondWith(() => ({ status, body }));
	api.requests.length = 0;
	const result = await callTool(await connectApiTools('http'), 'tz_submit_url', {
		url: 'https://example.org/',
		private: true,
	});
	assert.equal(result.isError, true);
	assert.equal(api.requests.length, 1);
	assert.match(resultText(result), /Do not retry in a loop\. Wait 60 seconds/);
	assert.match(resultText(result), /Idempotency-Key: /);
});

for (const [name, availability] of [
	['a list', [{ category: 'future_kind', state: 'future_state' }]],
	['null', null],
	['absent', undefined],
] as const) {
	test(`tz_submission_get passes availability through: ${name}`, async () => {
		const answer = { uuid: UUID, availability };
		api.respondWith(() => ({ status: 200, body: answer }));
		const result = await callTool(await connectApiTools('http'), 'tz_submission_get', {
			uuid: UUID,
		});
		assert.notEqual(result.isError, true);
		assert.deepEqual(JSON.parse(resultText(result)), JSON.parse(JSON.stringify(answer)));
	});
}
