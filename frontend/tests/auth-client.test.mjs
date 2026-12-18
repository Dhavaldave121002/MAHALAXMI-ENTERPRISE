import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import ts from 'typescript';

const authSource = await readFile(new URL('../src/auth.ts', import.meta.url), 'utf8');
const compiledAuth = ts.transpileModule(authSource, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const auth = await import(`data:text/javascript;base64,${Buffer.from(compiledAuth).toString('base64')}`);
const originalFetch = globalThis.fetch;

test('reports gateway timeouts without suggesting the deployed ERP is not connected', async () => {
  globalThis.fetch = async () => new Response('<html>timeout</html>', {
    status: 504,
    headers: { 'Content-Type': 'text/html' },
  });
  try {
    await assert.rejects(
      auth.signInWithEmail('person@example.com', 'password'),
      /ERP login timed out while contacting Google Sheets/,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('reports unavailable authentication services with their HTTP status', async () => {
  globalThis.fetch = async () => new Response('<html>unavailable</html>', {
    status: 502,
    headers: { 'Content-Type': 'text/html' },
  });
  try {
    await assert.rejects(
      auth.signInWithEmail('person@example.com', 'password'),
      /temporarily unavailable \(HTTP 502\)/,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
