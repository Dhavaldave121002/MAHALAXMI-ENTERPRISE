import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FileImage,
  FilePlus2,
  FileText,
  LoaderCircle,
  Paperclip,
  Pencil,
  Plus,
  Search,
  Upload,
  X,
} from 'lucide-react';
import { callErp, fileToBase64, newIdempotencyKey } from './api';
import { DELIVERY_PARTNERS } from './deliveryPartners';
import type { Bootstrap, ErpRecord, FileMetadata, RecordPage } from './types';

const PAGE_SIZE = 25;
const MACHINE_OPERATION_OPTIONS = ['Stitching'];
const SERVER_FIELDS = new Set([
  'ID', 'Created_At', 'Updated_At', 'Employee_ID', 'File_ID', 'Folder_ID', 'File_Metadata_ID',
  'Drive_URL', 'Preview_URL', 'Size_Bytes', 'MIME_Type', 'Media_Type', 'Folder_Name',
  'Version_Number', 'Supersedes_Metadata_ID', 'Last_Transaction_ID',
]);

type Props = {
  moduleName: string;
  initialSearch?: string;
  accessToken: string;
  bootstrap: Bootstrap;
  onBack: () => void;
};

type SaveInput = {
  record: ErpRecord;
  files: File[];
  purpose: string;
};

