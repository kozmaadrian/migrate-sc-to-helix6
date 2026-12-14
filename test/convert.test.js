import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { convertSchema } from 'migrate-sc-to-helix6/convert-schema';
import { isScDocument } from 'migrate-sc-to-helix6/convert-document';

const schemaHtml = (schema) => `<body><main><div><pre><code>${JSON.stringify(schema).replace(/&/g, '&amp;').replace(/</g, '&lt;')}</code></pre></div></main></body>`;
const form = (rows) => `<body><main><div><div class="da-form">${rows}</div></div></main></body>`;
const row = (key, value) => `<div><div><p>${key}</p></div><div><p>${value}</p></div></div>`;

describe('convertSchema', () => {
  it('keeps a document schema as it is (S2)', () => {
    const source = {
      type: 'object',
      properties: {
        metadata: { $ref: 'https://headless.adobe.net/schemas/shared/metadata/versions/1.0.0' },
        data: { type: 'object', properties: { title: { type: 'string' } } },
      },
      required: ['metadata', 'data'],
      additionalProperties: false,
    };
    const { schema, wrapped } = convertSchema(schemaHtml(source));
    assert.equal(wrapped, false);
    assert.deepEqual(schema, source);
  });

  it('wraps a data schema (S3)', () => {
    const { schema, wrapped } = convertSchema(schemaHtml({ type: 'object', properties: {} }));
    assert.equal(wrapped, true);
    assert.deepEqual(Object.keys(schema.properties), ['metadata', 'data']);
  });

  it('fails for a data schema that is not an object or an array (S4)', () => {
    assert.throws(() => convertSchema(schemaHtml({ type: 'string' })), /cannot be wrapped/);
  });
});

describe('isScDocument', () => {
  it('needs a da-form block with an x-schema-name row (D1)', () => {
    assert.equal(isScDocument(form(row('x-schema-name', 'book') + row('title', 'Dune'))), true);
    assert.equal(isScDocument(form(row('title', 'Dune'))), false);
    assert.equal(isScDocument(form(row('x-schema-name', ''))), false);
    assert.equal(isScDocument('<body><main><p>x-schema-name</p></main></body>'), false);
  });
});
