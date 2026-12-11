/*
 * Shared CLI helpers: the settings from .env and the flags, and the report.
 */
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';
import { convertSchema } from './convert-schema.js';
import { createDaStorage, createHelix6Storage } from './storage.js';

export const SCHEMA_FOLDER = '/.da/forms/schemas';

const COMMON = {
  path: { type: 'string' },
  'dry-run': { type: 'boolean' },
  force: { type: 'boolean' },
  report: { type: 'string' },
  help: { type: 'boolean', short: 'h' },
};

/** Changes the extension of a path, for example /a/b.html to /a/b.json. */
export const withExtension = (path, ext) => path.replace(/\.[^./]+$/, `.${ext}`);

// " products/ " -> "/products". Empty -> "/".
const toFolder = (value = '') => `/${value.trim().replace(/^\/+|\/+$/g, '')}`;
const isInside = (path, folder) => folder === '/' || path === folder || path.startsWith(`${folder}/`);

/**
 * Reads the settings from .env and the flags.
 * @param {string} usage The help text of the script.
 * @param {object} [options] Extra flags for parseArgs.
 * @returns The flags, plus `from` (the Helix 5 site), `to` (the Helix 6 site), `path` (the
 *   folder or file to process) and `toDestination(path)` (the .json path in the Helix 6 site).
 */
export function setup(usage, options = {}) {
  process.on('uncaughtException', (error) => {
    console.error(`Error: ${error.message}`);
    process.exit(1);
  });
  if (existsSync('.env')) process.loadEnvFile('.env');
  const { values } = parseArgs({ options: { ...COMMON, ...options } });
  if (values.help) {
    console.log(usage);
    process.exit(0);
  }
  const env = process.env;
  const names = ['IMS_TOKEN', 'SOURCE_ORG', 'SOURCE_SITE', 'DESTINATION_ORG', 'DESTINATION_SITE'];
  const missing = names.filter((name) => !env[name]);
  if (missing.length) {
    console.error(`Missing settings: ${missing.join(', ')}. Set them in .env, see .env.example.\n`);
    console.log(usage);
    process.exit(2);
  }
  const token = env.IMS_TOKEN;
  const from = createDaStorage({ org: env.SOURCE_ORG, site: env.SOURCE_SITE, token });
  const to = createHelix6Storage({ org: env.DESTINATION_ORG, site: env.DESTINATION_SITE, token });
  const sourceDir = toFolder(env.SOURCE_SC_DIR);
  const destinationDir = env.DESTINATION_SC_DIR ? toFolder(env.DESTINATION_SC_DIR) : sourceDir;
  const path = values.path ? toFolder(values.path) : sourceDir;
  if (!isInside(path, sourceDir)) {
    console.error(`--path ${path} is not inside SOURCE_SC_DIR ${sourceDir}.`);
    process.exit(2);
  }
  // /{sourceDir}/a/b.html -> /{destinationDir}/a/b.json
  const toDestination = (file) => {
    const relative = sourceDir === '/' ? file : file.slice(sourceDir.length);
    return withExtension(`${destinationDir === '/' ? '' : destinationDir}${relative}`, 'json');
  };
  console.log(`From ${env.SOURCE_ORG}/${env.SOURCE_SITE}${sourceDir} (Helix 5)`);
  console.log(`To   ${env.DESTINATION_ORG}/${env.DESTINATION_SITE}${destinationDir} (Helix 6)`);
  console.log(`${values['dry-run'] ? 'Dry run: no writes.\n' : ''}`);
  return {
    ...values,
    from,
    to,
    path,
    toDestination,
    dryRun: Boolean(values['dry-run']),
    force: Boolean(values.force),
  };
}

/** Collects one row per file, prints it, and writes the report file at the end. */
export function createReport(step) {
  const rows = [];
  return {
    rows,
    add(row) {
      rows.push(row);
      const details = row.details?.length ? `\n      ${row.details.join('\n      ')}` : '';
      console.log(`${row.status.padEnd(12)} ${row.path}${row.to ? ` -> ${row.to}` : ''}${details}`);
    },
    async finish(file) {
      const counts = {};
      rows.forEach(({ status }) => { counts[status] = (counts[status] ?? 0) + 1; });
      console.log(`\n${step}: ${Object.entries(counts).map(([s, n]) => `${n} ${s}`).join(', ') || 'nothing to do'}`);
      if (file) {
        await mkdir(dirname(file), { recursive: true });
        await writeFile(file, `${JSON.stringify({ step, date: new Date().toISOString(), counts, rows }, null, 2)}\n`);
        console.log(`Report: ${file}`);
      }
      return counts;
    },
  };
}

/**
 * Returns the schema of a name, to validate documents. It reads the migrated .json schema in the
 * target first. If that does not exist, it converts the .html schema of the source.
 * @returns {(name: string) => Promise<object|null>}
 */
export function createSchemaLoader(from, to) {
  const cache = new Map();
  async function load(name) {
    const json = await to.read(`${SCHEMA_FOLDER}/${name}.json`);
    if (json !== null) return JSON.parse(json);
    const html = await from.read(`${SCHEMA_FOLDER}/${name}.html`);
    return html === null ? null : convertSchema(html).schema;
  }
  return (name) => {
    if (!cache.has(name)) cache.set(name, load(name).catch(() => null));
    return cache.get(name);
  };
}

