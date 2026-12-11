#!/usr/bin/env node
/*
 * Step 4: verify. For every SC document {path}.html in the source, checks that {path}.json is in
 * the target, that it is the same as a new conversion of the .html, and that it is valid against
 * its migrated schema. Writes nothing.
 */
import { isDeepStrictEqual } from 'node:util';
import { convertDocument, isScDocument, validateDocument } from '../lib/convert-document.js';
import {
  SCHEMA_FOLDER, createReport, setup,
} from '../lib/cli.js';
import { walk } from '../lib/storage.js';

const USAGE = `Checks the migrated SC documents and schemas. Writes nothing.

Usage: node scripts/verify.js [--path /folder/or/file.html]

  --path     A folder or one .html file inside SOURCE_SC_DIR. Default: SOURCE_SC_DIR.
  --report   Also write the result to this JSON file.

Statuses:
  ok         The .json is there, it is up to date and valid.
  missing    No .json in the target. Run migrate-documents.js.
  outdated   The .json is not the same as a new conversion of the .html. The .html changed after
             the migration, or someone edited the .json. Run migrate-documents.js --force.
  invalid    The .json does not match its schema.
  no-schema  The schema of the document is not in the target. Run migrate-schemas.js.`;

const {
  from, to, path, toDestination, report: reportFile,
} = setup(USAGE);
const report = createReport('verify');
const schemas = new Map();

async function loadTargetSchema(name) {
  if (!schemas.has(name)) {
    const text = await to.read(`${SCHEMA_FOLDER}/${name}.json`);
    schemas.set(name, text === null ? null : JSON.parse(text));
  }
  return schemas.get(name);
}

for await (const file of walk(from, path)) {
  if (file.endsWith('.html')) {
    const target = toDestination(file);
    try {
      const html = await from.read(file);
      if (html !== null && isScDocument(html)) {
        const expected = convertDocument(html).document;
        const text = await to.read(target);
        if (text === null) {
          report.add({ status: 'missing', path: file, to: target });
        } else {
          const actual = JSON.parse(text);
          const schemaName = actual.metadata?.schemaName;
          const schema = await loadTargetSchema(schemaName);
          const errors = schema ? validateDocument(actual, schema) : [];
          let status = 'ok';
          if (!schema) status = 'no-schema';
          else if (errors.length) status = 'invalid';
          else if (!isDeepStrictEqual(actual, expected)) status = 'outdated';
          report.add({
            status, path: file, to: target, schemaName, details: errors,
          });
        }
      }
    } catch (error) {
      report.add({ status: 'failed', path: file, details: [error.message] });
    }
  }
}

const counts = await report.finish(reportFile);
process.exitCode = Object.keys(counts).some((status) => status !== 'ok') ? 1 : 0;
