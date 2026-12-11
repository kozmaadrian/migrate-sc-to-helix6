#!/usr/bin/env node
/*
 * Step 2: migrate the schemas. Converts /.da/forms/schemas/{name}.html to
 * /.da/forms/schemas/{name}.json in the Helix 6 shape { metadata, data }.
 */
import { convertSchema } from '../lib/convert-schema.js';
import {
  SCHEMA_FOLDER, createReport, setup, withExtension,
} from '../lib/cli.js';
import { walk } from '../lib/storage.js';

const USAGE = `Converts the SC schemas from HTML to Helix 6 JSON.

Usage: node scripts/migrate-schemas.js [--name product] [--dry-run] [--force]

  --name     Migrate only this schema. Repeat the flag for more schemas. Default: all schemas.
  --dry-run  Convert and report, but do not write.
  --force    Overwrite a .json schema that already exists in the target.
  --report   Also write the result to this JSON file.`;

const {
  from, to, dryRun, force, name: names, report: reportFile,
} = setup(USAGE, { name: { type: 'string', multiple: true } });
const report = createReport('migrate-schemas');

const files = [];
if (names?.length) {
  names.forEach((name) => files.push(`${SCHEMA_FOLDER}/${name}.html`));
} else {
  for await (const file of walk(from, SCHEMA_FOLDER)) {
    if (file.endsWith('.html')) files.push(file);
  }
}

for (const file of files) {
  const target = withExtension(file, 'json');
  try {
    const html = await from.read(file);
    if (html === null) throw new Error('The schema does not exist in the source.');
    const {
      text, wrapped, errors, warnings,
    } = convertSchema(html);
    const details = [
      ...(wrapped ? ['wrapped in { metadata, data }'] : []),
      ...errors.map((issue) => `error ${issue.schemaPath}: ${issue.message}`),
      ...warnings.map((issue) => `warning ${issue.schemaPath}: ${issue.message}`),
    ];
    if (!force && await to.read(target) !== null) {
      report.add({ status: 'skipped', path: file, to: target, details: ['target exists, use --force to overwrite'] });
    } else {
      if (!dryRun) await to.write(target, text);
      let status = dryRun ? 'would write' : 'written';
      if (errors.length) status += ' (errors)';
      report.add({ status, path: file, to: target, details });
    }
  } catch (error) {
    report.add({ status: 'failed', path: file, details: [error.message] });
  }
}

const counts = await report.finish(reportFile);
process.exitCode = counts.failed ? 1 : 0;
