/*
 * A fake DA admin (Helix 5) and Helix 6 source bus for the tests. Load it with
 * `node --import ./test/fake-aem.js`. It serves the files of two local folders:
 *   FAKE_SOURCE_DIR       - the Helix 5 site, read through https://admin.da.live
 *   FAKE_DESTINATION_DIR  - the Helix 6 site, read and written through https://api.aem.live
 */
import {
  mkdir, readdir, readFile, writeFile,
} from 'node:fs/promises';
import { dirname, join } from 'node:path';

const notFound = () => new Response('', { status: 404 });

async function list(dir, folder, toItem) {
  const entries = await readdir(join(dir, folder), { withFileTypes: true }).catch(() => null);
  return entries ? Response.json(entries.map((entry) => toItem(entry))) : notFound();
}

async function read(file) {
  return readFile(file, 'utf8').then((text) => new Response(text), notFound);
}

globalThis.fetch = async (url, options = {}) => {
  const { hostname, pathname } = new URL(url);
  if (options.headers?.Authorization !== 'Bearer test-token') return new Response('', { status: 401 });

  if (hostname === 'admin.da.live') {
    const [, api, org, site, ...rest] = pathname.split('/');
    const path = `/${rest.join('/')}`;
    if (api === 'list') {
      return list(process.env.FAKE_SOURCE_DIR, path, (entry) => {
        const dot = entry.name.lastIndexOf('.');
        const file = entry.isFile() && dot > 0;
        return {
          name: file ? entry.name.slice(0, dot) : entry.name,
          ...(file ? { ext: entry.name.slice(dot + 1) } : {}),
          path: `/${org}/${site}${path === '/' ? '' : path}/${entry.name}`,
        };
      });
    }
    return read(join(process.env.FAKE_SOURCE_DIR, path));
  }

  if (hostname === 'api.aem.live') {
    const path = pathname.replace(/^\/[^/]+\/sites\/[^/]+\/source/, '');
    const file = join(process.env.FAKE_DESTINATION_DIR, path);
    if (options.method === 'POST') {
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, options.body);
      return new Response('', { status: 201 });
    }
    if (path.endsWith('/')) {
      return list(process.env.FAKE_DESTINATION_DIR, path, (entry) => ({
        name: entry.isDirectory() ? `${entry.name}/` : entry.name,
      }));
    }
    return read(file);
  }

  throw new Error(`Unexpected request ${url}`);
};
