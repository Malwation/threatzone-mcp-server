import type { IncomingHttpHeaders } from 'node:http';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult, ToolAnnotations } from '@modelcontextprotocol/sdk/types.js';
import { registerApiTools } from '../../src/api/register.js';
import type { TransportMode } from '../../src/shared/tool-context.js';

const API_PREFIX = '/public-api';
const DEFAULT_ANSWER = { items: [], total: 0, page: 1, pageSize: 20, next: null };

export interface RecordedRequest {
	readonly method: string;
	readonly path: string;
	readonly query: URLSearchParams;
	readonly contentType: string | undefined;
	readonly headers: IncomingHttpHeaders;
	readonly body: Buffer;
}

type Handler = (request: RecordedRequest) => { status: number; body: unknown } | undefined;

export interface MockPublicApi {
	readonly base: string;
	readonly requests: RecordedRequest[];
	respondWith(handler: Handler): void;
	close(): Promise<void>;
}

export async function startMockPublicApi(): Promise<MockPublicApi> {
	const requests: RecordedRequest[] = [];
	let handler: Handler = () => undefined;

	const server = http.createServer((req, res) => {
		const chunks: Buffer[] = [];
		req.on('data', (chunk: Buffer) => chunks.push(chunk));
		req.on('end', () => {
			const rawUrl = req.url ?? '/';
			const queryStart = rawUrl.indexOf('?');
			const rawPath = queryStart === -1 ? rawUrl : rawUrl.slice(0, queryStart);
			const rawQuery = queryStart === -1 ? '' : rawUrl.slice(queryStart + 1);
			const request: RecordedRequest = {
				method: req.method ?? 'GET',
				path: rawPath.startsWith(API_PREFIX) ? rawPath.slice(API_PREFIX.length) : rawPath,
				query: new URLSearchParams(rawQuery),
				contentType: req.headers['content-type'],
				headers: req.headers,
				body: Buffer.concat(chunks),
			};
			requests.push(request);
			const answer = handler(request) ?? { status: 200, body: DEFAULT_ANSWER };
			if (answer.body === undefined) {
				res.writeHead(answer.status);
				res.end();
				return;
			}
			res.writeHead(answer.status, { 'Content-Type': 'application/json' });
			res.end(JSON.stringify(answer.body));
		});
	});

	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	const { port } = server.address() as AddressInfo;

	return {
		base: `http://127.0.0.1:${port}${API_PREFIX}`,
		requests,
		respondWith(next) {
			handler = next;
		},
		close: () =>
			new Promise<void>((resolve, reject) => {
				server.closeAllConnections();
				server.close((err) => (err ? reject(err) : resolve()));
			}),
	};
}

export async function connectApiTools(transportMode: TransportMode): Promise<Client> {
	const server = new McpServer({ name: 'test', version: '0.0.0' });
	registerApiTools(server, { transportMode });
	const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
	await server.connect(serverSide);
	const client = new Client({ name: 'test-client', version: '0.0.0' });
	await client.connect(clientSide);
	return client;
}

export async function callTool(
	client: Client,
	name: string,
	args: Record<string, unknown>,
): Promise<CallToolResult> {
	return (await client.callTool({ name, arguments: args })) as CallToolResult;
}

export function resultText(result: CallToolResult): string {
	const [first] = result.content;
	return first?.type === 'text' ? first.text : '';
}

export type SchemaProperty = {
	enum?: string[];
	items?: { enum?: string[] };
	anyOf?: SchemaProperty[];
};

export async function toolSchema(
	client: Client,
	name: string,
): Promise<{
	description: string;
	properties: Record<string, SchemaProperty>;
}> {
	const { tools } = await client.listTools();
	const tool = tools.find((t) => t.name === name);
	if (!tool) throw new Error(`tool ${name} is not registered`);
	return {
		description: tool.description ?? '',
		properties: (tool.inputSchema.properties ?? {}) as Record<string, SchemaProperty>,
	};
}

export async function toolAnnotations(
	client: Client,
	name: string,
): Promise<ToolAnnotations | undefined> {
	const { tools } = await client.listTools();
	const tool = tools.find((t) => t.name === name);
	if (!tool) throw new Error(`tool ${name} is not registered`);
	return tool.annotations;
}
