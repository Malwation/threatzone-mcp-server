import * as assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { BadRequestError } from '../src/api/errors.js';
import { apiPath } from '../src/api/path.js';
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
	process.env.THREATZONE_API_TOKEN = 'tz_test-token-for-paths';
});

after(async () => {
	await api.close();
});

beforeEach(() => {
	api.requests.length = 0;
	api.respondWith(() => undefined);
});

test('apiPath encodes every value as one path segment', () => {
	assert.equal(apiPath`/a/${'x/y'}/b/${'?#% '}`, '/a/x%2Fy/b/%3F%23%25%20');
	assert.equal(apiPath`/n/${7}`, '/n/7');
});

test('apiPath rejects empty values and dot segments', () => {
	for (const bad of ['', '.', '..', '...', '%2e%2e', '.%2E', '%2E.', '%2e']) {
		assert.throws(
			() => apiPath`/a/${bad}`,
			(err: unknown) => err instanceof BadRequestError && err.code === 'INVALID_PATH_PARAMETER',
		);
	}
});

const CRAFTED = [`${UUID}/dynamic/session?`, `${UUID}#x`, '..', '%2e%2e', `${UUID}/../../me`];

test('tz_submission_get keeps a crafted uuid inside one path segment', async () => {
	const client = await connectApiTools('http');
	for (const uuid of CRAFTED) {
		api.requests.length = 0;
		const result = await callTool(client, 'tz_submission_get', { uuid });
		if (uuid === '..' || uuid === '%2e%2e') {
			assert.equal(result.isError, true);
			assert.match(resultText(result), /^Error \[INVALID_PATH_PARAMETER\]/);
			assert.equal(api.requests.length, 0);
			continue;
		}
		assert.ok(api.requests.length > 0);
		for (const request of api.requests) {
			assert.match(request.path, /^\/submissions\/[^/]+$/);
			assert.notEqual(request.path, '/me');
			assert.ok(!request.path.endsWith('/dynamic/session'));
		}
	}
});

test('tz_download_artifact keeps the artifact id in one segment or rejects a dot segment', async () => {
	const client = await connectApiTools('http');
	await callTool(client, 'tz_download_artifact', { uuid: UUID, artifact_id: '../x' });
	assert.ok(api.requests.length > 0);
	for (const request of api.requests) {
		assert.match(request.path, /^\/submissions\/[^/]+\/download\/artifact\/[^/]+$/);
	}
	api.requests.length = 0;
	const result = await callTool(client, 'tz_download_artifact', { uuid: UUID, artifact_id: '..' });
	assert.equal(result.isError, true);
	assert.match(resultText(result), /^Error \[INVALID_PATH_PARAMETER\]/);
	assert.equal(api.requests.length, 0);
});

test('tz_submission_search_sha256 encodes a slash in the hash', async () => {
	const client = await connectApiTools('http');
	const sha256 = `${'a'.repeat(29)}/../..${'b'.repeat(29)}`;
	assert.equal(sha256.length, 64);
	await callTool(client, 'tz_submission_search_sha256', { sha256 });
	assert.ok(api.requests.length > 0);
	for (const request of api.requests) {
		assert.match(request.path, /^\/submissions\/search\/sha256\/[^/]+$/);
	}
});

test('tz_submission_tag_remove encodes the tag value', async () => {
	const client = await connectApiTools('http');
	const result = await callTool(client, 'tz_submission_tag_remove', { uuid: UUID, value: '..' });
	assert.equal(result.isError, true);
	assert.match(resultText(result), /^Error \[INVALID_PATH_PARAMETER\]/);
	assert.equal(api.requests.length, 0);
});
