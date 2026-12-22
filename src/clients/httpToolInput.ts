import type { OpenAPIToolInfo } from './openapi.js';

type Input = {
  properties: Record<string, { type?: string }>;
  required?: string[];
};

// Only explicitly opted-in operations expose body properties at the MCP top level.
export function flattenInput(schema: Record<string, unknown>): Record<string, unknown> {
  const { properties, required = [] } = schema as Input;
  const { body, ...query } = properties;
  if (!body) return schema;
  const object = body as Input & { type?: string };
  if (object.type !== 'object' || !object.properties)
    throw Error('Expected an object request body');
  for (const name of Object.keys(object.properties)) {
    if (name === 'body' || Object.prototype.hasOwnProperty.call(query, name))
      throw Error('Duplicate input: ' + name);
  }
  return {
    type: 'object',
    properties: { ...query, ...object.properties },
    additionalProperties: false,
    required: [...required.filter((name) => name !== 'body'), ...(object.required || [])],
  };
}

export function packInput(tool: OpenAPIToolInfo, args: Record<string, unknown>) {
  const { properties, required = [] } = tool.inputSchema as Input;
  for (const name of required) {
    if (!Object.prototype.hasOwnProperty.call(args, name))
      throw Error('Missing required parameter: ' + name);
  }
  const query = new Set(tool.parameters?.map((p) => p.name));
  const params: Record<string, unknown> = Object.create(null);
  const body: Record<string, unknown> = Object.create(null);
  for (const [key, value] of Object.entries(args)) {
    if (!Object.prototype.hasOwnProperty.call(properties, key))
      throw Error('Unknown parameter: ' + key);
    const { type } = properties[key];
    if (type === 'integer' ? !Number.isSafeInteger(value) : typeof value !== type) {
      throw Error('Invalid parameter type: ' + key);
    }
    (query.has(key) ? params : body)[key] = value;
  }
  if (tool.requestBody) params.body = body;
  return params;
}
