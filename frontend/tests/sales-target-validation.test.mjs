import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';

const databaseSource = await readFile(new URL('../../Database.gs', import.meta.url), 'utf8');

function loadValidator(role = 'SALES_EXECUTIVE') {
  const context = {
    getRoleProfile_: (email) => ({ email, role }),
    isSalesTargetRole_: (value) => value === 'ECOMMERCE_EXECUTIVE'
      || value === 'E_COMMERCE_EXECUTIVE'
      || String(value || '').startsWith('SALES'),
  };
  vm.createContext(context);
  vm.runInContext(databaseSource, context, { filename: 'Database.gs' });
  return context;
}

test('monthly targets normalize email and accept a valid month and whole order count', () => {
  const context = loadValidator('E_COMMERCE_EXECUTIVE');
  const result = context.validateSalesTargetRecord_({
    Target_Email: '  EXEC@example.com ',
    Target_Month: '2026-12',
    Target_Order_Count: '12',
  });
  assert.deepEqual(JSON.parse(JSON.stringify(result)), {
    Target_Email: 'exec@example.com',
    Target_Month: '2026-12',
    Target_Order_Count: 12,
  });
});

test('monthly targets reject invalid month, fractional counts, and non-sales users', () => {
  const context = loadValidator();
  assert.throws(() => context.validateSalesTargetRecord_({
    Target_Email: 'sales@example.com',
    Target_Month: '2026-13',
    Target_Order_Count: 10,
  }), /YYYY-MM/);
  assert.throws(() => context.validateSalesTargetRecord_({
    Target_Email: 'sales@example.com',
    Target_Month: '2026-12',
    Target_Order_Count: 1.5,
  }), /positive whole number/);
  assert.throws(() => loadValidator('SUPERVISOR').validateSalesTargetRecord_({
    Target_Email: 'supervisor@example.com',
    Target_Month: '2026-12',
    Target_Order_Count: 10,
  }), /Sales or E-commerce Executive/);
});

test('order achievement dates reject malformed and impossible calendar dates', () => {
  const context = loadValidator();
  context.validateSalesOrderDate_('2026-02-28');
  context.validateSalesOrderDate_('2026-12-05T00:00:00.000Z');
  assert.throws(() => context.validateSalesOrderDate_('2026-02-30'), /valid calendar date/);
  assert.throws(() => context.validateSalesOrderDate_('not-a-date'), /valid calendar date/);
});

test('only one target can exist for the same user and month', () => {
  const context = loadValidator();
  const headers = { ID: 1, Target_Email: 2, Target_Month: 3 };
  const sheet = {
    getLastRow: () => 2,
    getLastColumn: () => 3,
    getRange: () => ({ getValues: () => [['target-1', 'sales@example.com', '2026-12']] }),
  };
  const target = { Target_Email: 'sales@example.com', Target_Month: '2026-12' };
  assert.throws(() => context.validateUniqueSalesTarget_(sheet, target, 'target-2', headers), /already exists/);
  assert.doesNotThrow(() => context.validateUniqueSalesTarget_(sheet, target, 'target-1', headers));
});
