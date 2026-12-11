#!/usr/bin/env node
/*
 * Step 1: scan. Finds the SC schemas and the SC documents of a site. Writes nothing.
 */
import { convertDocument, isScDocument } from '../lib/convert-document.js';
import {
  SCHEMA_FOLDER, createReport, setup,
} from '../lib/cli.js';
import { walk } from '../lib/storage.js';

const USAGE = `Finds the SC schemas and the SC documents of a site. Writes nothing.

Usage: node scripts/scan.js [--path /folder] [--report reports/scan.json]

  --path     A folder or one .html file inside SOURCE_SC_DIR. Default: SOURCE_SC_DIR.
  --report   Also write the result to this JSON file.`;

const { from, path, report: reportFile } = setup(USAGE);
const report = createReport('scan');

const schemas = new Set();
for await (const file of walk(from, SCHEMA_FOLDER)) {
  if (file.endsWith('.html')) {
    schemas.add(file.slice(SCHEMA_FOLDER.length + 1, -'.html'.length));
    report.add({ status: 'schema', path: file });
  }
}

const used = {};
for await (const file of walk(from, path)) {
  if (file.endsWith('.html')) {
    const html = await from.read(file);
    if (html && isScDocument(html)) {
      try {
        const { schemaName } = convertDocument(html);
        used[schemaName] = (used[schemaName] ?? 0) + 1;
        const details = schemas.has(schemaName) ? [] : [`schema "${schemaName}" not found in ${SCHEMA_FOLDER}`];
        report.add({ status: 'document', path: file, schemaName, details });
      } catch (error) {
        report.add({ status: 'error', path: file, details: [error.message] });
      }
    }
  }
}

console.log('\nDocuments per schema:');
[...new Set([...schemas, ...Object.keys(used)])].sort().forEach((name) => {
  const note = schemas.has(name) ? '' : ' (no schema file)';
  console.log(`  ${String(used[name] ?? 0).padStart(6)}  ${name}${note}`);
});

const counts = await report.finish(reportFile);
process.exitCode = counts.error ? 1 : 0;
