import { readFileSync } from 'node:fs';

const HTTP_METHODS = ['get', 'put', 'post', 'delete', 'patch', 'head', 'options'];
const BODY_CONTENT_TYPES = ['application/json', 'multipart/form-data'];

const inputPath = process.argv[2];
if (!inputPath) {
	process.stderr.write('usage: node extract-public-api-operations.mjs <document.json>\n');
	process.exit(1);
}

const input = JSON.parse(readFileSync(inputPath, 'utf-8'));
const document = input.current ?? input;
const schemas = document.schemas ?? document.components?.schemas ?? {};

function resolveRef(node) {
	if (node && typeof node.$ref === 'string') {
		const name = node.$ref.split('/').pop();
		return schemas[name] ?? {};
	}
	return node ?? {};
}

function enumOf(schema) {
	const resolved = resolveRef(schema);
	if (Array.isArray(resolved.enum)) return resolved.enum;
	const items = resolved.items ? resolveRef(resolved.items) : undefined;
	if (items && Array.isArray(items.enum)) return items.enum;
	return null;
}

function bodyFields(requestBody) {
	const content = requestBody?.content ?? {};
	const type = BODY_CONTENT_TYPES.find((candidate) => content[candidate]);
	if (!type) return [];
	const schema = resolveRef(content[type].schema);
	return Object.keys(schema.properties ?? {}).sort();
}

const operations = {};
for (const [path, item] of Object.entries(document.paths ?? {})) {
	for (const method of HTTP_METHODS) {
		const operation = item[method];
		if (!operation) continue;
		const parameters = [...(item.parameters ?? []), ...(operation.parameters ?? [])];
		const query = {};
		for (const parameter of parameters) {
			if (parameter.in !== 'query') continue;
			query[parameter.name] = enumOf(parameter.schema);
		}
		operations[`${method.toUpperCase()} ${path}`] = {
			query: Object.fromEntries(Object.entries(query).sort(([a], [b]) => a.localeCompare(b))),
			body: bodyFields(operation.requestBody),
		};
	}
}

const sorted = Object.fromEntries(
	Object.entries(operations).sort(([a], [b]) => a.localeCompare(b)),
);
process.stdout.write(`${JSON.stringify(sorted, null, '\t')}\n`);
