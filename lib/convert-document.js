/*
 * Converts a DA (Helix 5) SC document from HTML to the Helix 6 JSON format.
 *
 * DA stores an SC document as {path}.html, with a `da-form` block. Helix 6 stores it as
 * {path}.json, with the shape { metadata: { schemaName, ... }, data }.
 *
 * This file has no I/O. You can copy it to your own code together with @adobe/da-sc-sdk.
 */
import { convertHtmlToJson, validateData } from '@adobe/da-sc-sdk';

const IMAGE = /\.(avif|gif|jpe?g|png|svg|webp)([?#]|$)/i;

const DA_FORM = /class=["'][^"']*\bda-form\b/;

/**
 * True if the HTML is an SC document: it has a `da-form` block with an `x-schema-name` row.
 * A cheap text check runs first, so pages without a `da-form` block are not parsed.
 */
export function isScDocument(html) {
  if (!DA_FORM.test(html) || !html.includes('x-schema-name')) return false;
  const { json } = convertHtmlToJson({ html });
  const schemaName = json?.metadata?.schemaName;
  return typeof schemaName === 'string' && schemaName.trim() !== '';
}

/** True if the schema has the Helix 6 root shape { metadata, data }. */
export function isDocumentSchema(schema) {
  return Boolean(schema?.properties?.metadata && schema?.properties?.data);
}

/** Returns the image references in a converted document, as strings. */
export function findImages(value, found = new Set()) {
  if (typeof value === 'string') {
    if (IMAGE.test(value) || value.includes('/media_')) found.add(value);
  } else if (value && typeof value === 'object') {
    Object.values(value).forEach((child) => findImages(child, found));
  }
  return [...found];
}

/**
 * Validates a converted document against its schema.
 * @returns {string[]} The errors, as "pointer: message". An empty array if the document is valid.
 */
export function validateDocument(document, schema) {
  const data = isDocumentSchema(schema) ? document : document.data;
  const { errors = {}, schemaIssues = [] } = validateData({ schema, data });
  return [
    ...Object.entries(errors).map(([pointer, error]) => `${pointer || '/'}: ${error.message}`),
    ...schemaIssues
      .filter((issue) => issue.severity === 'error')
      .map((issue) => `schema ${issue.schemaPath}: ${issue.message}`),
  ];
}

/**
 * Converts the HTML of a DA SC document to a Helix 6 document.
 * @param {string} html The content of {path}.html.
 * @param {object} [schema] The schema of the document. If you give it, the result has `errors`.
 * @returns {{ document: object, text: string, schemaName: string, images: string[], errors: string[] }}
 *   `document` is the Helix 6 document and `text` is the file content to write.
 *   `images` are the image references to check, see README.md.
 */
export function convertDocument(html, schema) {
  const result = convertHtmlToJson({ html });
  if (result.error) throw new Error(result.error);
  const document = result.json;
  return {
    document,
    text: `${JSON.stringify(document, null, 2)}\n`,
    schemaName: document.metadata?.schemaName,
    images: findImages(document.data),
    errors: schema ? validateDocument(document, schema) : [],
  };
}
