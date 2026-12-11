/*
 * Reads and writes the files of one site. All paths are relative to the site root, for example
 * `/products/coffee.html` or `/.da/forms/schemas/product.json`.
 *
 *   createDaStorage     - DA admin, https://admin.da.live (Helix 5). Read only.
 *   createHelix6Storage - the Helix 6 source bus, https://api.aem.live/{org}/sites/{site}/source.
 *
 * Every storage has the same methods:
 *   list(folder) -> [{ path, folder: boolean }]
 *   read(path)   -> string, or null if the file does not exist
 *   write(path, text)
 */
const DA_ADMIN = 'https://admin.da.live';
const AEM_API = 'https://api.aem.live';
const TYPES = { html: 'text/html', json: 'application/json' };

const extension = (path) => path.slice(path.lastIndexOf('.') + 1).toLowerCase();
const join2 = (folder, name) => `${folder.replace(/\/$/, '')}/${name}`;

function createHttp(token) {
  return async function http(url, options = {}) {
    const headers = { ...options.headers };
    if (token) headers.Authorization = `Bearer ${token}`;
    const response = await fetch(url, { ...options, headers });
    if (response.status === 404 && (!options.method || options.method === 'GET')) return null;
    if (!response.ok) {
      const reason = response.headers.get('x-error') ?? (await response.text()).slice(0, 200);
      const hint = [401, 403].includes(response.status)
        ? 'Check IMS_TOKEN: it expires, and the user must have access to the site.' : '';
      const message = [`${options.method ?? 'GET'} ${url} failed: ${response.status}`, reason, hint];
      throw new Error(message.filter(Boolean).join(' '));
    }
    return response;
  };
}

// Reads every page of a folder list. DA and the source bus page with `da-continuation-token`.
async function listPages(http, url) {
  const items = [];
  let token;
  do {
    // eslint-disable-next-line no-await-in-loop
    const response = await http(url, { headers: token ? { 'da-continuation-token': token } : {} });
    if (!response) return items;
    // eslint-disable-next-line no-await-in-loop
    items.push(...await response.json());
    token = response.headers.get('da-continuation-token');
  } while (token);
  return items;
}

export function createDaStorage({ org, site, token }) {
  const http = createHttp(token);
  const prefix = `/${org}/${site}`;
  return {
    async list(folder) {
      const items = await listPages(http, `${DA_ADMIN}/list${prefix}${folder.replace(/\/$/, '')}`);
      return items.map((item) => ({
        path: item.path.slice(prefix.length),
        folder: !item.ext,
      }));
    },
    async read(path) {
      const response = await http(`${DA_ADMIN}/source${prefix}${path}`);
      return response ? response.text() : null;
    },
    async write() {
      throw new Error('The scripts do not write to DA (Helix 5).');
    },
  };
}

export function createHelix6Storage({ org, site, token }) {
  const http = createHttp(token);
  const base = `${AEM_API}/${org}/sites/${site}/source`;
  return {
    async list(folder) {
      const items = await listPages(http, `${base}${folder.replace(/\/$/, '')}/`);
      return items.map((item) => ({
        path: join2(folder, item.name.replace(/\/$/, '')),
        folder: item.name.endsWith('/') || item['content-type'] === 'application/folder',
      }));
    },
    async read(path) {
      const response = await http(`${base}${path}`);
      return response ? response.text() : null;
    },
    async write(path, text) {
      const type = TYPES[extension(path)] ?? 'application/octet-stream';
      await http(`${base}${path}`, { method: 'POST', headers: { 'Content-Type': type }, body: text });
    },
  };
}

/**
 * Yields the path of every file in a folder and its subfolders. Hidden entries (names that start
 * with a dot, such as /.da) are skipped. If `path` is a file, yields only that file.
 */
export async function* walk(storage, path) {
  if (/\.(html|json)$/i.test(path)) {
    yield path;
    return;
  }
  const items = await storage.list(path);
  for (const item of items) {
    const name = item.path.slice(item.path.lastIndexOf('/') + 1);
    if (!name.startsWith('.')) {
      if (item.folder) yield* walk(storage, item.path);
      else yield item.path;
    }
  }
}
