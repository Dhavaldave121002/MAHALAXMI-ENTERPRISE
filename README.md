# Mahalaxmi Enterprise ERP

The project has two parts:

- `frontend/`: responsive React + Vite ERP dashboard, deployed to Vercel.
- Root Apps Script files: Google Sheets/Drive backend, authentication, role permissions, audit history, and inventory-ledger operations.

All ERP users and business records are managed through the shared `MAHALAXMI_ERP_DATABASE` Google Sheets file and Apps Script. Firebase is not used. Passwords are never stored in plaintext or exposed through the normal ERP record API.

## Live status

The source is ready for owner configuration, but this workspace has not been authorized or deployed. No Apps Script deployment URL, proxy secret, master spreadsheet, Drive folder, or marketplace API credentials were provided. Real Google Sheets/Drive connection status remains **Pending Configuration** until the owner sets up and tests those services.

## Vercel frontend

Create a Vercel project with the project root set to `frontend`.

Build settings:

- Framework: Vite
- Build command: `npm run build`
- Output directory: `dist`
- Node.js: 20.19+ (Node 22+ recommended)

Set these Vercel environment variables for Development, Preview, and Production as appropriate:

| Variable | Scope | Purpose |
| --- | --- | --- |
| `GAS_API_URL` | Server only | Actual deployed Apps Script web-app URL ending in `/exec`. |
| `ERP_PROXY_TOKEN` | Server only | Strong random secret shared with Apps Script Script Properties; never send it to the browser. |

Use the supplied Mahalaxmi Enterprise logo at `frontend/public/mahalaxmi-logo.jpeg`. It is used in the login screen, ERP header, and browser tab icon.

### Admin and staff accounts

1. Complete Apps Script and spreadsheet initialization below.
2. Add the administrator's email to Apps Script `ADMIN_EMAILS`.
3. Run `setErpUserPassword('admin@company.com', 'a-long-unique-password')` in the Apps Script editor while signed in as an allowlisted administrator. Use a unique password with at least 12 characters.
4. Create active roles and permissions in the shared `Roles` and `Permissions` tabs.
5. In the Admin dashboard, open **Users → Create user**, choose an active role, and set a temporary password. This creates the `Users` record and authentication credentials together. The equivalent Apps Script function is `createErpUser(email, roleId, employeeRecordId, temporaryPassword)`; pass an empty string for `employeeRecordId` if that employee link is not available yet.
6. Give employees the ERP URL and temporary password through a private channel. Passwords cannot be retrieved from the database.

`setupDatabaseSheets()` adds an active **Back Office** role if it is missing. In the Admin dashboard, open **Users → Create user** and assign the employee to that role with an admin-set login email and temporary password. The account sees only Production & QC, Inventory & Warehouse, and Purchase & Suppliers; stock balances remain read-only and inventory transactions use the stock ledger. Back Office permissions are restricted to these modules even if broader permissions are added.

For a password reset, an administrator runs `setErpUserPassword(email, newPassword)`. This invalidates the user's existing sessions. The sign-in page tells staff to contact their ERP administrator; there is no public account registration or password-reset email workflow.

The `Auth_Users` and `Auth_Sessions` tabs are created hidden and are not part of generic record CRUD. Password verification uses a per-user random salt and a server-only `ERP_PASSWORD_PEPPER`; refresh tokens are stored as hashes. Login attempts are temporarily locked after repeated failures. Spreadsheet owners/admins remain able to inspect hidden tabs, so direct spreadsheet access must be limited to trusted administrators.

### Vercel performance and local commands

From `frontend/`:

```powershell
npm install
npm run typecheck
npm test
npm run build
```

For local API-function testing use the Vercel CLI (`vercel dev`) with the server environment variables above. `vite dev` or `vite preview` serves the React page but does not execute Vercel serverless API functions.

- The first page is a static Vite build; ERP records and product images are not bundled into it.
- Product images can be selected during product creation; the product saves first, then its image is attached and appears on catalog cards, searchable product pickers, stock movements, and cutting reports when available.
- Sales and E-commerce roles receive read-only catalog cards with product images; this does not grant product-record edit access or expose inventory counts.
- The role bootstrap and dashboard summary load in parallel after login.
- Lists are paginated (25 records per page), server reads are bounded, and search is debounced.
- Fresh queries are reused for 20 seconds; detailed module operations load in a separate JavaScript chunk.
- Layouts stack on mobile without horizontal carousels.
- Requests show errors/timeouts instead of an indefinite loading state.
- Images of any source size are resized/compressed in the browser to fit the 2.5 MB Vercel transfer limit before being saved to Drive; other files over that transfer limit must be reduced manually.
- Product and category image previews use the authenticated ERP API so private Drive images render in dashboards, catalog cards, selectors, reports, and attachment cards.

## Apps Script backend setup

Create a standalone Apps Script project in the owner's Google account and add the root `.gs` files plus `appsscript.json`. Use `clasp` only after connecting it to the correct owner account and project.

In Apps Script **Project Settings → Script properties**, configure:

- `ERP_PROXY_TOKEN`: exactly the same long random secret as Vercel's server-only `ERP_PROXY_TOKEN`.
- `ERP_SESSION_SECRET`: a separate random secret of at least 32 characters used only to sign ERP access sessions.
- `ERP_PASSWORD_PEPPER`: another separate random secret of at least 32 characters used only for password verification.
- `ADMIN_EMAILS`: comma-separated email addresses of administrators.
- `ROLE_PERMISSIONS_JSON`: optional per-role fallback grants before the `Users`, `Roles`, and `Permissions` tables are configured.
- `SUPERVISOR_EMAILS`, `EMPLOYEE_EMAILS`: optional bootstrap role allowlists.
- `FOLDER_ACCESS_JSON`: optional explicit Drive-folder grants. Do not make confidential folders public.