export default function ModuleScreen({ moduleName, initialSearch = '', accessToken, bootstrap, onBack }: Props) {
  const [page, setPage] = useState(0);
  const [searchText, setSearchText] = useState(initialSearch);
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [editing, setEditing] = useState<ErpRecord | null>(null);
  const [showEditor, setShowEditor] = useState(false);
  const [showUserProvisionEditor, setShowUserProvisionEditor] = useState(false);
  const [showMovement, setShowMovement] = useState(false);
  const [showTransfer, setShowTransfer] = useState(false);
  const [filesFor, setFilesFor] = useState<ErpRecord | null>(null);
  const [viewing, setViewing] = useState<ErpRecord | null>(null);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const queryClient = useQueryClient();

  const schema = bootstrap.schemas[moduleName] || [];
  const required = bootstrap.requiredFields[moduleName] || [];
  const canWrite = bootstrap.writableModules.includes(moduleName);
  const canCreate = bootstrap.creatableModules.includes(moduleName);
  const canUpdate = bootstrap.updatableModules.includes(moduleName);
  const canUpload = bootstrap.uploadableModules.includes(moduleName);
  const canMoveStock = bootstrap.writableModules.includes('Inventory_Transactions');
  const isLedger = moduleName === 'Inventory_Transactions';
  const isBalance = moduleName === 'Inventory';
  const isReadOnly = isLedger || moduleName === 'Audit_Logs';
  const offset = page * PAGE_SIZE;

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(searchText.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [searchText]);

  useEffect(() => {
    setSearchText(initialSearch);
  }, [moduleName, initialSearch]);

  useEffect(() => {
    setPage(0);
  }, [moduleName, debouncedSearch]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 4200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const recordsQuery = useQuery({
    queryKey: ['records', moduleName, debouncedSearch, page],
    queryFn: ({ signal }) => debouncedSearch
      ? callErp<RecordPage>(accessToken, 'searchRecords', [moduleName, debouncedSearch, { offset, limit: PAGE_SIZE }], signal)
      : callErp<RecordPage>(accessToken, 'listRecords', [moduleName, { offset, limit: PAGE_SIZE }], signal),
    placeholderData: (previous) => previous,
  });
  const records = recordsQuery.data?.records || [];
  const total = recordsQuery.data?.total || 0;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const saveMutation = useMutation({
    mutationFn: async (input: SaveInput) => {
      const saved = await callErp<{ id: string; record: ErpRecord }>(accessToken, 'saveRecord', [{ sheetName: moduleName, record: input.record }]);
      let uploaded = 0;
      let uploadFailure: string | undefined;
      for (const file of input.files) {
        try {
          const base64Data = await fileToBase64(file);
          await callErp(accessToken, 'uploadFile', [{
            recordModule: moduleName,
            recordId: saved.id,
            fileName: file.name,
            mimeType: file.type || 'application/octet-stream',
            base64Data,
            purpose: input.purpose,
            idempotencyKey: newIdempotencyKey(),
          }]);
          uploaded += 1;
        } catch (error) {
          uploadFailure = `${file.name}: ${error instanceof Error ? error.message : 'Upload failed.'}`;
          break;
        }
      }
      return { ...saved, uploaded, uploadFailure };
    },
    onSuccess: async (result) => {
      setShowEditor(false);
      setEditing(null);
      setNotice(result.uploadFailure
        ? { type: 'error', text: `${moduleName.replace(/_/g, ' ')} record saved, but an attachment failed to upload (${result.uploadFailure}). Edit the record to retry.` }
        : { type: 'success', text: `${moduleName.replace(/_/g, ' ')} record saved${result.uploaded ? `; ${result.uploaded} file(s) uploaded` : ''}.` });
      await invalidateModuleQueries(queryClient, moduleName);
    },
    onError: (error) => setNotice({ type: 'error', text: error instanceof Error ? error.message : 'Record could not be saved.' }),
  });

  const createUserMutation = useMutation({
    mutationFn: (user: { email: string; roleId: string; employeeRecordId: string; password: string }) =>
      callErp(accessToken, 'createErpUser', [user.email, user.roleId, user.employeeRecordId, user.password]),
    onSuccess: async () => {
      setShowUserProvisionEditor(false);
      setNotice({ type: 'success', text: 'ERP user created. Share the temporary password privately.' });
      await invalidateModuleQueries(queryClient, moduleName);
    },
    onError: (error) => setNotice({ type: 'error', text: error instanceof Error ? error.message : 'ERP user could not be created.' }),
  });

  const movementMutation = useMutation({
    mutationFn: (movement: Record<string, string | number>) => callErp(accessToken, 'postInventoryMovement', [movement]),
    onSuccess: async () => {
      setShowMovement(false);
      setNotice({ type: 'success', text: 'Inventory movement posted to the central ledger.' });
      await invalidateModuleQueries(queryClient, moduleName);
      await queryClient.invalidateQueries({ queryKey: ['dashboard-snapshot'] });
    },
    onError: (error) => setNotice({ type: 'error', text: error instanceof Error ? error.message : 'Inventory movement was rejected.' }),
  });

  const transferMutation = useMutation({
    mutationFn: async (transfer: {
      transferNumber: string;
      itemType: 'PRODUCT' | 'RAW_MATERIAL';
      itemId: string;
      fromLocation: string;
      toLocation: string;
      quantity: number;
    }) => {
      const idempotencyKey = newIdempotencyKey();
      const saved = await callErp<{ id: string }>(accessToken, 'saveRecord', [{
        sheetName: 'Stock_Transfers',
        record: {
          Transfer_Number: transfer.transferNumber,
          From_Location: transfer.fromLocation,
          To_Location: transfer.toLocation,
          Item_Type: transfer.itemType,
          Item_ID: transfer.itemId,
          Quantity: transfer.quantity,
          Status: 'PENDING',
          Idempotency_Key: idempotencyKey,
        },
      }]);
      try {
        await callErp(accessToken, 'postInventoryMovement', [{
          itemType: transfer.itemType,
          itemId: transfer.itemId,
          location: transfer.fromLocation,
          transactionType: 'TRANSFER_OUT',
          quantity: transfer.quantity,
          sourceModule: 'Stock_Transfers',
          sourceId: saved.id,
          idempotencyKey: newIdempotencyKey(),
        }]);
        await callErp(accessToken, 'postInventoryMovement', [{
          itemType: transfer.itemType,
          itemId: transfer.itemId,
          location: transfer.toLocation,
          transactionType: 'TRANSFER_IN',
          quantity: transfer.quantity,
          sourceModule: 'Stock_Transfers',
          sourceId: saved.id,
          idempotencyKey: newIdempotencyKey(),
        }]);
        await callErp(accessToken, 'saveRecord', [{
          sheetName: 'Stock_Transfers',
          record: { ID: saved.id, Status: 'COMPLETED' },
        }]);
        return saved.id;
      } catch (error) {
        await callErp(accessToken, 'saveRecord', [{
          sheetName: 'Stock_Transfers',
          record: { ID: saved.id, Status: 'FAILED' },
        }]).catch(() => undefined);
        throw error;
      }
    },
    onSuccess: async (transferId) => {
      setShowTransfer(false);
      setNotice({ type: 'success', text: `Stock transfer ${transferId} completed through the inventory ledger.` });
      await invalidateModuleQueries(queryClient, moduleName);
      await queryClient.invalidateQueries({ queryKey: ['dashboard-snapshot'] });
    },
    onError: (error) => setNotice({ type: 'error', text: error instanceof Error ? error.message : 'Stock transfer was rejected.' }),
  });

  const releaseMutation = useMutation({
    mutationFn: (id: string) => callErp(accessToken, 'releaseQcStock', [id, 'RAW_PRODUCTION', newIdempotencyKey()]),
    onSuccess: async () => {
      setNotice({ type: 'success', text: 'QC-passed quantity was released to approved inventory.' });
      await invalidateModuleQueries(queryClient, moduleName);
      await queryClient.invalidateQueries({ queryKey: ['dashboard-snapshot'] });
    },
    onError: (error) => setNotice({ type: 'error', text: error instanceof Error ? error.message : 'QC stock release was rejected.' }),
  });

  const columns = useMemo(() => {
    const preferred = schema.filter((field) => !['Attributes_JSON', 'Old_Value_JSON', 'New_Value_JSON'].includes(field));
    return ['ID', ...preferred.slice(0, 5)];
  }, [schema]);

  function saveRecord(record: ErpRecord, files: File[], purpose: string) {
    saveMutation.mutate({ record, files, purpose });
  }

  function exportCurrentPage() {
    const csvRows = [columns, ...records.map((record) => columns.map((field) => record[field] ?? ''))];
    const csv = csvRows.map((row) => row.map(csvEscape).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${moduleName.toLowerCase()}-page-${page + 1}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  const showCreate = canCreate && !isReadOnly && !isBalance;
  const showMovementAction = (isBalance || isLedger) && canMoveStock;
  const showTransferAction = moduleName === 'Stock_Transfers' && canCreate && canMoveStock;
  const pageTitle = moduleName.replace(/_/g, ' ');

  return (
    <section className="module-screen">
      <header className="page-heading">
        <div><p className="eyebrow">ERP RECORDS</p><h1>{pageTitle}</h1><p>Search, review and update authorized {pageTitle.toLowerCase()} records.</p></div>
        <div className="heading-actions">
          <button className="button secondary" onClick={onBack}><ArrowLeft size={14} /> Back</button>
          <button className="button secondary" onClick={exportCurrentPage} disabled={!records.length}><Download size={15} /> Export page</button>
          {showMovementAction && <button className="button secondary" onClick={() => setShowMovement(true)}><BoxesIcon /> Post stock movement</button>}
          {showTransferAction && <button className="button secondary" onClick={() => setShowTransfer(true)}>Transfer stock</button>}
          {showCreate && <button className="button primary" onClick={() => {
            setEditing(null);
            if (moduleName === 'Users') setShowUserProvisionEditor(true);
            else setShowEditor(true);
          }}><Plus size={16} />{moduleName === 'Users' ? 'Create user' : 'New record'}</button>}
        </div>
      </header>

      {notice && <div className={`inline-notice ${notice.type}`}><span>{notice.text}</span><button aria-label="Dismiss" onClick={() => setNotice(null)}><X size={14} /></button></div>}

      {(isBalance || isLedger) && (
        <div className="workflow-banner">
          <Check size={16} />
          <span>All stock changes use the central ledger. Sales reservations reduce available stock; dispatch consumes that order's reservation. Products must pass QC before release.</span>
        </div>
      )}

      <section className="table-panel">
        <div className="table-toolbar">
          <label className="search-box"><Search size={16} /><input value={searchText} onChange={(event) => setSearchText(event.target.value)} placeholder={`Search ${pageTitle.toLowerCase()}…`} aria-label={`Search ${pageTitle}`} /></label>
          <span className="table-meta">{recordsQuery.isFetching ? 'Refreshing…' : `${formatCount(total)} record${total === 1 ? '' : 's'}`}</span>
        </div>
        {recordsQuery.isPending ? (
          <div className="table-state"><LoaderCircle className="spin-icon" size={20} /> Loading authorized records…</div>
        ) : recordsQuery.isError ? (
          <div className="table-error"><b>Records could not be loaded.</b><span>{recordsQuery.error instanceof Error ? recordsQuery.error.message : 'Try again.'}</span><button className="button secondary" onClick={() => recordsQuery.refetch()}>Retry</button></div>
        ) : records.length === 0 ? (
          <div className="table-empty"><FileText size={23} /><b>{debouncedSearch ? 'No matching records.' : 'No records yet.'}</b><span>{debouncedSearch ? 'Try a different search term.' : moduleName === 'Users' && showCreate ? 'Create the first login-enabled ERP user.' : showCreate ? 'Create the first record for this module.' : 'No records are available for this module.'}</span></div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead><tr>{columns.map((field) => <th key={field}>{field.replace(/_/g, ' ')}</th>)}<th className="actions-heading">Actions</th></tr></thead>
              <tbody>
                {records.map((record) => <tr key={String(record.ID)}>
                  {columns.map((field) => <td key={field} data-label={field.replace(/_/g, ' ')} className={field === 'ID' ? 'record-id' : ''}>{formatCell(record[field])}</td>)}
                  <td data-label="Actions" className="actions-cell">
                    <div className="row-actions">
                      <button className="table-action" onClick={() => setViewing(record)} title="View record"><Eye size={13} /><span>View</span></button>
                      {canUpdate && !isReadOnly && !isBalance && moduleName !== 'Approvals' && <button className="table-action" onClick={() => { setEditing(record); setShowEditor(true); }} title="Edit record"><Pencil size={13} /><span>Edit</span></button>}
                      {canUpload && !isReadOnly && record.ID && <button className="table-action" onClick={() => setFilesFor(record)} title="Files"><Paperclip size={13} /><span>Files</span></button>}
                      {moduleName === 'QC_Inspections' && canWrite && canMoveStock && isQcPassed(record) && <button className="table-action good" onClick={() => releaseMutation.mutate(String(record.ID))} disabled={releaseMutation.isPending} title="Release passed stock"><Check size={13} /><span>Release stock</span></button>}
                    </div>
                  </td>
                </tr>)}
              </tbody>
            </table>
          </div>
        )}
        <footer className="pagination">
          <span>Page {Math.min(page + 1, pageCount)} of {pageCount} · {PAGE_SIZE} per page</span>
          <div><button className="button secondary compact" onClick={() => setPage((value) => Math.max(0, value - 1))} disabled={page === 0 || recordsQuery.isFetching}><ChevronLeft size={14} /> Previous</button><button className="button secondary compact" onClick={() => setPage((value) => value + 1)} disabled={page + 1 >= pageCount || recordsQuery.isFetching}>Next <ChevronRight size={14} /></button></div>
        </footer>
      </section>

      {showEditor && <RecordEditor
        moduleName={moduleName}
        schema={schema}
        required={required}
        record={editing}
        allowUploads={canUpload}
        busy={saveMutation.isPending}
        onClose={() => { if (!saveMutation.isPending) { setShowEditor(false); setEditing(null); } }}
        onSave={saveRecord}
      />}
      {showUserProvisionEditor && <UserProvisionEditor
        accessToken={accessToken}
        busy={createUserMutation.isPending}
        onClose={() => { if (!createUserMutation.isPending) setShowUserProvisionEditor(false); }}
        onCreate={(user) => createUserMutation.mutate(user)}
      />}
      {showMovement && <MovementEditor role={bootstrap.role} busy={movementMutation.isPending} onClose={() => { if (!movementMutation.isPending) setShowMovement(false); }} onSave={(payload) => movementMutation.mutate(payload)} />}
      {showTransfer && <TransferEditor role={bootstrap.role} busy={transferMutation.isPending} onClose={() => { if (!transferMutation.isPending) setShowTransfer(false); }} onSave={(payload) => transferMutation.mutate(payload)} />}
      {viewing && <RecordView record={viewing} onClose={() => setViewing(null)} />}
      {filesFor && <FilesDialog moduleName={moduleName} record={filesFor} accessToken={accessToken} onClose={() => setFilesFor(null)} />}
    </section>
  );
}

function UserProvisionEditor({ accessToken, busy, onClose, onCreate }: {
  accessToken: string;
  busy: boolean;
  onClose: () => void;
  onCreate: (user: { email: string; roleId: string; employeeRecordId: string; password: string }) => void;
}) {
  const [email, setEmail] = useState('');
  const [employeeRecordId, setEmployeeRecordId] = useState('');
  const [roleId, setRoleId] = useState('');
  const [password, setPassword] = useState('');
  const [passwordConfirmation, setPasswordConfirmation] = useState('');
  const [validationError, setValidationError] = useState('');
  const rolesQuery = useQuery({
    queryKey: ['active-erp-roles'],
    queryFn: ({ signal }) => callErp<RecordPage>(accessToken, 'listRecords', ['Roles', { offset: 0, limit: 200 }], signal),
  });
  const activeRoles = (rolesQuery.data?.records || []).filter(
    (role) => String(role.Status || '').toUpperCase() === 'ACTIVE',
  );

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (password !== passwordConfirmation) {
      setValidationError('Passwords do not match.');
      return;
    }
    setValidationError('');
    onCreate({
      email: email.trim(),
      roleId,
      employeeRecordId: employeeRecordId.trim(),
      password,
    });
  }

  return <Modal title="Create ERP user" onClose={onClose}>
    {rolesQuery.isPending ? (
      <div className="dialog-state"><LoaderCircle className="spin-icon" size={18} /> Loading active roles…</div>
    ) : rolesQuery.isError ? (
      <div className="dialog-error">{rolesQuery.error instanceof Error ? rolesQuery.error.message : 'Active roles could not be loaded.'}</div>
    ) : activeRoles.length === 0 ? (
      <div className="dialog-error">Create an active role and permissions before provisioning a staff user.</div>
    ) : <form onSubmit={submit}>
      <div className="form-grid">
        <div className="field full">
          <label className="required" htmlFor="new-user-email">Company email</label>
          <input id="new-user-email" type="email" autoComplete="email" maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} required />
        </div>
        <Field label="Employee record ID (optional)" value={employeeRecordId} onChange={setEmployeeRecordId} placeholder="Leave blank if not linked yet" />
        <div className="field">
          <label className="required" htmlFor="new-user-role">Active role</label>
          <select id="new-user-role" value={roleId} onChange={(event) => setRoleId(event.target.value)} required>
            <option value="">Select a role</option>
            {activeRoles.map((role) => <option key={String(role.ID)} value={String(role.ID)}>{String(role.Role_Name || 'Unnamed role')}</option>)}
          </select>
        </div>
        <div className="field">
          <label className="required" htmlFor="new-user-password">Temporary password</label>
          <input id="new-user-password" type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={12} maxLength={256} required />
          <small>Use at least 12 characters. The password is stored as a hash, never shown again.</small>
        </div>
        <div className="field">
          <label className="required" htmlFor="new-user-password-confirm">Confirm temporary password</label>
          <input id="new-user-password-confirm" type="password" autoComplete="new-password" value={passwordConfirmation} onChange={(event) => setPasswordConfirmation(event.target.value)} minLength={12} maxLength={256} required />
        </div>
        {validationError && <p className="dialog-error full">{validationError}</p>}
      </div>
      <p className="form-help">The account and its login credentials are created together. Share the temporary password with the user through a private channel.</p>
      <footer className="modal-actions"><button type="button" className="button secondary" onClick={onClose} disabled={busy}>Cancel</button><button type="submit" className="button primary" disabled={busy || !roleId}><Check size={14} />{busy ? 'Creating…' : 'Create user'}</button></footer>
    </form>}
  </Modal>;
}

function RecordEditor({ moduleName, schema, required, record, allowUploads, busy, onClose, onSave }: {
  moduleName: string;
  schema: string[];
  required: string[];
  record: ErpRecord | null;
  allowUploads: boolean;
  busy: boolean;
  onClose: () => void;
  onSave: (record: ErpRecord, files: File[], purpose: string) => void;
}) {
  const [values, setValues] = useState<Record<string, string>>(() => {
    const result: Record<string, string> = {};
    schema.forEach((field) => {
      if (!SERVER_FIELDS.has(field) && !isLedgerStockField(moduleName, field)) {
        const value = record?.[field];
        result[field] = value == null ? '' : String(value);
      }
    });
    if (!record && schema.includes('Status') && !result.Status) result.Status = 'ACTIVE';
    if (!record && schema.includes('Idempotency_Key') && !result.Idempotency_Key) result.Idempotency_Key = newIdempotencyKey();
    return result;
  });
  const [files, setFiles] = useState<File[]>([]);
  const [purpose, setPurpose] = useState('product');
  const fields = schema.filter((field) => !SERVER_FIELDS.has(field) && !isLedgerStockField(moduleName, field));

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const clean: ErpRecord = {};
    fields.forEach((field) => {
      const value = values[field] ?? '';
      if (value === '') return;
      if (isBooleanField(field)) clean[field] = value === 'true';
      else if (isNumericField(field)) {
        const numeric = Number(value);
        if (Number.isFinite(numeric)) clean[field] = numeric;
      } else clean[field] = value;
    });
    if (record?.ID) clean.ID = record.ID;
    onSave(clean, files, purpose);
  }

  return <Modal title={record ? `Edit ${moduleName.replace(/_/g, ' ')}` : `New ${moduleName.replace(/_/g, ' ')} record`} onClose={onClose} wide>
    <form onSubmit={submit}>
      <div className="form-grid">
        {fields.map((field) => <div className={`field ${isLongField(field) ? 'full' : ''}`} key={field}>
          <label className={required.includes(field) ? 'required' : ''} htmlFor={`field-${field}`}>
            {moduleName === 'Machines' && field === 'Machine_Name'
              ? 'Machine Name (Work Performed)'
              : moduleName === 'Sales_Targets' && field === 'Target_Email'
                ? 'Sales / E-commerce User Email'
                : moduleName === 'Sales_Targets' && field === 'Target_Order_Count'
                  ? 'Monthly Order Target'
                  : field.replace(/_/g, ' ')}
          </label>
          {isBooleanField(field) ? (
            <select id={`field-${field}`} value={values[field] || 'false'} onChange={(event) => setValues((current) => ({ ...current, [field]: event.target.value }))}>
              <option value="false">No</option><option value="true">Yes</option>
            </select>
          ) : moduleName === 'Machines' && field === 'Machine_Operation' ? (
            <select id={`field-${field}`} value={values[field] || ''} onChange={(event) => setValues((current) => ({ ...current, [field]: event.target.value }))} required={required.includes(field)}>
              <option value="">Select machine work</option>
              {MACHINE_OPERATION_OPTIONS.map((operation) => <option key={operation} value={operation}>{operation}</option>)}
            </select>
          ) : isLongField(field) ? (
            <textarea id={`field-${field}`} value={values[field] || ''} onChange={(event) => setValues((current) => ({ ...current, [field]: event.target.value }))} required={required.includes(field)} maxLength={50000} />
          ) : (
            <input id={`field-${field}`} type={inputType(field)} list={moduleName === 'Dispatch' && field === 'Carrier' ? 'delivery-partner-options' : undefined} value={values[field] || ''} onChange={(event) => setValues((current) => ({ ...current, [field]: event.target.value }))} required={required.includes(field)} min={field === 'Target_Order_Count' ? 1 : undefined} step={field === 'Target_Order_Count' ? 1 : isNumericField(field) ? 'any' : undefined} placeholder={moduleName === 'Machines' && field === 'Machine_Name' ? 'e.g. Stitching Machine' : moduleName === 'Sales_Targets' && field === 'Target_Email' ? 'sales.user@company.com' : moduleName === 'Dispatch' && field === 'Carrier' ? 'Choose or type a courier' : undefined} />
          )}
          {moduleName === 'Dispatch' && field === 'Carrier' && <datalist id="delivery-partner-options">{DELIVERY_PARTNERS.map((partner) => <option key={partner.name} value={partner.name} />)}</datalist>}
        </div>)}
        {allowUploads && (record?.ID || moduleName === 'Products') && <div className="field full upload-field">
          <label htmlFor="record-files">{moduleName === 'Products' ? 'Product image(s) for catalog cards' : 'Attach files'}</label>
          <input id="record-files" type="file" accept={moduleName === 'Products' ? 'image/*' : undefined} multiple onChange={(event) => setFiles(Array.from(event.target.files || []))} />
          <small>{moduleName === 'Products' ? 'The image uploads after the product is saved and appears on catalog cards (max 2.5 MB).' : 'Images, videos and supported documents; maximum 2.5 MB per file through Vercel.'}</small>
          {moduleName === 'Products' && <>
            <label htmlFor="product-image-purpose">Image purpose</label>
            <select id="product-image-purpose" value={purpose} onChange={(event) => setPurpose(event.target.value)}>
              <option value="product">Product image</option>
              <option value="listing">Product listing image</option>
            </select>
          </>}
        </div>}
        {isLedgerStockField(moduleName, 'Stock_Qty') && <div className="field full"><span className="helper-text">Stock is written only through the centralized inventory ledger.</span></div>}
        {moduleName === 'Design_Tasks' && <div className="field full"><span className="helper-text">Each design upload is versioned and linked to this task. Approval actions remain in the Approvals module.</span></div>}
      </div>
      <footer className="modal-actions"><button type="button" className="button secondary" onClick={onClose} disabled={busy}>Cancel</button><button type="submit" className="button primary" disabled={busy}><Check size={14} />{busy ? 'Saving…' : 'Save record'}</button></footer>
    </form>
  </Modal>;
}

