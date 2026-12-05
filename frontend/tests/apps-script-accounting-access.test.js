import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const securitySource = readFileSync(new URL('../../Security.gs', import.meta.url), 'utf8');
const operationsSource = readFileSync(new URL('../../Operations.gs', import.meta.url), 'utf8');

test('supervisor custom grants are restricted to operational modules', () => {
  const context = vm.createContext({
    DATA_SCHEMAS: {
      Finance: [], Expenses: [], Products: [], Leads: [], Production_Plans: [], Production_Batches: [],
      Production_Entries: [], Machines: [], Inventory: [], Dispatch: [],
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: () => JSON.stringify({
          SUPERVISOR: {
            read: [
              'Finance', 'Expenses', 'Products', 'Leads', 'Production_Plans', 'Production_Batches',
              'Production_Entries', 'Machines', 'Inventory', 'Dispatch',
            ],
            write: [
              'Finance', 'Expenses', 'Production_Plans', 'Production_Batches', 'Production_Entries',
              'Machines', 'Inventory', 'Dispatch',
            ],
          },
        }),
      }),
    },
  });
  vm.runInContext(securitySource, context, { filename: 'Security.gs' });

  const permissions = context.getPermissionSnapshot_({ role: 'SUPERVISOR', roleId: '' });
  assert.equal(Array.from(permissions.read).includes('Finance'), false);
  assert.equal(Array.from(permissions.read).includes('Expenses'), false);
  assert.equal(Array.from(permissions.read).includes('Leads'), false);
  assert.equal(Array.from(permissions.write).includes('Finance'), false);
  assert.equal(Array.from(permissions.write).includes('Expenses'), false);
  assert.equal(Array.from(permissions.read).includes('Production_Plans'), true);
  assert.equal(Array.from(permissions.read).includes('Production_Batches'), true);
  assert.equal(Array.from(permissions.create).includes('Production_Plans'), false);
  assert.equal(Array.from(permissions.update).includes('Production_Plans'), false);
  assert.equal(Array.from(permissions.write).includes('Production_Batches'), false);
  assert.equal(Array.from(permissions.write).includes('Machines'), false);
  assert.equal(Array.from(permissions.create).includes('Production_Entries'), true);
  assert.equal(Array.from(permissions.update).includes('Production_Entries'), true);
  assert.equal(Array.from(permissions.write).includes('Inventory'), true);
  assert.equal(Array.from(permissions.write).includes('Dispatch'), true);
});

test('supervisor restrictions also apply to per-role Permissions sheet grants', () => {
  const headers = ['Role_ID', 'Module_Name', 'Can_Read', 'Can_Create', 'Can_Update', 'Can_Approve', 'Can_Upload'];
  const rows = [
    headers,
    ['supervisor-role', 'Finance', true, true, true, true, true],
    ['supervisor-role', 'Expenses', true, true, true, true, true],
    ['supervisor-role', 'Products', true, true, true, true, true],
    ['supervisor-role', 'Production_Plans', true, true, true, true, true],
    ['supervisor-role', 'Production_Batches', true, true, true, true, true],
    ['supervisor-role', 'Production_Entries', true, true, true, true, true],
    ['supervisor-role', 'Machines', true, true, true, true, true],
  ];
  const permissionSheet = {
    getLastRow: () => rows.length,
    getLastColumn: () => headers.length,
    getRange: (row, _column, rowCount) => ({
      getValues: () => rows.slice(row - 1, row - 1 + rowCount),
    }),
  };
  const context = vm.createContext({
    DATA_SCHEMAS: {
      Finance: [], Expenses: [], Products: [], Production_Plans: [], Production_Batches: [],
      Production_Entries: [], Machines: [],
    },
    getSpreadsheet_: () => ({ getSheetByName: () => permissionSheet }),
    getHeaderMap_: () => Object.fromEntries(headers.map((header, index) => [header, index + 1])),
  });
  vm.runInContext(securitySource, context, { filename: 'Security.gs' });

  const permissions = context.getPermissionSnapshot_({ role: 'SUPERVISOR', roleId: 'supervisor-role' });
  assert.equal(Array.from(permissions.read).includes('Finance'), false);
  assert.equal(Array.from(permissions.read).includes('Expenses'), false);
  assert.equal(Array.from(permissions.write).includes('Finance'), false);
  assert.equal(Array.from(permissions.write).includes('Expenses'), false);
  assert.equal(Array.from(permissions.read).includes('Products'), false);
  assert.equal(Array.from(permissions.read).includes('Production_Plans'), true);
  assert.equal(Array.from(permissions.write).includes('Production_Plans'), false);
  assert.equal(Array.from(permissions.write).includes('Production_Batches'), false);
  assert.equal(Array.from(permissions.write).includes('Machines'), false);
  assert.equal(Array.from(permissions.write).includes('Production_Entries'), true);
});

test('monthly accounting records reject non-admin requests before reading data', () => {
  const context = vm.createContext({
    getIdentity_: () => 'supervisor@example.com',
    getRoleProfile_: () => ({ role: 'SUPERVISOR' }),
  });
  vm.runInContext(operationsSource, context, { filename: 'Operations.gs' });

  assert.throws(
    () => context.getMonthlyAccountingRecords('2026-12', 0, 50),
    /administrators only/,
  );
});
