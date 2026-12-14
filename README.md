# Migrate Structured Content to Helix 6

These Node.js scripts migrate DA Structured Content (SC) from a Helix 5 site (DA) to a Helix 6 site:

- **SC schemas**: `/.da/forms/schemas/{name}.html` becomes `/.da/forms/schemas/{name}.json`. The schema gets the Helix 6 root shape `{ metadata, data }`.
- **SC documents**: `{path}.html` (a page with a `da-form` block) becomes `{path}.json`, with the shape `{ metadata: { schemaName, ... }, data }`.

The conversion uses [`@adobe/da-sc-sdk`](https://www.npmjs.com/package/@adobe/da-sc-sdk). This is the same code that the Schema Editor and the SC editor use.

For the background and the full plan, see the wiki page [Migrate Structured Content from Document Authoring to Helix 6](https://wiki.corp.adobe.com/pages/viewpage.action?pageId=4171530358).

> **Status: draft example.** The scripts cover case B of the wiki page (section 3.1, Starting point). They read the SC `.html` files from the Helix 5 site (DA). Case A is not implemented yet. In case A, the general Helix 6 migration has already copied the `.html` files to the Helix 6 site, and a script converts them there and then deletes them.

## Steps

Each step is a separate script. You can run each step on its own, and you can run it again.

| Step | Script | What it does | Writes |
|---|---|---|---|
| 1 | `scripts/scan.js` | Finds the SC schemas and the SC documents. Shows the number of documents for each schema. | Nothing |
| 2 | `scripts/migrate-schemas.js` | Converts the schemas from HTML to JSON. | `.json` schemas |
| 3 | `scripts/migrate-documents.js` | Converts the documents from HTML to JSON and validates them against their schema. | `.json` documents |
| 4 | `scripts/verify.js` | Checks that each document has an up-to-date and valid `.json`. | Nothing |

Rules for all steps:

- The scripts never delete or change a `.html` file.
- The scripts do not overwrite a `.json` file that already exists. Use `--force` to overwrite it.
- `--dry-run` converts and reports, but writes nothing.
- Each script prints one line for each file. `--report <file>` also writes the result to a JSON file.
- A script exits with code `1` if a file failed (or, for `verify.js`, if a file is not `ok`).

## Requirements

- Node.js 22 or later.
- A Helix 6 site, for example a copy of the Helix 5 site.
- An IMS token of a user who can read the Helix 5 site and write the Helix 6 site.

## Set up

```sh
git clone git@github.com:kozmaadrian/migrate-sc-to-helix6.git
cd migrate-sc-to-helix6
npm install
cp .env.example .env
```

Then edit `.env`:

| Setting | Required | Value |
|---|---|---|
| `IMS_TOKEN` | Yes | The IMS access token. See [Get an IMS token](#get-an-ims-token). |
| `SOURCE_ORG`, `SOURCE_SITE` | Yes | The Helix 5 site to read from, as in `https://da.live/#/{SOURCE_ORG}/{SOURCE_SITE}`. |
| `DESTINATION_ORG`, `DESTINATION_SITE` | Yes | The Helix 6 site to write to. |
| `SOURCE_SC_DIR` | No | The folder with the SC documents in the Helix 5 site. Default: `/`, the full site. |
| `DESTINATION_SC_DIR` | No | The folder for the migrated SC documents in the Helix 6 site. Default: the same as `SOURCE_SC_DIR`. |

The scripts keep the subfolders and the file names. For example, with `SOURCE_SC_DIR=/products` and `DESTINATION_SC_DIR=/sc/products`, `/products/food/coffee.html` becomes `/sc/products/food/coffee.json`.

The schemas always go from `/.da/forms/schemas/` in the Helix 5 site to `/.da/forms/schemas/` in the Helix 6 site.

The scripts read `.env` from the current folder.

### Get an IMS token

1. Open [da.live](https://da.live) and sign in.
2. Open the browser developer tools, then the **Network** tab.
3. Open the site in DA. Select a request to `admin.da.live`.
4. In the request headers, copy the value of `Authorization` without `Bearer `.
5. Paste it in `.env` as `IMS_TOKEN`.

The token expires after some hours. If a script shows `401` or `403`, get a new token.

## Run the migration

Run the steps in this order. Use `--dry-run` first to see what a step will write.

```sh
# 1. Find the schemas, and the SC documents in SOURCE_SC_DIR.
node scripts/scan.js --report reports/scan.json

# 2. Migrate the schemas. Migrate the schemas before the documents.
node scripts/migrate-schemas.js --dry-run
node scripts/migrate-schemas.js                    # all schemas
node scripts/migrate-schemas.js --name product     # one schema

# 3. Migrate the documents of SOURCE_SC_DIR to DESTINATION_SC_DIR.
node scripts/migrate-documents.js --dry-run
node scripts/migrate-documents.js --path /products/coffee.html   # one document
node scripts/migrate-documents.js --report reports/documents.json

# 4. Check the result.
node scripts/verify.js --report reports/verify.json
```

`--path` limits a step to one subfolder or one `.html` file inside `SOURCE_SC_DIR`.

The `npm` scripts are the same: `npm run scan`, `npm run migrate:schemas`, `npm run migrate:documents` and `npm run verify`. Put `--` before the flags, for example `npm run migrate:documents -- --path /products`.

Run `node scripts/<script>.js --help` to see all flags of a script.

### Statuses in the output

| Status | Meaning |
|---|---|
| `written`, `would write` | The script wrote the `.json` (or would write it in a dry run). |
| `written (invalid)`, `written (errors)` | The script wrote the file, but it has validation errors. The lines below show them. Correct the data in the SC editor on Helix 6. |
| `skipped` | The `.json` already exists. Use `--force` to overwrite it. |
| `failed` | The script could not read, convert or write the file. The line below shows the reason. |
| `missing`, `outdated`, `no-schema` | `verify.js` only. Run `verify.js --help` for the meaning. |

## Use the converters in your own code

The converters in `lib/convert-schema.js` and `lib/convert-document.js` have no I/O. To use them in your own code, install this repository as a dependency and import them through the package exports. You can also copy the two files and install `@adobe/da-sc-sdk`.

```sh
npm install github:kozmaadrian/migrate-sc-to-helix6#<commit>
```

```js
import { convertSchema } from 'migrate-sc-to-helix6/convert-schema';
import { convertDocument, isScDocument } from 'migrate-sc-to-helix6/convert-document';

// A schema: the content of /.da/forms/schemas/{name}.html. Throws if the schema cannot be wrapped (rule S4).
const { schema, text: schemaText, errors: schemaErrors } = convertSchema(schemaHtml);

// A document: the content of {path}.html. isScDocument needs a da-form block with x-schema-name.
if (isScDocument(documentHtml)) {
  const { document, text, images, errors } = convertDocument(documentHtml, schema);
  // Write `text` to {path}.json. `errors` is empty if the document is valid.
}
```

`lib/storage.js` reads the files on DA admin (Helix 5), and reads and writes the files on the Helix 6 source bus. You can also copy it. It uses only the Node.js built-in `fetch`.

## Limits

- **Images.** Helix 6 publishing moves a `.json` document to EDS delivery without changes. It does not process the images in it, and it does not make optimized images. `migrate-documents.js` shows the image references of each document (`image ...` lines, and `images` in the report). Use this list to make sure that the images are available on Helix 6. The scripts do not copy images.
- **Publishing.** The scripts write the source files only. The customer must preview and publish the `.json` documents, and the clients must call the `.json` URL on EDS.
- **Helix index.** On Helix 6, the Helix index cannot read data from SC `.json` documents. The scripts do not migrate index configurations. See the wiki page for the replacement.

## Test

```sh
npm test
```

The tests run the scripts on the fixture site in `test/fixtures/site`. `test/fake-aem.js` replaces DA admin and the Helix 6 source bus, so the tests do not use the network.