function MovementEditor({ role, busy, onClose, onSave }: {
  role: string;
  busy: boolean;
  onClose: () => void;
  onSave: (payload: Record<string, string | number>) => void;
}) {
  const [itemType, setItemType] = useState('PRODUCT');
  const [values, setValues] = useState({
    itemId: '', location: 'RAW_PRODUCTION', transactionType: 'RECEIPT',
    quantity: '', sourceModule: '', sourceId: '', batchId: '',
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSave({
      ...values,
      location: role === 'SUPERVISOR' ? 'RAW_PRODUCTION' : values.location,
      itemType,
      quantity: Number(values.quantity),
      idempotencyKey: newIdempotencyKey(),
    });
  }
  const options = itemType === 'RAW_MATERIAL'
    ? ['RECEIPT', 'TRANSFER_IN', 'TRANSFER_OUT', 'ADJUSTMENT_IN', 'ADJUSTMENT_OUT']
    : ['QC_PASS', 'SALE_RESERVATION', 'DISPATCH', 'RETURN_RESALE', 'TRANSFER_IN', 'TRANSFER_OUT', 'ADJUSTMENT_IN', 'ADJUSTMENT_OUT'];
  return <Modal title="Post inventory movement" onClose={onClose}>
    <form onSubmit={submit}>
      <div className="form-grid">
        <div className="field"><label htmlFor="move-type">Item type</label><select id="move-type" value={itemType} onChange={(event) => { setItemType(event.target.value); setValues((current) => ({ ...current, transactionType: event.target.value === 'RAW_MATERIAL' ? 'RECEIPT' : 'QC_PASS' })); }}><option value="PRODUCT">Product</option><option value="RAW_MATERIAL">Raw material</option></select></div>
        <Field label="Item record ID" required value={values.itemId} onChange={(value) => setValues((current) => ({ ...current, itemId: value }))} />
        {role === 'SUPERVISOR'
          ? <div className="field"><label>Stock location</label><input value="RAW_PRODUCTION" readOnly /></div>
          : <Field label="Stock location" required value={values.location} onChange={(value) => setValues((current) => ({ ...current, location: value }))} />}
        <div className="field"><label htmlFor="move-kind">Movement type</label><select id="move-kind" value={values.transactionType} onChange={(event) => setValues((current) => ({ ...current, transactionType: event.target.value }))}>{options.map((option) => <option key={option} value={option}>{option.replace(/_/g, ' ')}</option>)}</select></div>
        <Field label="Quantity" required type="number" value={values.quantity} onChange={(value) => setValues((current) => ({ ...current, quantity: value }))} />
        <Field label="Source module" value={values.sourceModule} onChange={(value) => setValues((current) => ({ ...current, sourceModule: value }))} placeholder="e.g. GRN, QC_Inspections" />
        <Field label="Source record ID" value={values.sourceId} onChange={(value) => setValues((current) => ({ ...current, sourceId: value }))} />
        <Field label="Production batch ID (if applicable)" value={values.batchId} onChange={(value) => setValues((current) => ({ ...current, batchId: value }))} />
      </div>
      <p className="form-help">The backend checks available stock, linked records, QC status and duplicate idempotency keys before posting.</p>
      <footer className="modal-actions"><button type="button" className="button secondary" onClick={onClose} disabled={busy}>Cancel</button><button type="submit" className="button primary" disabled={busy}><Check size={14} />{busy ? 'Posting…' : 'Post movement'}</button></footer>
    </form>
  </Modal>;
}

function TransferEditor({ role, busy, onClose, onSave }: {
  role: string;
  busy: boolean;
  onClose: () => void;
  onSave: (payload: {
    transferNumber: string;
    itemType: 'PRODUCT' | 'RAW_MATERIAL';
    itemId: string;
    fromLocation: string;
    toLocation: string;
    quantity: number;
  }) => void;
}) {
  const [transferNumber, setTransferNumber] = useState('');
  const [itemType, setItemType] = useState<'PRODUCT' | 'RAW_MATERIAL'>('PRODUCT');
  const [itemId, setItemId] = useState('');
  const [fromLocation, setFromLocation] = useState('RAW_PRODUCTION');
  const [toLocation, setToLocation] = useState('FINISHED_GOODS');
  const [quantity, setQuantity] = useState('');
  const [validationError, setValidationError] = useState('');

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (fromLocation.trim() === toLocation.trim()) {
      setValidationError('Source and destination locations must be different.');
      return;
    }
    setValidationError('');
    onSave({
      transferNumber: transferNumber.trim(),
      itemType,
      itemId: itemId.trim(),
      fromLocation: role === 'SUPERVISOR' ? 'RAW_PRODUCTION' : fromLocation.trim(),
      toLocation: role === 'SUPERVISOR' ? 'FINISHED_GOODS' : toLocation.trim(),
      quantity: Number(quantity),
    });
  }

  return <Modal title="Transfer stock" onClose={onClose}>
    <form onSubmit={submit}>
      <div className="form-grid">
        <Field label="Transfer number (optional)" value={transferNumber} onChange={setTransferNumber} placeholder="e.g. TRF-2026-001" />
        <div className="field">
          <label className="required" htmlFor="transfer-item-type">Item type</label>
          <select id="transfer-item-type" value={itemType} onChange={(event) => setItemType(event.target.value as 'PRODUCT' | 'RAW_MATERIAL')}>
            <option value="PRODUCT">Product</option>
            <option value="RAW_MATERIAL">Raw material</option>
          </select>
        </div>
        <Field label="Item record ID" required value={itemId} onChange={setItemId} />
        {role === 'SUPERVISOR'
          ? <>
            <div className="field"><label>From location</label><input value="RAW_PRODUCTION" readOnly /></div>
            <div className="field"><label>To location</label><input value="FINISHED_GOODS" readOnly /></div>
          </>
          : <>
            <Field label="From location" required value={fromLocation} onChange={setFromLocation} />
            <Field label="To location" required value={toLocation} onChange={setToLocation} />
          </>}
        <Field label="Quantity" required type="number" value={quantity} onChange={setQuantity} />
        {validationError && <p className="dialog-error full">{validationError}</p>}
      </div>
      <p className="form-help">This creates the transfer and posts transfer-out and transfer-in entries to the central stock ledger.</p>
      <footer className="modal-actions">
        <button type="button" className="button secondary" onClick={onClose} disabled={busy}>Cancel</button>
        <button type="submit" className="button primary" disabled={busy}><Check size={14} />{busy ? 'Transferring…' : 'Complete transfer'}</button>
      </footer>
    </form>
  </Modal>;
}

