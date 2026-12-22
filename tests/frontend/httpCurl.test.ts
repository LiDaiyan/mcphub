import { importCurl } from '../../frontend/src/utils/httpCurl.js';

test('imports structure without credentials or sample data', () => {
  const result = importCurl(
    `curl 'https://example.org/api/search?q=private' -H 'Authorization: Bearer secret' --json '{"page":1,"enabled":true}'`,
    'https://example.org/api',
  );
  expect(result.path).toBe('/search');
  expect(result.fields.map((p) => [p.name, p.type])).toEqual([
    ['q', 'string'],
    ['page', 'integer'],
    ['enabled', 'boolean'],
  ]);
  expect(JSON.stringify(result)).not.toMatch(/private|secret/);
});
test('rejects a different origin and nested payloads', () => {
  expect(() => importCurl('curl https://example.org/a', 'https://other.example.org')).toThrow();
  expect(() => importCurl(`curl https://example.org/a --json '{"a":[]}'`, '')).toThrow();
});
