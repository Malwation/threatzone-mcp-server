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
