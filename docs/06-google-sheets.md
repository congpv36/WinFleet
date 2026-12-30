# Google Sheets data sources

The Master reads the customer's settings plan from a Google Sheet. Agents never read the sheet.

## Scope of step 1

Paste a link, check the connection, pick a tab, preview the raw table, sync by hand. Parsing the settings, approval and sending them to agents are later steps.

## One-time setup

1. Open https://console.cloud.google.com and create a project (for example `winfleet`).
2. In **APIs & Services > Library**, find **Google Sheets API** and click **Enable**.
3. In **IAM & Admin > Service Accounts**, create a service account. It needs no project role.
4. Open the account, then **Keys > Add key > Create new key > JSON**. A file is downloaded.
5. On the **Data sources** page, click **Upload key file** and pick that file.
6. Copy the service account email, and share the sheet with it as **Viewer**.

The Master checks the key with Google before saving it to `data/google-service-account.json`, so a bad file never replaces a working key. **Replace key** changes it later; if the email changes, every sheet must be shared again. The file can also be copied there by hand. No restart is needed. Upload the key only on the Master machine itself or over HTTPS. If the customer's organization blocks sharing with outside accounts, this method does not work and file upload is the fallback. If the Google organization blocks service account keys, step 4 fails and its administrator has to allow it.

## How it works

- Code: `apps/master/src/modules/sources/`, page: `SourcesPage.jsx`, permission: `sources.manage` (administrators only, because a sheet can contain account details).
- Official library `@googleapis/sheets` with a service account and the `spreadsheets.readonly` scope. Links are only accepted from `docs.google.com`; the Master extracts the file ID and never requests the pasted URL.
- A source is identified by file ID and tab ID, so renaming the tab is safe.
- The `data_sources` table keeps the last copy that was read. If a sync fails, that copy stays and the page shows the error.
- Limits: 20 sources, 500 rows and 100 columns with data per tab.
- The key file is a secret: it stays in `data/`, is ignored by Git, and is never returned by the API or logged. To revoke access, delete the key in Google Cloud or stop sharing the sheet.
- Tests use a fake Google (`test/helpers/google.js`) through the `googleFetch` option.