Generate and store the secrets directly in Apps Script and Vercel. Do not put secret values in source code, Google Sheets, or chat.

Run the idempotent setup functions as an authorized administrator:

1. `setupMainDriveFolder()`
2. `setupDriveSubfolders()`
3. `setupMasterSpreadsheet()`
4. `setupDatabaseSheets()` (also creates the hidden auth tabs)
5. Add active role and permission records, then provision accounts using the functions above.
6. `setupFolderPermissions()`
7. `setupDatabaseTriggers()`

Setup adds missing folders, tabs, and headers without clearing existing records. Review current explicit Drive shares before enforcing permissions. Only administrators should have direct spreadsheet access because Sheets cannot hide sensitive tabs from spreadsheet viewers.

### Sales orders and monthly targets

Assign the role **E-commerce Executive** to enable create, view, and edit access for D2C and marketplace orders only. Each order is attributed to its creator for achievement tracking. The executive sees only their own monthly target; administrators can review all targets.

Administrators manage targets in **Sales & CRM → Sales Targets**. Add one record per sales user's email and month (`YYYY-MM`), with a positive whole-number order target. The dashboard compares that target with the user's D2C, marketplace, and B2B orders entered during the month. Run `setupDatabaseSheets()` after deploying the updated Apps Script to create the `Sales_Targets` tab.

### Deploy the Apps Script API

1. Authorize required Google Drive/Sheets scopes as the owner.
2. In Apps Script, open **Deploy → Manage deployments**, edit the existing Web App deployment, select **New version**, and deploy it. The deployed version must include the latest `WebApp.gs`, `Operations.gs`, `Security.gs`, and `DriveStorage.gs`; image previews are served through this authenticated API so Drive files can remain private. Saving editor files alone does not update the live API.
3. Copy the actual `/exec` URL to Vercel's `GAS_API_URL`.
4. Configure `ERP_PROXY_TOKEN` in both Apps Script and Vercel. Configure `ERP_SESSION_SECRET` and `ERP_PASSWORD_PEPPER` only in Apps Script.
5. Deploy the frontend and create the initial Admin account as described above.

The owner must choose an Apps Script web-app access setting reachable by the Vercel server function. If a redeployment creates a new `/exec` URL, update `GAS_API_URL` in Vercel and redeploy the frontend. For local development, restart Vite after changing `frontend/.env.local`. Keep proxy secrets server-only and rotate them if exposed. Apps Script validates signed access sessions and resolves the user's active ERP role on each request; a forwarded email alone never grants access.

## Data, uploads, and permissions

- One `MAHALAXMI_ERP_DATABASE` spreadsheet stores the shared ERP records, user roles, auth sessions, and audit history.
- One `MAHALAXMI_ERP_STORAGE` folder contains the numbered Drive folders defined in `Config.gs`.
- `Inventory_Transactions` is the append-only stock ledger; `Inventory` stores derived location balances. Product cards use those ledger-backed balances.
- QC-pass releases, receipts, sales reservations/dispatch, returns, and transfers are validated server-side; stock movements require unique idempotency keys.
- Generic record create and update permissions are checked separately; stock cannot be edited by bypassing the ledger.
- Every record write uses server-generated IDs, timestamps, employee identity, validation, duplicate checks, and audit history.
- Production entries capture an operator, exact product, date, start/end time, quantity, operation, and optional work details. Production plans are optional for these time-wise work logs. After deploying `Config.gs`, an administrator must run `setupDatabaseSheets()` once to append the new production-entry columns.
- New Products records receive an ERP-owned internal SKU automatically on save; platform-specific titles and SKUs stay separate in `Product_Listings.Listing_Title` and `Product_Listings.Platform_SKU`. Inventory records link to the master product by `Product_ID`. After deploying this Apps Script version, the first Product Listings save that includes a title appends its missing sheet column automatically; an administrator can also run `setupDatabaseSheets()` to apply schema updates manually.
- Design uploads receive versions and preserve supersession metadata.
- Files are private by default. Users need both ERP module permission and actual Drive access to preview private files.
- Product labels use existing `Product_Listings`: the dashboard generates one printable Code 128 PDF per listing with the ERP SKU, and users with listing-upload permission can attach an official PDF (up to 2.5 MB). Supervisors can view and download only these label records/PDFs; they do not receive general Product or Product Listings access. Generated labels are not marketplace shipping/FNSKU labels, and no marketplace API is called.
- No marketplace API integration or official logo assets are claimed until owner credentials/assets are supplied and their use is verified.

## API actions

`frontend/api/auth.js` proxies sign-in, session refresh, logout, and setup checks to Apps Script. `frontend/api/erp.js` accepts an allowlist of ERP operations and forwards the short-lived access token; Apps Script verifies its HMAC signature, active session, and current role before doing any work. User provisioning is available only through this authenticated API, and Apps Script requires the caller to have the Admin role.

The ERP proxy supports status/bootstrap, dashboard summaries, cutting reports, image-enabled product selectors, paginated list/search/read, record create/update, Admin-only user provisioning, file upload/search/preview, label-only product listing and PDF download, stock movements, and QC stock release. Deploy matching latest versions of the Apps Script Web App and Vercel frontend/API; an `Unsupported ERP API action` response means one of those deployments is out of date. Run `setupDatabaseSheets()` after deployment to add any new ERP tabs. Spreadsheet, Drive, and other administrative setup functions remain editor-only and are not exposed through the public Vercel API.
# Mahalaxmi_Enterprise_ERP
# MAHALAXMI-ENTERPRISE
