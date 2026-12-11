import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cp, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { promisify } from 'node:util';
import { createDaStorage, createHelix6Storage, walk } from '../lib/storage.js';

const run = promisify(execFile);
const root = new URL('..', import.meta.url).pathname;

describe('scripts', () => {
  let source;
  let destination;

  // Runs a script against the fake DA and Helix 6 sites and returns { code, stdout }.
  const script = (name, ...args) => run('node', [
    '--import', join(root, 'test/fake-aem.js'), join(root, 'scripts', name), ...args,
  ], {
    cwd: destination,
    env: {
      ...process.env,
      IMS_TOKEN: 'test-token',
      SOURCE_ORG: 'org',
      SOURCE_SITE: 'site5',
      DESTINATION_ORG: 'org',
      DESTINATION_SITE: 'site6',
      SOURCE_SC_DIR: '/promos',
      DESTINATION_SC_DIR: '/sc/promos/',
      FAKE_SOURCE_DIR: source,
      FAKE_DESTINATION_DIR: destination,
    },
  }).then(({ stdout }) => ({ code: 0, stdout }), ({ code, stdout, stderr }) => ({ code, stdout: stdout + stderr }));
  const json = async (path) => JSON.parse(await readFile(join(destination, path), 'utf8'));

  before(async () => {
    source = await mkdtemp(join(tmpdir(), 'sc-source-'));
    destination = await mkdtemp(join(tmpdir(), 'sc-destination-'));
    await cp(join(root, 'test/fixtures/site'), source, { recursive: true });
  });
  after(async () => {
    await rm(source, { recursive: true, force: true });
    await rm(destination, { recursive: true, force: true });
  });

  it('dry run writes nothing', async () => {
    const { stdout } = await script('migrate-schemas.js', '--dry-run');
    assert.match(stdout, /would write/);
    await assert.rejects(readFile(join(destination, '.da/forms/schemas/coffee-promotion.json')));
  });

  it('migrates the schema to { metadata, data }', async () => {
    await script('migrate-schemas.js');
    const schema = await json('.da/forms/schemas/coffee-promotion.json');
    assert.deepEqual(Object.keys(schema.properties), ['metadata', 'data']);
    assert.equal(schema.properties.data.properties.detail.title, 'Detail & notes');
  });

  it('migrates the documents of SOURCE_SC_DIR to DESTINATION_SC_DIR', async () => {
    const { stdout } = await script('migrate-documents.js');
    assert.deepEqual(await json('sc/promos/coffee.json'), {
      metadata: { schemaName: 'coffee-promotion', title: 'Coffee' },
      data: {
        headline: 'Coffee Promotion',
        detail: 'Two for one',
        image: 'https://main--site--org.aem.page/media_1a2b3c.png',
      },
    });
    assert.match(stdout, /written \(invalid\) \/promos\/no-headline\.html -> \/sc\/promos\/no-headline\.json/);
    assert.doesNotMatch(stdout, /index\.html/);
  });

  it('does not overwrite without --force', async () => {
    const { stdout } = await script('migrate-documents.js', '--path', '/promos/coffee.html');
    assert.match(stdout, /skipped/);
  });

  it('rejects a --path outside SOURCE_SC_DIR', async () => {
    const { code, stdout } = await script('migrate-documents.js', '--path', '/other');
    assert.equal(code, 2);
    assert.match(stdout, /not inside SOURCE_SC_DIR/);
  });

  it('verify reports the invalid document and fails', async () => {
    const { code, stdout } = await script('verify.js');
    assert.match(stdout, /ok +\/promos\/coffee\.html/);
    assert.match(stdout, /invalid +\/promos\/no-headline\.html/);
    assert.equal(code, 1);
  });
});

describe('remote storage', () => {
  const realFetch = globalThis.fetch;
  let calls;
  const respond = (body, headers = {}) => new Response(
    typeof body === 'string' ? body : JSON.stringify(body),
    { status: 200, headers },
  );
  after(() => { globalThis.fetch = realFetch; });

  it('DA lists every page and skips hidden folders', async () => {
    calls = [];
    globalThis.fetch = async (url, options) => {
      calls.push([url, options.headers]);
      if (url.endsWith('/list/org/site')) {
        return options.headers['da-continuation-token']
          ? respond([{ name: 'b', ext: 'html', path: '/org/site/b.html' }])
          : respond([
            { name: 'a', ext: 'html', path: '/org/site/a.html' },
            { name: '.da', path: '/org/site/.da' },
          ], { 'da-continuation-token': 'next' });
      }
      return respond([]);
    };
    const da = createDaStorage({ org: 'org', site: 'site', token: 't' });
    const files = [];
    for await (const file of walk(da, '/')) files.push(file);
    assert.deepEqual(files, ['/a.html', '/b.html']);
    assert.equal(calls[0][1].Authorization, 'Bearer t');
  });

  it('Helix 6 writes JSON to the source bus', async () => {
    calls = [];
    globalThis.fetch = async (url, options) => {
      calls.push([url, options]);
      return respond('');
    };
    const helix6 = createHelix6Storage({ org: 'org', site: 'site', token: 't' });
    await helix6.write('/promos/coffee.json', '{}');
    const [url, options] = calls[0];
    assert.equal(url, 'https://api.aem.live/org/sites/site/source/promos/coffee.json');
    assert.equal(options.method, 'POST');
    assert.equal(options.headers['Content-Type'], 'application/json');
  });
});
