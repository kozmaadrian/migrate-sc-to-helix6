#!/usr/bin/env node
/*
 * Step 3: migrate the documents. Converts every SC document {path}.html to {path}.json in the
 * Helix 6 shape { metadata, data }. The .html files stay as they are.
 */
import { convertDocument, isScDocument } from '../lib/convert-document.js';
import {
  createReport, createSchemaLoader, setup,
} from '../lib/cli.js';
import { walk } from '../lib/storage.js';

const USAGE = `Converts the SC documents from HTML to Helix 6 JSON.

Usage: node scripts/migrate-documents.js [--path /folder/or/file.html] [--dry-run] [--force]

  --path     A folder or one .html file inside SOURCE_SC_DIR. Default: SOURCE_SC_DIR.
  --dry-run  Convert and report, but do not write.
  --force    Overwrite a .json document that already exists in the target.
  --report   Also write the result to this JSON file.

A document that fails validation is written, and the report shows the errors.
Pages without a da-form block are not SC documents. The script ignores them.`;

const {
  from, to, path, toDestination, dryRun, force, report: reportFile,
} = setup(USAGE);
const report = createReport('migrate-documents');
const loadSchema = createSchemaLoader(from, to);

for await (const file of walk(from, path)) {
  if (file.endsWith('.html')) {
    const target = toDestination(file);
    try {
      const html = await from.read(file);
      if (html === null) throw new Error('The document does not exist in the source.');
      if (isScDocument(html)) {
        const { schemaName } = convertDocument(html);
        const schema = await loadSchema(schemaName);
        const { text, images, errors } = convertDocument(html, schema);
        const details = [
          ...(schema ? [] : [`schema "${schemaName}" not found, the document is not validated`]),
          ...errors.map((error) => `invalid ${error}`),
          ...images.map((image) => `image ${image}`),
        ];
        if (!force && await to.read(target) !== null) {
          report.add({ status: 'skipped', path: file, to: target, details: ['target exists, use --force to overwrite'] });
        } else {
          if (!dryRun) await to.write(target, text);
          let status = dryRun ? 'would write' : 'written';
          if (errors.length) status += ' (invalid)';
          report.add({
            status, path: file, to: target, schemaName, images, details,
          });
        }
      }
    } catch (error) {
      report.add({ status: 'failed', path: file, details: [error.message] });
    }
  }
}

const counts = await report.finish(reportFile);
process.exitCode = counts.failed ? 1 : 0;