function FilesDialog({ moduleName, record, accessToken, onClose }: {
  moduleName: string;
  record: ErpRecord;
  accessToken: string;
  onClose: () => void;
}) {
  const query = useQuery({
    queryKey: ['files', moduleName, record.ID],
    queryFn: ({ signal }) => callErp<{ records: FileMetadata[] }>(accessToken, 'searchFiles', [{ recordModule: moduleName, recordId: record.ID, limit: 50 }], signal),
  });
  return <Modal title={`Files · ${String(record.ID || '')}`} onClose={onClose} wide>
    {query.isPending ? <div className="dialog-state"><LoaderCircle className="spin-icon" size={18} /> Loading authorized file metadata…</div>
      : query.isError ? <div className="dialog-error">{query.error instanceof Error ? query.error.message : 'File metadata could not be loaded.'}</div>
        : !query.data?.records.length ? <div className="table-empty compact-empty"><Paperclip size={22} /><b>No files attached</b><span>Files uploaded for this record will appear here.</span></div>
          : <div className="file-grid">{query.data.records.map((file) => <FileCard key={file.ID} file={file} />)}</div>}
  </Modal>;
}

function FileCard({ file }: { file: FileMetadata }) {
  return <article className="file-card">
    <div className="file-preview">
      {file.Media_Type === 'IMAGE' && file.Preview_URL
        ? <img src={file.Preview_URL} alt={file.File_Name} loading="lazy" referrerPolicy="no-referrer" />
        : file.Media_Type === 'VIDEO' && file.Preview_URL
          ? <iframe src={file.Preview_URL} title={file.File_Name} loading="lazy" allow="autoplay" />
          : <span>{file.Media_Type === 'DOCUMENT' ? <FileText size={26} /> : <FileImage size={26} />}</span>}
    </div>
    <div className="file-info"><b title={file.File_Name}>{file.File_Name}</b><small>{file.MIME_Type} · {file.Purpose || 'Attachment'}{file.Version_Number ? ` · v${file.Version_Number}` : ''}</small>
      <a href={file.Drive_URL} target="_blank" rel="noreferrer">Open in Drive <Download size={13} /></a>
    </div>
  </article>;
}

