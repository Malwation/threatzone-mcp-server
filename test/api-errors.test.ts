import * as assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import {
	callTool,
	connectApiTools,
	type MockPublicApi,
	resultText,
	startMockPublicApi,
} from './helpers/mock-public-api.js';

const UUID = '11111111-1111-4111-8111-111111111111';
let api: MockPublicApi;

before(async () => {
	api = await startMockPublicApi();
	process.env.THREATZONE_API_BASE_URL = api.base;
	process.env.THREATZONE_API_TOKEN = 'tz_test-token-for-errors';
});

after(async () => {
	await api.close();
});

test('422 keeps the API code', async () => {
	api.respondWith(() => ({
		status: 422,
		body: {
			statusCode: 422,
			message: 'Idempotency key was used with another request',
			code: 'IDEMPOTENCY_KEY_REUSED',
		},
	}));
	const result = await callTool(await connectApiTools('http'), 'tz_me', {});
	assert.equal(result.isError, true);
	assert.match(resultText(result), /^Error \[IDEMPOTENCY_KEY_REUSED\]: Idempotency key was used/);
});

test('503 keeps the API code and prints details', async () => {
	api.respondWith(() => ({
		status: 503,
		body: {
			statusCode: 503,
			message: 'Behaviour index is building',
			code: 'BEHAVIOUR_INDEX_BUILDING',
			details: { retryAfterSeconds: 30 },
		},
	}));
	const result = await callTool(await connectApiTools('http'), 'tz_submission_behaviours', {
		uuid: UUID,
		types: ['file'],
	});
	assert.match(
		resultText(result),
		/^Error \[BEHAVIOUR_INDEX_BUILDING\]: Behaviour index is building/,
	);
	assert.match(resultText(result), /Details: \{"retryAfterSeconds":30\}/);
});

test('400 prints details.field and details.allowed', async () => {
	api.respondWith(() => ({
		status: 400,
		body: {
			statusCode: 400,
			message: 'Invalid metafield value',
			code: 'INVALID_METAFIELD',
			details: { field: 'metafields.timeout', allowed: [60, 120, 300] },
		},
	}));
	const result = await callTool(await connectApiTools('http'), 'tz_me', {});
	assert.match(
		resultText(result),
		/Details: \{"field":"metafields.timeout","allowed":\[60,120,300\]\}/,
	);
});

test('an error without details prints one line', async () => {
	api.respondWith(() => ({
		status: 404,
		body: { statusCode: 404, message: 'Submission not found', code: 'SUBMISSION_NOT_FOUND' },
	}));
	const result = await callTool(await connectApiTools('http'), 'tz_submission_get', {
		uuid: UUID,
	});
	assert.equal(resultText(result), 'Error [SUBMISSION_NOT_FOUND]: Submission not found');
});

test('QUOTA_EXCEEDED names the group and the reset time', async () => {
	api.respondWith(() => ({
		status: 429,
		body: {
			statusCode: 429,
			message: 'The monthly limit of the create group is used up.',
			code: 'QUOTA_EXCEEDED',
			details: {
				group: 'create',
				limit: 500,
				resetsAt: '2027-01-01T00:00:00.000Z',
				retryAfterSeconds: 864000,
			},
		},
	}));
	const result = await callTool(await connectApiTools('http'), 'tz_me', {});
	assert.equal(result.isError, true);
	const text = resultText(result);
	assert.match(text, /^Error \[QUOTA_EXCEEDED\]: The monthly limit of the create group/);
	assert.match(text, /Hint: The monthly limit of the create group \(limit 500\) is used up\./);
	assert.match(text, /It resets at 2027-01-01T00:00:00\.000Z\./);
	assert.match(text, /Do not retry before then\./);
});

test('RATE_LIMITED names the group and the wait', async () => {
	api.respondWith(() => ({
		status: 429,
		body: {
			statusCode: 429,
			message: 'Too many requests',
			code: 'RATE_LIMITED',
			details: { group: 'status', limit: 600, retryAfterSeconds: 12 },
		},
	}));
	const result = await callTool(await connectApiTools('http'), 'tz_me', {});
	assert.match(
		resultText(result),
		/Hint: Too many requests of the status group in one minute \(limit 600\)\. Wait 12 seconds, then retry\./,
	);
});

test('QUOTA_GROUP_NOT_IN_PLAN names the group and says not to retry', async () => {
	api.respondWith(() => ({
		status: 403,
		body: {
			statusCode: 403,
			message: 'The plan does not include the download group.',
			code: 'QUOTA_GROUP_NOT_IN_PLAN',
			details: { group: 'download' },
		},
	}));
	const result = await callTool(await connectApiTools('http'), 'tz_me', {});
	assert.match(resultText(result), /^Error \[QUOTA_GROUP_NOT_IN_PLAN\]:/);
	assert.match(
		resultText(result),
		/Hint: The plan does not include the download group\. Do not retry\./,
	);
});

test('a quota error without details still prints a hint', async () => {
	api.respondWith(() => ({
		status: 429,
		body: { statusCode: 429, message: 'Month used up', code: 'QUOTA_EXCEEDED' },
	}));
	const result = await callTool(await connectApiTools('http'), 'tz_me', {});
	assert.match(resultText(result), /Hint: The monthly limit of a request group is used up\./);
});

test('the heavy-route code has no quota hint', async () => {
	api.respondWith(() => ({
		status: 429,
		body: {
			statusCode: 429,
			message: 'Heavy route limit',
			code: 'RATE_LIMIT_EXCEEDED',
			details: { limit: 'heavy_route', retryAfterSeconds: 5 },
		},
	}));
	const result = await callTool(await connectApiTools('http'), 'tz_me', {});
	assert.doesNotMatch(resultText(result), /Hint:/);
});

test('tz_quota calls GET /quota and returns the body', async () => {
	const body = {
		period: '2026-12',
		resetsAt: '2027-01-01T00:00:00.000Z',
		groups: [
			{
				group: 'create',
				monthly: { limit: 500, used: 412, remaining: 88 },
				perMinute: { limit: 30 },
			},
		],
	};
	api.respondWith(() => ({ status: 200, body }));
	api.requests.length = 0;
	const result = await callTool(await connectApiTools('http'), 'tz_quota', {});
	assert.notEqual(result.isError, true);
	assert.equal(api.requests[0].method, 'GET');
	assert.equal(api.requests[0].path, '/quota');
	assert.deepEqual(JSON.parse(resultText(result)), body);
});
