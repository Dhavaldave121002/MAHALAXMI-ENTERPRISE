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
        getContext: () => ({
          fillRect: () => {},
          drawImage: () => canvasSizes.push([canvas.width, canvas.height]),
        }),
        toBlob: (callback, mimeType, quality) => {
          const ratio = (canvas.width * canvas.height) / (4000 * 3000);
          const size = Math.round(30 * 1024 * 1024 * ratio * (1.3 - quality));
          callback(new Blob([new Uint8Array(size)], { type: mimeType }));
        },
      };
      return canvas;
    },
  };

  try {
    const source = new File([new Uint8Array(4 * 1024 * 1024)], 'category.webp', {
      type: 'image/webp',
      lastModified: 123,
    });
    const result = await api.prepareFileForUpload(source);
    assert.ok(result.size <= 2.5 * 1024 * 1024);
    assert.equal(result.type, 'image/jpeg');
    assert.equal(result.name, 'category.jpg');
    assert.equal(result.lastModified, 123);
    assert.ok(canvasSizes.length > 1);
    assert.equal(closed, true);

    const pngSource = new File([new Uint8Array(4 * 1024 * 1024)], 'transparent-category.png', {
      type: 'image/png',
    });
    const pngResult = await api.prepareFileForUpload(pngSource);
    assert.ok(pngResult.size <= 2.5 * 1024 * 1024);
    assert.equal(pngResult.type, 'image/png');
    assert.equal(pngResult.name, 'transparent-category.png');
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

test('very large PNG sources are optimized while preserving PNG format', async () => {
  const originalBitmap = globalThis.createImageBitmap;
  const originalDocument = globalThis.document;
  let pngAttempts = 0;
  let closed = false;
  globalThis.createImageBitmap = async (file) => {
    assert.equal(file.size, 500 * 1024 * 1024);
    return { width: 12000, height: 9000, close: () => { closed = true; } };
  };
  globalThis.document = {
    createElement: () => {
      const canvas = {
        width: 0,
        height: 0,
        getContext: () => ({ fillRect: () => {}, drawImage: () => {} }),
        toBlob: (callback, mimeType) => {
          if (mimeType === 'image/png') {
            pngAttempts += 1;
            const ratio = (canvas.width * canvas.height) / (1920 * 1440);
            callback(new Blob([new Uint8Array(Math.ceil(4 * 1024 * 1024 * ratio))], { type: mimeType }));
          } else {
            callback(new Blob(['optimized'], { type: mimeType }));
          }
        },
      };
      return canvas;
    },
  };

  try {
    const source = {
      name: 'very-large.png',
      type: 'image/png',
      size: 500 * 1024 * 1024,
      lastModified: 456,
    };
    const result = await api.prepareFileForUpload(source);
    assert.equal(result.type, 'image/png');
    assert.equal(result.name, 'very-large.png');
    assert.ok(result.size <= 2.5 * 1024 * 1024);
    assert.equal(pngAttempts, 3);
    assert.equal(closed, true);
  } finally {
    if (originalBitmap === undefined) delete globalThis.createImageBitmap;
    else globalThis.createImageBitmap = originalBitmap;
    if (originalDocument === undefined) delete globalThis.document;
    else globalThis.document = originalDocument;
  }
});

test('authorized image previews decode into a browser-renderable image blob', async () => {
  const previewBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
  const blob = api.decodeAuthorizedImagePreview({
    fileId: 'private-image',
    mimeType: 'image/png',
    base64Data: Buffer.from(previewBytes).toString('base64'),
  });
  assert.equal(blob.type, 'image/png');
  assert.deepEqual(new Uint8Array(await blob.arrayBuffer()), previewBytes);
  assert.throws(() => api.decodeAuthorizedImagePreview({
    fileId: 'private-document',
    mimeType: 'application/pdf',
    base64Data: 'AQID',
  }), /not an image/);
});

test('ERP write timeouts warn that the server may have completed the change', async () => {
  const originalWindow = globalThis.window;
  const originalFetch = globalThis.fetch;
  let timeoutMs = 0;
  globalThis.window = {
    setTimeout: (callback, delay) => {
      timeoutMs = delay;
      callback();
      return 1;
    },
    clearTimeout: () => {},
  };
  globalThis.fetch = async (_url, init) => {
    if (init.signal.aborted) throw new DOMException('Aborted', 'AbortError');
    return new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
    });
  };

  try {
    await assert.rejects(
      api.callErp('session-token', 'saveRecord', []),
      (error) => {
        assert.match(error.message, /server may have completed it/i);
        assert.equal(error.code, 'ERP_REQUEST_TIMEOUT');
        assert.equal(error.action, 'saveRecord');
        return true;
      },
    );
    assert.equal(timeoutMs, 28_000);
  } finally {
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
    globalThis.fetch = originalFetch;
  }
});