function RecordView({ record, onClose }: { record: ErpRecord; onClose: () => void }) {
  return <Modal title="Record details" onClose={onClose} wide>
    <dl className="record-details">{Object.entries(record).map(([field, value]) => <div key={field}><dt>{field.replace(/_/g, ' ')}</dt><dd>{formatCell(value)}</dd></div>)}</dl>
  </Modal>;
}

function Modal({ title, children, onClose, wide = false }: { title: string; children: ReactNode; onClose: () => void; wide?: boolean }) {
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
      <header className="modal-head"><div><h2>{title}</h2><p>Server validation and role permissions apply to this operation.</p></div><button className="icon-button" onClick={onClose} aria-label="Close dialog"><X size={16} /></button></header>
      <div className="modal-body">{children}</div>
    </section>
  </div>;
}

function Field({ label, value, onChange, required = false, type = 'text', placeholder }: {
  label: string; value: string; onChange: (value: string) => void; required?: boolean; type?: string; placeholder?: string;
}) {
  return <div className="field"><label className={required ? 'required' : ''}>{label}</label><input type={type} value={value} onChange={(event) => onChange(event.target.value)} required={required} placeholder={placeholder} min={type === 'number' ? 0.01 : undefined} step={type === 'number' ? 'any' : undefined} /></div>;
}

