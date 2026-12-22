import { OpenAPIClient } from '../openapi.js';
import { packInput } from '../httpToolInput.js';

async function createTool(media: string, name = 'keyword') {
  const client = new OpenAPIClient({
    type: 'openapi',
    openapi: {
      schema: {
        openapi: '3.1.0',
        info: { title: 'Fixture', version: '1' },
        paths: {
          '/api.php?op=test': {
            post: {
              operationId: 'search',
              'x-flat-input': true,
              parameters: [{ name: 'page', in: 'query', schema: { type: 'integer' } }],
              requestBody: {
                required: true,
                content: {
                  [media]: {
                    schema: {
                      type: 'object',
                      properties: { [name]: { type: 'string' } },
                      required: [name],
                    },
                  },
                },
              },
              responses: { 200: { description: 'OK' } },
            },
          },
        },
      },
    },
  });
  await client.initialize();
  return client.getTools()[0];
}

test.each(['application/json', 'application/x-www-form-urlencoded', 'multipart/form-data'])(
  'preserves flat input for %s',
  async (media) => {
    const tool = await createTool(media);
    expect(tool.inputSchema).toMatchObject({
      properties: { page: { type: 'integer' }, keyword: { type: 'string' } },
      required: ['keyword'],
    });
    expect(packInput(tool, { keyword: 'a&b', page: 2 })).toEqual({
      page: 2,
      body: { keyword: 'a&b' },
    });
    expect(() => packInput(tool, { keyword: 'a', page: 1.5 })).toThrow(/Invalid/);
    expect(() => packInput(tool, {})).toThrow(/Missing/);
    expect(() => packInput(tool, { keyword: 'a', op: 'other' })).toThrow(/Unknown/);
  },
);
test('rejects ambiguous field names', async () => {
  await expect(createTool('application/json', 'page')).rejects.toThrow(/Duplicate/);
});
