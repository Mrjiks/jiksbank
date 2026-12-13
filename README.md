# JiksBank: private personal finance tracker (iPhone web app)

JiksBank runs entirely on your phone. Your accounts and transactions are encrypted with your passcode
(AES-256-GCM, key derived with PBKDF2-SHA256, 600,000 rounds) and stored only on the device.
The app never sends data anywhere, and its security policy blocks it from contacting any server.

## What's in this folder

| File | Purpose |
|---|---|
| `index.html` | App page, iPhone home-screen settings, security policy |
| `styles.css` | Styles |
| `app.js` | The app |
| `crypto.js` | Encryption (passcode → key, encrypt/decrypt) |
| `csv.js` | Bank CSV reader (auto-detects columns, dates and number formats) |
| `theme.js` | Light / Dark / Match iPhone appearance (applied before the page draws) |
| `scan.js` | QR code / barcode scanner for Add Transaction (camera or photo) |
| `vendor/` | `zxing.min.js`: open-source code reader (ZXing, Apache-2.0), runs offline on the phone |
| `sw.js` | Service worker: makes the app open instantly and work offline |
| `manifest.webmanifest` | App name, icon and colours for installing |
| `icons/` | Home-screen icons |

## 1. Publish on GitHub Pages (one time, about 5 minutes)

You only need a free GitHub account. No command line is required.

1. Sign in at github.com and turn on **two-factor authentication** (Settings → Password and authentication).
   Anyone who controls this account could change the app's code, so this matters.
2. Click **New repository**. Name it e.g. `jiksbank`, set it to **Public**, and click **Create repository**.
   (Free GitHub Pages needs a public repository. Only the app's code is public; your data never goes there.)
3. On the new repository page click **uploading an existing file**, drag in **everything in this folder**
   (including the `icons` folder), and click **Commit changes**.
4. Go to **Settings → Pages**. Under *Build and deployment* choose **Deploy from a branch**,
   branch **main**, folder **/ (root)**, then **Save**.
5. After a minute or two the page shows your address, e.g. `https://YOUR-USERNAME.github.io/jiksbank/`.

## 2. Install on your iPhone

1. Open the address in **Safari** (not Chrome; iOS only installs from Safari).
2. Tap the **Share** button → **Add to Home Screen** → if an **Open as Web App** switch is shown, leave it on → **Add**.
3. Open **JiksBank from the Home Screen icon** and create your passcode there.
   (Safari and the Home Screen app keep separate storage, so set it up in the installed app.)
4. When iOS offers to save the passcode in your Passwords/Keychain, accept it if you want
   Face ID to fill it in next time.

## 3. Import your bank transactions

1. In your bank's app or online banking, export the account's transactions as **CSV**
   (often called *Export*, *Download*, or *Umsätze exportieren*) and save the file to **Files**.
2. In JiksBank tap **Import** → **Choose CSV File**.
3. Check the preview. If something looks wrong, open **Columns & formats** to fix the column or date format.
   Your choices are remembered for that bank's file format.
4. Tap **Import**. Re-importing an overlapping period skips transactions that are already in the app.
5. If you correct a transaction's category, tick *Always use this for …* and future imports learn it.

## Dashboard

In the **Activity** tab, tap **Dashboard** (next to **Ledger**) to see charts of your money. Pick an account and a period (1M, 3M, 6M, 1Y, All), then tap any chart to see the exact numbers. The charts are:

- **Summary tiles:** money in, money out, net, and average spending per day, each compared with the previous period.
- **Cash flow:** money in and out for each month, or for each week in 1M.
- **Balance over time:** your balance through the period.
- **This month vs last month:** spending added up day by day, so you can see whether you are ahead or behind.
- **Spending by category**
- **Top shops and payees**
- **Spending by weekday**

Under **Chart categories** you can pick one or more categories (for example Groceries + Dining) to chart only those. Tap **All** or **Show all** to go back. Transfers between your own accounts are left out of income and spending.

### PayPal and re-importing

**PayPal:** in PayPal, go to Activity → Statements → Activity download (CSV) and import the file like a bank CSV. JiksBank recognises it and keeps only the real payments, refunds and money received. It leaves out PayPal's internal rows (bank or card top-ups, currency conversions, withdrawals), so nothing is counted twice. Foreign-currency payments use the euro amount you were charged.

Payments are sorted into categories automatically: Shopping (e.g. Vinted, Temu, Amazon), Education (e.g. Udemy), Friends & Family (money sent to or received from people), phone top-ups under Utilities, and app subscriptions. Repayments of PayPal Pay Later count as Transfer, because the purchase itself was already counted.

**Re-importing:** when a file covers dates you imported before, you choose what happens:
- **Keep them and add only new transactions** (the default).
- **Replace them with this file:** earlier imports into that account for those dates are swapped for the newer file. Transactions you added by hand stay, and categories you changed are carried over.

## 4. Scan invoices and receipts

In **Add Tx**, tap **Scan QR / barcode** (camera) or **From photo** (a picture or screenshot).

- **GiroCode** (the QR on German/EU invoices): fills in payee, amount and reference.
- **Receipt QR** (on most German shop receipts): fills in the total, date and time. Add the shop name.
- **Paste receipt text** (best for normal shop receipts): photograph the receipt, open it in Photos, touch and hold the text → **Select All** → **Copy**, then tap **Paste receipt text**. It fills in the shop, total, date and payment type.
- **Register barcodes** and other codes: the code is put in the note. Enter the amount yourself, since these codes don't contain it.

Check the details and tap Record. The camera picture is read on the phone and never saved.

## 5. Keep your data safe

- **Back up regularly:** Settings → **Export Encrypted Backup** → *Save to Files* (or iCloud Drive).
  Backups are encrypted with the passcode you had when you made them.
- **There is no passcode reset.** If you forget it, the data cannot be recovered. Restore a backup instead.
- **Deleting the Home Screen icon deletes the app's data.** Make a backup first.
- The app locks itself after you leave it (1 minute by default; change this in Settings) and after 5 minutes idle.
- Only the **last 4 digits** of cards are stored. Never enter full card numbers, CVVs or online-banking logins.

## 6. Publishing an update

1. Change the files.
2. In `sw.js`, raise `CACHE_VERSION` (e.g. `jiksbank-v13.0.0` → `jiksbank-v13.0.1`). Without this, phones keep the old version.
3. Upload the changed files to the repository again (**Add file → Upload files**).
4. Open the app on the iPhone. A **"new version is ready"** bar appears; tap **Reload**.

## Test on your computer

From this folder run `python -m http.server 8765`, then open http://localhost:8765.
Encryption only works on `https://` or `localhost`, so opening `index.html` directly from disk will not work.