function isBooleanField(field: string) {
  return /^Can_/.test(field) || ['Is_Active', 'Enabled'].includes(field);
}

function isLedgerStockField(moduleName: string, field: string) {
  return field === 'Stock_Qty' && ['Products', 'Product_Variants', 'Raw_Materials'].includes(moduleName);
}

function isNumericField(field: string) {
  return /(qty|quantity|price|amount|total|count|level|number|size|version|stock|adjustment|target|actual|passed|rejected|rate|percent)/i.test(field);
}

function inputType(field: string) {
  if (field === 'Target_Month') return 'month';
  if (/(date)$/i.test(field) || /_Date$/i.test(field)) return 'date';
  if (/(check_in|check_out|time)$/i.test(field)) return 'time';
  return isNumericField(field) ? 'number' : 'text';
}

function isLongField(field: string) {
  return /(description|summary|comment|address|caption|json|message|reason|notes|details)/i.test(field);
}

function isQcPassed(record: ErpRecord) {
  const result = String(record.Result || '').toUpperCase();
  return (result === 'PASS' || result === 'PARTIAL_PASS') && Number(record.Pass_Qty) > 0;
}

function formatCell(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function formatCount(value: number) {
  return Number(value || 0).toLocaleString('en-IN');
}

function csvEscape(value: unknown) {
  const text = String(value ?? '');
  return `"${text.replace(/"/g, '""')}"`;
}

async function invalidateModuleQueries(queryClient: ReturnType<typeof useQueryClient>, moduleName: string) {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ['records', moduleName] }),
    queryClient.invalidateQueries({ queryKey: ['files', moduleName] }),
    queryClient.invalidateQueries({ queryKey: ['dashboard-snapshot'] }),
  ]);
}

function BoxesIcon() {
  return <FilePlus2 size={15} />;
}
