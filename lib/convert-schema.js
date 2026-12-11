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

/**
 * Converts the HTML of a DA schema to a Helix 6 document schema.
 * @param {string} html The content of /.da/forms/schemas/{name}.html.
 * @returns {{ schema: object, text: string, wrapped: boolean, errors: object[], warnings: object[] }}
 *   `schema` is the Helix 6 schema and `text` is the file content to write.
 *   `wrapped` is true if the schema got the { metadata, data } root.
 *   `errors` and `warnings` are the SDK schema issues.
 */
export function convertSchema(html) {
  const source = readSchemaHtml(html);
  const wrapped = toDocumentSchema({ schema: source });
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
