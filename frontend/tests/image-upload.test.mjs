import assert from 'node:assert/strict';
import { File } from 'node:buffer';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import ts from 'typescript';

const apiSource = await readFile(new URL('../src/api.ts', import.meta.url), 'utf8');
const compiledApi = ts.transpileModule(apiSource, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const api = await import(`data:text/javascript;base64,${Buffer.from(compiledApi).toString('base64')}`);

test('large images are resized below the Vercel limit and get a matching filename', async () => {
  const originalBitmap = globalThis.createImageBitmap;
  const originalDocument = globalThis.document;
  let closed = false;
  const canvasSizes = [];
  globalThis.createImageBitmap = async () => ({
    width: 4000,
    height: 3000,
    close: () => { closed = true; },
  });
  globalThis.document = {
    createElement: (tagName) => {
      assert.equal(tagName, 'canvas');
      const canvas = {
        width: 0,
        height: 0,
        getContext: () => ({ drawImage: () => canvasSizes.push([canvas.width, canvas.height]) }),
        toBlob: (callback, _mimeType, quality) => {
          const ratio = (canvas.width * canvas.height) / (4000 * 3000);
          const size = Math.round(30 * 1024 * 1024 * ratio * (1.3 - quality));
          callback(new Blob([new Uint8Array(size)], { type: 'image/webp' }));
        },
      };
      return canvas;
    },
  };

  try {
    const source = new File([new Uint8Array(4 * 1024 * 1024)], 'category.png', {
      type: 'image/png',
      lastModified: 123,
    });
    const result = await api.prepareFileForUpload(source);
    assert.ok(result.size <= 2.5 * 1024 * 1024);
    assert.equal(result.type, 'image/webp');
    assert.equal(result.name, 'category.webp');
    assert.equal(result.lastModified, 123);
    assert.ok(canvasSizes.length > 1);
    assert.equal(closed, true);
  } finally {
    if (originalBitmap === undefined) delete globalThis.createImageBitmap;
    else globalThis.createImageBitmap = originalBitmap;
    if (originalDocument === undefined) delete globalThis.document;
    else globalThis.document = originalDocument;
  }
});

test('small images and non-image documents are kept unchanged', async () => {
  const smallImage = new File(['small'], 'small.png', { type: 'image/png' });
  const document = new File(['large document'], 'invoice.pdf', { type: 'application/pdf' });
  assert.equal(await api.prepareFileForUpload(smallImage), smallImage);
  assert.equal(await api.prepareFileForUpload(document), document);
});

test('Drive image previews use a direct thumbnail URL', () => {
  assert.equal(
    api.getDriveImagePreviewUrl('drive file/id'),
    'https://drive.google.com/thumbnail?id=drive%20file%2Fid&sz=w480',
  );
  assert.equal(api.getDriveImagePreviewUrl('', 'existing-preview'), 'existing-preview');
});
