/*
 * Converts a DA (Helix 5) SC schema from HTML to the Helix 6 JSON format.
 *
 * DA stores a schema as /.da/forms/schemas/{name}.html, with the JSON in a <code> element.
 * Helix 6 stores it as /.da/forms/schemas/{name}.json, as a document schema with the root
 * shape { metadata, data }.
 *
 * This file has no I/O. You can copy it to your own code together with @adobe/da-sc-sdk.
 */
import { toDocumentSchema, validateSchema } from '@adobe/da-sc-sdk';

const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0',
};

export function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code) => {
    if (code[0] !== '#') return ENTITIES[code.toLowerCase()] ?? match;
    const hex = code[1].toLowerCase() === 'x';
    const point = parseInt(code.slice(hex ? 2 : 1), hex ? 16 : 10);
    return Number.isNaN(point) ? match : String.fromCodePoint(point);
  });
}

/**
 * Reads the schema JSON from the HTML of a DA schema.
 * @param {string} html The content of /.da/forms/schemas/{name}.html.
 * @returns {object} The schema as it is in DA.
 */
export function readSchemaHtml(html) {
  const match = /<code[^>]*>([\s\S]*?)<\/code>/i.exec(html);
  if (!match) throw new Error('The schema HTML has no <code> element.');
  const schema = JSON.parse(decodeEntities(match[1].replace(/<[^>]*>/g, '')));
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) {
    throw new Error('The schema is not a JSON object.');
  }
  return schema;
}

const METADATA_SCHEMA = /^https:\/\/headless\.adobe\.net\/schemas\/shared\/metadata\//;

/**
 * True if the schema is already a document schema: its `properties.metadata.$ref` refers to the
 * shared metadata schema (any version).
 */
export function isDocumentSchema(schema) {
  return typeof schema?.properties?.metadata?.$ref === 'string'
    && METADATA_SCHEMA.test(schema.properties.metadata.$ref);
}

/**
 * Converts the HTML of a DA schema to a Helix 6 document schema.
 * A document schema stays as it is. Any other schema is wrapped with `toDocumentSchema`.
 * @param {string} html The content of /.da/forms/schemas/{name}.html.
 * @returns {{ schema: object, text: string, wrapped: boolean, errors: object[], warnings: object[] }}
 *   `schema` is the Helix 6 schema and `text` is the file content to write.
 *   `wrapped` is true if the schema got the { metadata, data } root.
 *   `errors` and `warnings` are the SDK schema issues.
 * @throws If the schema cannot be wrapped, because the root of its data is not an object or an
 *   array. Do not write a file in this case.
 */
export function convertSchema(html) {
  const source = readSchemaHtml(html);
  const alreadyDocument = isDocumentSchema(source);
  const wrapped = alreadyDocument ? null : toDocumentSchema({ schema: source });
  if (!alreadyDocument && !wrapped) {
    throw new Error('The schema cannot be wrapped in { metadata, data }: the root of the data is not an object or an array.');
  }
  const schema = wrapped ?? source;
  const { schemaIssues = [] } = validateSchema({ schema });
  return {
    schema,
    text: `${JSON.stringify(schema, null, 2)}\n`,
    wrapped: Boolean(wrapped),
    errors: schemaIssues.filter((issue) => issue.severity === 'error'),
    warnings: schemaIssues.filter((issue) => issue.severity !== 'error'),
  };
}
