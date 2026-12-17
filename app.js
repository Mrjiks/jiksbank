    (function () {
      'use strict';

      // =========================================================================
      // 1. CONSTANTS, CURRENCY FX & PAYMENT SYSTEMS REGISTRY
      // =========================================================================
      var APP_VERSION = 13;
      var APP_BUILD = '13.11.0'; // keep in step with CACHE_VERSION in sw.js

      // Each helper file reports its build. If one on the server is older than this app.js
      // needs (e.g. it was not uploaded), the app says which file to upload instead of misbehaving.
      var FILE_MIN_BUILDS = [
        { file: 'csv.js', global: 'JBCsv', min: '13.8.1', what: 'bank and PayPal CSV import' },
        { file: 'scan.js', global: 'JBScan', min: '13.8.1', what: 'QR / barcode scanning' },
        { file: 'theme.js', global: 'JBTheme', min: '13.8.1', what: 'light / dark appearance' }
      ];

      function compareBuild(a, b) {
        var pa = String(a || '0').split('.'), pb = String(b || '0').split('.');
        for (var i = 0; i < 3; i++) {
          var d = (Number(pa[i]) || 0) - (Number(pb[i]) || 0);
          if (d) return d;
        }
        return 0;
      }

      /** Files that are missing or older than this version of app.js needs. */
      function outdatedFiles() {
        return FILE_MIN_BUILDS.filter(function (f) {
          var mod = window[f.global];
          return !mod || compareBuild(mod.build, f.min) < 0;
        });
      }

      function outdatedFilesNotice() {
        var list = outdatedFiles();
        if (!list.length) return '';
        return '<div class="file-outdated">&#9888;&#65039; <b>Part of the app is out of date</b>, so ' +
          list.map(function (f) { return escapeHtml(f.what); }).join(' and ') + ' may not work correctly. ' +
          'Upload <b>' + list.map(function (f) { return escapeHtml(f.file); }).join(', ') + '</b> (and sw.js) from the JiksBankPWA folder to GitHub, then reopen the app.</div>';
      }

      // Legacy (unencrypted) prototype storage: only read once to migrate, then wiped.
      var LEGACY_KEYS = ['jiksbank_v12', 'jiksbank_v11', 'jiksbank_v10', 'jiksbank_v9', 'jiksbank_v8', 'jiksbank_v7', 'jiksbank_v6', 'jiksbank_v5', 'novabank_v4'];
      var LEGACY_IDB_NAME = 'JiksBankDB_v12';

      // Encrypted vault storage (IndexedDB primary, localStorage mirror). Only ciphertext is ever written.
      var VAULT_IDB_NAME = 'JiksBankVault';
      var VAULT_IDB_STORE = 'vault';
      var VAULT_RECORD_KEY = 'main';
      var VAULT_LS_KEY = 'jiksbank_vault_v1';
      var LOCKOUT_LS_KEY = 'jiksbank_lockout';
      var MIN_PASSCODE_LENGTH = 6;

      var MODAL_IDS = [
        'deposit-modal',
        'add-card-modal',
        'link-wallet-modal',
        'open-account-modal',
        'account-detail-modal',
        'sim-tx-modal',
        'settings-modal',
        'export-tx-modal',
        'csv-import-modal'
      ];

      var FX_TO_USD = {
        USD: 1.0,
        EUR: 1.09,
        GBP: 1.27
      };

      var CURRENCY_SYMBOL = {
        USD: '$',
        EUR: '€',
        GBP: '£'
      };

      var ACCOUNT_THEMES = [
        'linear-gradient(135deg, #1d4ed8, #0ea5e9)',
        'linear-gradient(135deg, #059669, #0d9488)',
        'linear-gradient(135deg, #0f172a, #334155)',
        'linear-gradient(135deg, #4338ca, #7c3aed)'
      ];

      var PAYMENT_SYSTEMS = {
        wero: {
          id: 'wero',
          name: 'Wero',
          code: 'W',
          color: '#0066ff',
          softBg: '#eff6ff',
          softText: '#1d4ed8',
          speed: 'Instant • Zero Fee',
          fieldLabel: 'Wero Email or Mobile (+49...)',
          placeholder: 'e.g., lukas@wero.de or +49 170 5550192',
          sampleHandle: 'jiks.mercer@wero.eu',
          contacts: [
            { name: 'Lukas Weber', handle: 'lukas@wero.de' },
            { name: 'Maya Lin', handle: '+49 171 8829401' }
          ]
        },
        paypal: {
          id: 'paypal',
          name: 'PayPal',
          code: 'PP',
          color: '#003087',
          softBg: '#eef2ff',
          softText: '#1e3a8a',
          speed: 'Instant Wallet',
          fieldLabel: 'PayPal Email or @Handle',
          placeholder: 'e.g., clare.bennett@email.com',
          sampleHandle: 'jiks.mercer@email.com',
          contacts: [
            { name: 'Clare Bennett', handle: 'clare.bennett@email.com' },
            { name: 'Jonas Meyer', handle: '@jonasmeyer' }
          ]
        },
        applepay: {
          id: 'applepay',
          name: 'Apple Pay',
          code: 'AP',
          color: '#0f172a',
          softBg: '#f1f5f9',
          softText: '#0f172a',
          speed: 'Instant Express',
          fieldLabel: 'Apple ID or Express Pass',
          placeholder: 'e.g., hannah.k@icloud.com',
          sampleHandle: 'jiks@icloud.com',
          contacts: [
            { name: 'Hannah Koch', handle: 'hannah.k@icloud.com' },
            { name: 'Leo Becker', handle: '+49 172 3019940' }
          ]
        },
        googlepay: {
          id: 'googlepay',
          name: 'Google Pay',
          code: 'GP',
          color: '#1a73e8',
          softBg: '#eff6ff',
          softText: '#1e40af',
          speed: 'Instant Mobile',
          fieldLabel: 'Google Account Email or Phone',
          placeholder: 'e.g., sam.ortiz@gmail.com',
          sampleHandle: 'jiks.mercer@gmail.com',
          contacts: [
            { name: 'Sam Ortiz', handle: 'sam.ortiz@gmail.com' },
            { name: 'Nina Patel', handle: 'nina.patel@gmail.com' }
          ]
        },
        revolut: {
          id: 'revolut',
          name: 'Revolut',
          code: 'R',
          color: '#1e293b',
          softBg: '#f1f5f9',
          softText: '#0f172a',
          speed: 'Instant Revtag',
          fieldLabel: 'Revolut @Revtag',
          placeholder: 'e.g., @sophiafischer',
          sampleHandle: '@jiksmercer',
          contacts: [
            { name: 'Sophia Fischer', handle: '@sophiafischer' },
            { name: 'Liam Brooks', handle: '@liambrooks' }
          ]
        },
        wise: {
          id: 'wise',
          name: 'Wise',
          code: 'W⚡',
          color: '#047857',
          softBg: '#ecfdf5',
          softText: '#065f46',
          speed: 'Fast Multi-FX',
          fieldLabel: 'Wise Email or @Wisetag',
          placeholder: 'e.g., @mateosilva',
          sampleHandle: '@jikswise',
          contacts: [
            { name: 'Mateo Silva', handle: '@mateosilva' },
            { name: 'Elena Novak', handle: 'elena.novak@wise.demo' }
          ]
        },
        venmo: {
          id: 'venmo',
          name: 'Venmo',
          code: 'V',
          color: '#0284c7',
          softBg: '#f0f9ff',
          softText: '#0369a1',
          speed: 'Instant P2P',
          fieldLabel: 'Venmo @Username',
          placeholder: 'e.g., @jordan-taylor',
          sampleHandle: '@jiks-mercer',
          contacts: [
            { name: 'Jordan Taylor', handle: '@jordan-taylor' },
            { name: 'Chloe Kim', handle: '@chloe-kim' }
          ]
        },
        cashapp: {
          id: 'cashapp',
          name: 'Cash App',
          code: '$',
          color: '#059669',
          softBg: '#ecfdf5',
          softText: '#047857',
          speed: 'Instant $Cashtag',
          fieldLabel: 'Cash App $Cashtag',
          placeholder: 'e.g., $marcusreed',
          sampleHandle: '$jiksmercer',
          contacts: [
            { name: 'Marcus Reed', handle: '$marcusreed' },
            { name: 'Zoe Vance', handle: '$zoevance' }
          ]
        }
      };

      var PAYMENT_SYSTEM_LIST = Object.keys(PAYMENT_SYSTEMS).map(function (k) {
        return PAYMENT_SYSTEMS[k];
      });

      var CATEGORY_STYLES = {
        Groceries: { icon: '🛒', bg: '#ecfdf5', text: '#065f46', bar: '#059669' },
        Rent: { icon: '🏠', bg: '#eff6ff', text: '#1e40af', bar: '#1d4ed8' },
        Utilities: { icon: '⚡', bg: '#fef3c7', text: '#92400e', bar: '#d97706' },
        Dining: { icon: '🍽️', bg: '#fff7ed', text: '#9a3412', bar: '#ea580c' },
        Transit: { icon: '🚇', bg: '#f0f9ff', text: '#075985', bar: '#0ea5e9' },
        Subscriptions: { icon: '🎬', bg: '#f5f3ff', text: '#5b21b6', bar: '#7c3aed' },
        Salary: { icon: '💼', bg: '#dcfce7', text: '#166534', bar: '#16a34a' },
        Freelance: { icon: '🎨', bg: '#e0f2fe', text: '#0369a1', bar: '#0284c7' },
        Refund: { icon: '↩️', bg: '#ecfdf5', text: '#047857', bar: '#10b981' },
        Cashback: { icon: '✨', bg: '#fef9c3', text: '#854d0e', bar: '#ca8a04' },
        Shopping: { icon: '🛍️', bg: '#fdf2f8', text: '#9d174d', bar: '#db2777' },
        Education: { icon: '🎓', bg: '#eef2ff', text: '#3730a3', bar: '#4f46e5' },
        'Friends & Family': { icon: '👥', bg: '#f0fdfa', text: '#115e59', bar: '#0d9488' },
        General: { icon: '🗂️', bg: '#f1f5f9', text: '#334155', bar: '#64748b' },
        Deposit: { icon: '🏦', bg: '#ecfdf5', text: '#065f46', bar: '#059669' },
        Transfer: { icon: '💸', bg: '#eff6ff', text: '#1d4ed8', bar: '#1d4ed8' }
      };

      var CARD_SWATCHES = [
        { name: 'Royal Blue', hex: '#1d4ed8' },
        { name: 'Slate Dark', hex: '#0f172a' },
        { name: 'Emerald', hex: '#059669' },
        { name: 'Sky', hex: '#0284c7' },
        { name: 'Indigo', hex: '#4338ca' }
      ];

      function createDefaultCategories() {
        return [
          {
            id: 'cat_groceries',
            label: 'Groceries',
            type: 'debit',
            defaultMerchant: 'Groceries • Whole Harvest',
            defaultAmount: 76.40,
            icon: '🛒'
          },
          {
            id: 'cat_rent',
            label: 'Rent',
            type: 'debit',
            defaultMerchant: 'Monthly Rent • Oakwood Living',
            defaultAmount: 1350.00,
            icon: '🏠'
          },
          {
            id: 'cat_utilities',
            label: 'Utilities',
            type: 'debit',
            defaultMerchant: 'Electric & Water • City Grid',
            defaultAmount: 98.20,
            icon: '⚡'
          },
          {
            id: 'cat_dining',
            label: 'Dining',
            type: 'debit',
            defaultMerchant: 'Coffee & Lunch • Bistro Corner',
            defaultAmount: 18.50,
            icon: '🍽️'
          },
          {
            id: 'cat_transit',
            label: 'Transit',
            type: 'debit',
            defaultMerchant: 'Metro Pass • Transit Authority',
            defaultAmount: 54.00,
            icon: '🚇'
          },
          {
            id: 'cat_subscriptions',
            label: 'Subscriptions',
            type: 'debit',
            defaultMerchant: 'Cloud & Music • Bundle',
            defaultAmount: 21.99,
            icon: '🎬'
          },
          {
            id: 'cat_salary',
            label: 'Salary',
            type: 'credit',
            defaultMerchant: 'Monthly Salary • Acme Corp',
            defaultAmount: 2950.00,
            icon: '💼'
          },
          {
            id: 'cat_freelance',
            label: 'Freelance',
            type: 'credit',
            defaultMerchant: 'Design Gig • Client Payout',
            defaultAmount: 520.00,
            icon: '🎨'
          },
          {
            id: 'cat_refund',
            label: 'Refund',
            type: 'credit',
            defaultMerchant: 'Order Refund • Retail Return',
            defaultAmount: 42.00,
            icon: '↩️'
          },
          {
            id: 'cat_cashback',
            label: 'Cashback',
            type: 'credit',
            defaultMerchant: 'Card Cashback • JiksBank Rewards',
            defaultAmount: 16.80,
            icon: '✨'
          }
        ].concat(createCategoriesAddedV2());
      }

      /** Categories added in 13.7 (also added once to existing vaults on load). */
      function createCategoriesAddedV2() {
        return [
          { id: 'cat_shopping', label: 'Shopping', type: 'debit', defaultMerchant: 'Online order • Shop', defaultAmount: 35.00, icon: '🛍️' },
          { id: 'cat_education', label: 'Education', type: 'debit', defaultMerchant: 'Online course', defaultAmount: 14.99, icon: '🎓' },
          { id: 'cat_friends', label: 'Friends & Family', type: 'debit', defaultMerchant: 'Money sent to a person', defaultAmount: 50.00, icon: '👥' }
        ];
      }

      // =========================================================================
      // 2. DEFAULT STATE, LOCALSTORAGE & INDEXEDDB PERSISTENCE
      // =========================================================================
      function createDefaultExternalCards() {
        return [
          {
            id: 'ext_chase_4418',
            holder: 'Jiks Mercer',
            nickname: 'Chase Visa Debit',
            network: 'VISA',
            last4: '4418',
            expiry: '08/28',
            color: '#1d4ed8'
          },
          {
            id: 'ext_revolut_9021',
            holder: 'Jiks Mercer',
            nickname: 'Revolut Mastercard',
            network: 'Mastercard',
            last4: '9021',
            expiry: '11/27',
            color: '#0f172a'
          }
        ];
      }

      function createDefaultConnectedWallets() {
        return [
          {
            id: 'cw_wero',
            providerId: 'wero',
            handle: 'jiks.mercer@wero.eu',
            note: 'Instant • Zero Fee',
            connected: true
          },
          {
            id: 'cw_paypal',
            providerId: 'paypal',
            handle: 'jiks.mercer@email.com',
            note: 'Instant Wallet',
            connected: true
          },
          {
            id: 'cw_applepay',
            providerId: 'applepay',
            handle: 'jiks@icloud.com',
            note: 'Instant Express',
            connected: true
          },
          {
            id: 'cw_revolut',
            providerId: 'revolut',
            handle: '@jiksmercer',
            note: 'Instant Revtag',
            connected: true
          }
        ];
      }

      function createDefaultState() {
        return {
          version: APP_VERSION,
          isDemo: true,
          baseCurrency: 'USD',
          autoLockMs: 60000,
          categoryRules: [],
          importProfiles: {},
          activeTab: 'home',
          hideBalances: false,
          holderName: '',
          transferMode: 'internal',
          selectedExternalCardId: 'ext_chase_4418',
          externalCards: createDefaultExternalCards(),
          connectedWallets: createDefaultConnectedWallets(),
          categories: createDefaultCategories(),
          accounts: [
            {
              id: 'acc_main_checking',
              name: 'Main Checking',
              type: 'Checking',
              currency: 'USD',
              balance: 4820.50,
              accountNumber: 'JB-8841-2091',
              routing: '021000021',
              apy: '0.25% APY',
              frozen: false,
              theme: ACCOUNT_THEMES[0]
            },
            {
              id: 'acc_hy_savings',
              name: 'High-Yield Savings',
              type: 'Savings Vault',
              currency: 'USD',
              balance: 12450.00,
              accountNumber: 'JB-8841-7730',
              routing: '021000021',
              apy: '4.35%',
              frozen: false,
              theme: ACCOUNT_THEMES[1]
            },
            {
              id: 'acc_eur_wallet',
              name: 'Euro Travel Wallet',
              type: 'Multi-Currency Wallet',
              currency: 'EUR',
              balance: 2140.75,
              iban: 'DE89500500000012345678',
              bic: 'JIKSDEFFXXX',
              apy: '2.15% AER',
              frozen: false,
              theme: ACCOUNT_THEMES[2]
            },
            {
              id: 'acc_gbp_vault',
              name: 'British Pound Vault',
              type: 'Multi-Currency Wallet',
              currency: 'GBP',
              balance: 1390.20,
              iban: 'GB29JIKS00991234567890',
              bic: 'JIKSGB2LXXX',
              apy: '3.40% AER',
              frozen: false,
              theme: ACCOUNT_THEMES[3]
            }
          ],
          virtualCard: {
            holder: 'JIKS MERCER',
            network: 'VISA Debit',
            masked: '4532 •••• •••• 8841',
            expiry: '09/29',
            dailyLimit: 1500,
            spentToday: 148.90,
            frozen: false,
            flipped: false,
            accountId: 'acc_main_checking'
          },
          transactions: [
            {
              id: 'tx_v11_1',
              accountId: 'acc_main_checking',
              title: 'Monthly Salary • Acme Corp',
              subtitle: 'Payroll Direct Deposit',
              category: 'Salary',
              status: 'Completed',
              amount: 2950.00,
              currency: 'USD',
              date: 'Dec 12, 2026',
              time: '08:30 AM',
              note: 'Simulated payroll credit'
            },
            {
              id: 'tx_v11_2',
              accountId: 'acc_main_checking',
              title: 'Groceries • Whole Harvest',
              subtitle: 'Supermarket Purchase',
              category: 'Groceries',
              status: 'Completed',
              amount: -76.40,
              currency: 'USD',
              date: 'Dec 11, 2026',
              time: '05:18 PM',
              note: 'Weekly fresh groceries'
            },
            {
              id: 'tx_v11_3',
              accountId: 'acc_eur_wallet',
              title: 'Wero Top-Up (jiks.mercer@wero.eu)',
              subtitle: 'Instant Wero Wallet Credit',
              category: 'Deposit',
              status: 'Completed',
              amount: 240.00,
              currency: 'EUR',
              date: 'Dec 10, 2026',
              time: '02:10 PM',
              note: 'Instant EU wallet top-up'
            },
            {
              id: 'tx_v11_4',
              accountId: 'acc_hy_savings',
              title: 'Card Cashback • JiksBank Rewards',
              subtitle: 'Monthly Rewards Payout',
              category: 'Cashback',
              status: 'Completed',
              amount: 18.50,
              currency: 'USD',
              date: 'Dec 09, 2026',
              time: '11:05 AM',
              note: 'Rewards cashback payout'
            },
            {
              id: 'tx_v11_5',
              accountId: 'acc_gbp_vault',
              title: 'Electric & Water • City Grid',
              subtitle: 'Household Utility Bill',
              category: 'Utilities',
              status: 'Completed',
              amount: -74.50,
              currency: 'GBP',
              date: 'Dec 06, 2026',
              time: '09:45 AM',
              note: 'Household utilities'
            },
            {
              id: 'tx_v11_6',
              accountId: 'acc_main_checking',
              title: 'Metro Pass • Transit Authority',
              subtitle: 'City Commuter Pass',
              category: 'Transit',
              status: 'Completed',
              amount: -54.00,
              currency: 'USD',
              date: 'Dec 04, 2026',
              time: '07:50 AM',
              note: 'Monthly transit pass'
            }
          ],
          filters: {
            search: '',
            accountId: 'ALL',
            category: 'ALL',
            txType: 'ALL'
          },
          selectedTxIds: []
        };
      }

      /** A clean start for tracking real accounts: one account, no sample data, no fake cards or wallets. */
      function createEmptyState(accountName, currency, openingBalance) {
        var st = createDefaultState();
        var curr = (currency === 'EUR' || currency === 'GBP' || currency === 'USD') ? currency : 'EUR';
        var bal = Number(openingBalance);
        st.isDemo = false;
        st.baseCurrency = curr;
        st.accounts = [{
          id: 'acc_' + Date.now(),
          name: String(accountName || '').trim() || 'Main Account',
          type: 'Checking',
          currency: curr,
          balance: isFinite(bal) ? Math.round(bal * 100) / 100 : 0,
          accountNumber: '',
          apy: '—',
          frozen: false,
          theme: ACCOUNT_THEMES[0]
        }];
        st.transactions = [];
        st.externalCards = [];
        st.connectedWallets = [];
        st.selectedExternalCardId = '';
        st.transferMode = 'external';
        st.virtualCard.accountId = st.accounts[0].id;
        st.virtualCard.spentToday = 0;
        st.virtualCard.holder = 'MY CARD';
        st.virtualCard.masked = '•••• •••• •••• ••••';
        return st;
      }

      var ui = {
        activityView: 'ledger',
        dashPeriod: '6M',
        dashCats: [],
        simAccountId: 'acc_main_checking',
        simDirection: 'debit',
        simCategory: 'Groceries',
        simMerchant: 'Groceries • Whole Harvest',
        simAmount: '76.40',
        simNote: 'Weekly fresh groceries',
        simDate: '',
        simTime: '',
        scanInfo: null,
        simNewCatLabel: '',
        simNewCatType: 'debit',
        simNewCatIcon: '🏷️',
        simNewCatMerchant: '',
        simNewCatAmount: '',

        depositMethod: 'bank',
        depositAccountId: 'acc_main_checking',
        depositAmount: '',
        depositCustomBank: false,
        checkFront: false,
        checkBack: false,
        depositProviderId: 'wero',
        depositOneTimeHandle: '',

        transferProviderId: 'wero',
        transferFromId: 'acc_main_checking',
        transferHandle: '',
        transferRecipientName: '',
        extRecName: '',
        extRecIban: '',
        extRecCat: '',
        extRecKey: '',
        recipientSearch: '',
        payerSearch: '',
        payerKey: '',
        payerName: '',
        payerIban: '',
        payerCat: '',
        payerRef: '',
        transferAmount: '',
        transferMemo: '',

        linkProviderId: 'googlepay',
        linkReturnTo: 'accounts',

        addCardReturnTo: 'deposit',
        addCardColor: '#1d4ed8',

        backupExportJson: '',
        backupImportDraft: '',
        backupPreview: null,

        exportScope: 'auto',
        exportFormat: 'csv',
        exportAccountId: 'ALL',
        exportIncludeSummary: true,

        preparedBackup: null,
        pendingEncryptedBackup: null,

        csv: null,
        csvAccountId: ''
      };

      function normalizeCategoriesList(rawCats) {
        if (!Array.isArray(rawCats)) {
          return createDefaultCategories();
        }
        var seen = {};
        var out = [];
        rawCats.forEach(function (c, idx) {
          if (!c) return;
          var label = typeof c === 'string' ? c.trim() : String(c.label || c.name || '').trim();
          if (!label) return;
          var key = label.toLowerCase();
          if (seen[key]) return;
          seen[key] = true;

          var rawType = typeof c === 'object' ? String(c.type || '').toLowerCase() : '';
          var type = (rawType === 'debit' || rawType === 'credit' || rawType === 'both') ? rawType : 'both';
          var amt = (typeof c === 'object' && isFinite(Number(c.defaultAmount)) && Number(c.defaultAmount) > 0)
            ? Number(c.defaultAmount)
            : 25.00;
          var merch = (typeof c === 'object' && c.defaultMerchant)
            ? String(c.defaultMerchant)
            : (label + ' • JiksBank');
          var icon = (typeof c === 'object' && c.icon)
            ? String(c.icon)
            : ((CATEGORY_STYLES[label] && CATEGORY_STYLES[label].icon) || '🏷️');

          out.push({
            id: (typeof c === 'object' && c.id) ? String(c.id) : ('cat_' + idx + '_' + key.replace(/[^a-z0-9]+/g, '_')),
            label: label,
            type: type,
            defaultMerchant: merch,
            defaultAmount: amt,
            icon: icon
          });
        });
        return out;
      }

      function unwrapPayload(raw) {
        if (raw && typeof raw === 'object' && raw.data && typeof raw.data === 'object' && Array.isArray(raw.data.accounts)) {
          return raw.data;
        }
        return raw;
      }

      function normalizeState(rawInput) {
        var def = createDefaultState();
        var raw = unwrapPayload(rawInput);
        if (!raw || typeof raw !== 'object') return def;

        var accounts = Array.isArray(raw.accounts) && raw.accounts.length > 0
          ? raw.accounts.map(function (a, idx) {
              return {
                id: String(a.id || ('acc_' + idx)),
                name: String(a.name || 'Account ' + (idx + 1)),
                type: String(a.type || 'Checking'),
                currency: (a.currency === 'EUR' || a.currency === 'GBP' || a.currency === 'USD') ? a.currency : 'USD',
                balance: isFinite(Number(a.balance)) ? Number(a.balance) : 0,
                accountNumber: a.accountNumber ? String(a.accountNumber) : undefined,
                routing: a.routing ? String(a.routing) : undefined,
                iban: a.iban ? String(a.iban) : undefined,
                bic: a.bic ? String(a.bic) : undefined,
                apy: String(a.apy || '1.25% APY'),
                frozen: Boolean(a.frozen),
                theme: String(a.theme || ACCOUNT_THEMES[idx % ACCOUNT_THEMES.length])
              };
            })
          : def.accounts;

        var vcRaw = raw.virtualCard || raw.card || {};
        var virtualCard = {
          holder: String(vcRaw.holder || vcRaw.holderName || def.virtualCard.holder),
          network: String(vcRaw.network || vcRaw.brand || def.virtualCard.network),
          masked: String(vcRaw.masked || vcRaw.maskedNumber || def.virtualCard.masked),
          expiry: String(vcRaw.expiry || vcRaw.expiryDate || def.virtualCard.expiry),
          dailyLimit: isFinite(Number(vcRaw.dailyLimit)) ? Number(vcRaw.dailyLimit) : def.virtualCard.dailyLimit,
          spentToday: isFinite(Number(vcRaw.spentToday)) ? Number(vcRaw.spentToday) : 0,
          frozen: Boolean(vcRaw.frozen != null ? vcRaw.frozen : vcRaw.isFrozen),
          flipped: Boolean(vcRaw.flipped != null ? vcRaw.flipped : vcRaw.isRevealed),
          accountId: accounts.some(function (a) { return a.id === (vcRaw.accountId || vcRaw.linkedAccountId); })
            ? (vcRaw.accountId || vcRaw.linkedAccountId)
            : accounts[0].id
        };

        var externalCards = Array.isArray(raw.externalCards)
          ? raw.externalCards.map(function (c, idx) {
              return {
                id: String(c.id || ('ext_' + idx)),
                holder: String(c.holder || c.holderName || 'Jiks Mercer'),
                nickname: String(c.nickname || c.label || 'External Card'),
                network: String(c.network || 'VISA'),
                last4: String(c.last4 || '0000').slice(-4),
                expiry: String(c.expiry || '12/28'),
                color: String(c.color || '#1d4ed8')
              };
            })
          : def.externalCards;

        var walletsRaw = Array.isArray(raw.connectedWallets)
          ? raw.connectedWallets
          : (Array.isArray(raw.linkedWallets) ? raw.linkedWallets : def.connectedWallets);

        var connectedWallets = walletsRaw.map(function (w, idx) {
          var pid = PAYMENT_SYSTEMS[w.providerId] ? w.providerId : 'wero';
          return {
            id: String(w.id || ('cw_' + idx)),
            providerId: pid,
            handle: String(w.handle || PAYMENT_SYSTEMS[pid].sampleHandle),
            note: String(w.note || w.secondary || PAYMENT_SYSTEMS[pid].speed),
            connected: true
          };
        });

        var categories = Array.isArray(raw.categories)
          ? normalizeCategoriesList(raw.categories)
          : createDefaultCategories();
        // One-time: give existing vaults the categories added in 13.7 (later deletions are respected).
        if (Array.isArray(raw.categories) && !(Number(raw.catSetVersion) >= 2)) {
          createCategoriesAddedV2().forEach(function (nc) {
            if (!categories.some(function (c) { return c.label === nc.label; })) categories.push(nc);
          });
        }

        var transactions = Array.isArray(raw.transactions)
          ? raw.transactions.map(function (t, idx) {
              return {
                id: String(t.id || ('tx_' + idx)),
                accountId: String(t.accountId || accounts[0].id),
                title: String(t.title || 'Transaction'),
                subtitle: String(t.subtitle || t.category || 'Bank Entry'),
                category: String(t.category || 'General'),
                status: String(t.status || 'Completed'),
                amount: isFinite(Number(t.amount)) ? Number(t.amount) : 0,
                currency: (t.currency === 'EUR' || t.currency === 'GBP' || t.currency === 'USD') ? t.currency : 'USD',
                date: String(t.date || 'Dec 12, 2026'),
                time: String(t.time == null ? '' : t.time),
                note: String(t.note || ''),
                ts: isFinite(Number(t.ts)) && Number(t.ts) > 0 ? Number(t.ts) : null,
                importFp: t.importFp ? String(t.importFp) : undefined,
                autoCategory: t.autoCategory ? String(t.autoCategory) : undefined,
                source: t.source ? String(t.source) : undefined
              };
            })
          : def.transactions;

        var categoryRules = Array.isArray(raw.categoryRules)
          ? raw.categoryRules.filter(function (r) { return r && r.match && r.category; }).map(function (r) {
              return { match: String(r.match), category: String(r.category) };
            })
          : [];
        var importProfiles = (raw.importProfiles && typeof raw.importProfiles === 'object') ? raw.importProfiles : {};
        var baseCurrency = (raw.baseCurrency === 'EUR' || raw.baseCurrency === 'GBP' || raw.baseCurrency === 'USD') ? raw.baseCurrency : 'USD';
        var autoLockMs = [0, 60000, 300000].indexOf(Number(raw.autoLockMs)) >= 0 ? Number(raw.autoLockMs) : 60000;

        var txIdSet = {};
        transactions.forEach(function (t) { txIdSet[t.id] = true; });
        var selectedTxIds = Array.isArray(raw.selectedTxIds)
          ? raw.selectedTxIds.filter(function (id) { return Boolean(txIdSet[String(id)]); }).map(String)
          : [];

        var validTabs = ['home', 'accounts', 'transfer', 'activity'];
        var activeTab = validTabs.indexOf(raw.activeTab) >= 0 ? raw.activeTab : 'home';

        var validModes = ['internal', 'external', 'wallets'];
        var transferMode = validModes.indexOf(raw.transferMode) >= 0 ? raw.transferMode : 'internal';

        var selectedExtId = externalCards.some(function (c) { return c.id === raw.selectedExternalCardId; })
          ? raw.selectedExternalCardId
          : (externalCards[0] ? externalCards[0].id : '');

        var fRaw = raw.filters || {};
        var validTypes = ['ALL', 'DEBIT', 'CREDIT'];
        var txType = validTypes.indexOf(fRaw.txType) >= 0 ? fRaw.txType : 'ALL';

        return {
          version: APP_VERSION,
          isDemo: raw.isDemo == null ? true : Boolean(raw.isDemo),
          baseCurrency: baseCurrency,
          autoLockMs: autoLockMs,
          categoryRules: categoryRules,
          importProfiles: importProfiles,
          activeTab: activeTab,
          hideBalances: Boolean(raw.hideBalances),
          holderName: typeof raw.holderName === 'string' ? raw.holderName.slice(0, 80) : '',
          transferMode: transferMode,
          selectedExternalCardId: selectedExtId,
          externalCards: externalCards,
          connectedWallets: connectedWallets,
          categories: categories,
          catSetVersion: 2,
          accounts: accounts,
          virtualCard: virtualCard,
          transactions: transactions,
          filters: {
            search: String(fRaw.search || ''),
            accountId: String(fRaw.accountId || 'ALL'),
            category: String(fRaw.category || 'ALL'),
            txType: txType,
            sort: LEDGER_SORT_KEYS.indexOf(fRaw.sort) >= 0 ? fRaw.sort : 'date_desc'
          },
          selectedTxIds: selectedTxIds
        };
      }

      // =========================================================================
      // ENCRYPTED VAULT PERSISTENCE
      // Only AES-GCM ciphertext is written to disk. The key exists in memory only while unlocked.
      // =========================================================================
      var state = null;
      var vaultKey = null;
      var saveTimer = null;
      var saveChain = Promise.resolve();

      function openVaultDb() {
        return new Promise(function (resolve, reject) {
          if (!window.indexedDB) {
            reject(new Error('IndexedDB unavailable'));
            return;
          }
          var req = window.indexedDB.open(VAULT_IDB_NAME, 1);
          req.onupgradeneeded = function () {
            if (!req.result.objectStoreNames.contains(VAULT_IDB_STORE)) {
              req.result.createObjectStore(VAULT_IDB_STORE);
            }
          };
          req.onsuccess = function () { resolve(req.result); };
          req.onerror = function () { reject(req.error || new Error('IndexedDB open error')); };
        });
      }

      function idbRequest(mode, fn) {
        return openVaultDb().then(function (db) {
          return new Promise(function (resolve, reject) {
            var tx = db.transaction(VAULT_IDB_STORE, mode);
            var store = tx.objectStore(VAULT_IDB_STORE);
            var req = fn(store);
            tx.oncomplete = function () { resolve(req ? req.result : undefined); };
            tx.onerror = function () { reject(tx.error); };
            tx.onabort = function () { reject(tx.error); };
          });
        });
      }

      function readVault() {
        return idbRequest('readonly', function (store) { return store.get(VAULT_RECORD_KEY); })
          .catch(function () { return null; })
          .then(function (rec) {
            if (rec && window.JBVault.isEnvelope(rec)) return rec;
            try {
              var ls = JSON.parse(localStorage.getItem(VAULT_LS_KEY) || 'null');
              if (window.JBVault.isEnvelope(ls)) return ls;
            } catch (_) {}
            return null;
          });
      }

      function writeVault(envelope) {
        var lsOk = false;
        try {
          localStorage.setItem(VAULT_LS_KEY, JSON.stringify(envelope));
          lsOk = true;
        } catch (_) {
          // Large histories may exceed localStorage; IndexedDB remains the primary copy.
          try { localStorage.removeItem(VAULT_LS_KEY); } catch (__) {}
        }
        return idbRequest('readwrite', function (store) { return store.put(envelope, VAULT_RECORD_KEY); })
          .catch(function (err) {
            if (!lsOk) throw err;
          });
      }

      function eraseVault() {
        try { localStorage.removeItem(VAULT_LS_KEY); } catch (_) {}
        try { localStorage.removeItem(LOCKOUT_LS_KEY); } catch (_) {}
        return idbRequest('readwrite', function (store) { return store.delete(VAULT_RECORD_KEY); })
          .catch(function () {});
      }

      /** Schedules an encrypted save. Safe to call often; writes are debounced and serialised. */
      function saveState() {
        if (!state || !vaultKey) return;
        state.version = APP_VERSION;
        if (saveTimer) clearTimeout(saveTimer);
        saveTimer = setTimeout(flushSave, 250);
      }

      function flushSave() {
        if (saveTimer) {
          clearTimeout(saveTimer);
          saveTimer = null;
        }
        if (!state || !vaultKey) return saveChain;
        var snapshot = JSON.parse(JSON.stringify(state));
        var keyInfo = vaultKey;
        saveChain = saveChain
          .then(function () { return window.JBVault.seal(keyInfo, snapshot); })
          .then(writeVault)
          .catch(function (err) {
            console.error('JiksBank save failed:', err);
            showToast('Could not save your data on this device.', 'error');
          });
        return saveChain;
      }

      // Legacy plaintext data from the prototype (same device/browser only).
      function readLegacyPlaintext() {
        for (var i = 0; i < LEGACY_KEYS.length; i++) {
          try {
            var raw = localStorage.getItem(LEGACY_KEYS[i]);
            if (raw) return normalizeState(JSON.parse(raw));
          } catch (_) {}
        }
        return null;
      }

      function wipeLegacyPlaintext() {
        LEGACY_KEYS.forEach(function (k) {
          try { localStorage.removeItem(k); } catch (_) {}
        });
        try {
          if (window.indexedDB) window.indexedDB.deleteDatabase(LEGACY_IDB_NAME);
        } catch (_) {}
      }

      function requestPersistentStorage() {
        try {
          if (navigator.storage && navigator.storage.persist) {
            navigator.storage.persist().catch(function () {});
          }
        } catch (_) {}
      }

      // Transaction dates: legacy rows only have a label like "Dec 12, 2026"; imported rows carry ts.
      var MONTH_INDEX = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

      function txTimestamp(tx) {
        if (tx.ts) return tx.ts;
        var m = String(tx.date || '').match(/([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})/);
        if (m && MONTH_INDEX[m[1].toLowerCase()] != null) {
          return Date.UTC(Number(m[3]), MONTH_INDEX[m[1].toLowerCase()], Number(m[2]));
        }
        return 0;
      }

      function formatDateLabel(ts) {
        return new Date(ts).toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric', timeZone: 'UTC' });
      }

      function todayTs() {
        var d = new Date();
        return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
      }

      /** Newest first; same-day entries keep their existing order. */
      function sortTransactions() {
        state.transactions.forEach(function (tx) {
          if (!tx.ts) tx.ts = txTimestamp(tx) || todayTs();
        });
        state.transactions = state.transactions
          .map(function (tx, idx) { return { tx: tx, idx: idx }; })
          .sort(function (a, b) { return (b.tx.ts - a.tx.ts) || (a.idx - b.idx); })
          .map(function (x) { return x.tx; });
      }

      // =========================================================================
      // 3. CURRENCY, SCROLL LOCK, ERROR BOUNDARY & BACKUP HELPERS
      // =========================================================================
      function formatMoney(amount, currency) {
        var curr = (currency === 'EUR' || currency === 'GBP' || currency === 'USD') ? currency : 'USD';
        var num = Number(amount);
        if (!isFinite(num)) num = 0;
        var sign = num < 0 ? '-' : '';
        var abs = Math.abs(num);
        try {
          return sign + new Intl.NumberFormat('en-US', {
            style: 'currency',
            currency: curr,
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
          }).format(abs);
        } catch (_) {
          var sym = CURRENCY_SYMBOL[curr] || '$';
          return sign + sym + abs.toFixed(2);
        }
      }

      function convertCurrency(amount, fromCurr, toCurr) {
        var val = Number(amount);
        if (!isFinite(val)) return 0;
        if (fromCurr === toCurr) return val;
        var fromRate = FX_TO_USD[fromCurr] || 1.0;
        var toRate = FX_TO_USD[toCurr] || 1.0;
        return (val * fromRate) / toRate;
      }

      /** Sum of all accounts converted (approximately, fixed rates) into the user's base currency. */
      function getCombinedBalance(targetState) {
        var st = targetState || state;
        var base = st.baseCurrency || 'USD';
        return st.accounts.reduce(function (accSum, acc) {
          return accSum + convertCurrency(acc.balance, acc.currency, base);
        }, 0);
      }

      function escapeHtml(str) {
        return String(str == null ? '' : str)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&#39;');
      }

      function showToast(msg, variant) {
        var wrap = document.getElementById('toast-container');
        if (!wrap) return;
        var box = document.createElement('div');
        box.className = 'toast-box ' + (variant || 'success');
        box.textContent = msg;
        wrap.appendChild(box);
        setTimeout(function () {
          box.style.opacity = '0';
          box.style.transition = 'opacity 0.2s ease';
          setTimeout(function () {
            if (box.parentNode) box.parentNode.removeChild(box);
          }, 220);
        }, 2800);
      }

      function showErrorBoundary(err) {
        var card = document.getElementById('runtime-error-card');
        var detail = document.getElementById('runtime-error-detail');
        if (detail) {
          detail.textContent = (err && err.message) ? err.message : 'Unexpected error in JiksBank.';
        }
        if (card) card.classList.remove('hidden');
      }

      function hideErrorBoundary() {
        var card = document.getElementById('runtime-error-card');
        if (card) card.classList.add('hidden');
      }

      function syncModalScrollLock() {
        var anyOpen = MODAL_IDS.some(function (id) {
          var el = document.getElementById(id);
          return el && !el.classList.contains('hidden');
        });
        var shell = document.getElementById('app-shell');
        var mainScroll = document.getElementById('main-scroll');
        document.body.classList.toggle('modal-open', anyOpen);
        if (shell) shell.classList.toggle('modal-open', anyOpen);
        if (mainScroll) mainScroll.classList.toggle('modal-open', anyOpen);
      }

      function openModal(modalId, html) {
        MODAL_IDS.forEach(function (id) {
          var overlay = document.getElementById(id);
          var body = document.getElementById(id + '-body');
          if (!overlay) return;
          if (id === modalId) {
            if (body) {
              body.innerHTML = html;
              body.scrollTop = 0;
            }
            overlay.classList.remove('hidden');
          } else {
            overlay.classList.add('hidden');
          }
        });
        syncModalScrollLock();
      }

      function closeAllModals() {
        MODAL_IDS.forEach(function (id) {
          var overlay = document.getElementById(id);
          var body = document.getElementById(id + '-body');
          if (overlay) overlay.classList.add('hidden');
          if (body) body.innerHTML = '';
        });
        syncModalScrollLock();
      }

      document.addEventListener('touchmove', function (e) {
        if (!document.body.classList.contains('modal-open')) return;
        if (!e.target.closest('.modal-body')) {
          e.preventDefault();
        }
      }, { passive: false });

      document.addEventListener('wheel', function (e) {
        if (!document.body.classList.contains('modal-open')) return;
        if (!e.target.closest('.modal-body')) {
          e.preventDefault();
        }
      }, { passive: false });

      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && document.body.classList.contains('modal-open')) {
          closeAllModals();
        }
      });

      function copyToClipboard(text, label) {
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).catch(function () {});
          }
          var ta = document.createElement('textarea');
          ta.value = text;
          ta.setAttribute('readonly', '');
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          document.body.removeChild(ta);
          showToast((label || 'Copied') + ' copied to clipboard', 'info');
        } catch (_) {
          showToast((label || 'Info') + ' ready', 'info');
        }
      }

      function isTouchDevice() {
        try {
          return window.matchMedia('(pointer: coarse)').matches;
        } catch (_) {
          return false;
        }
      }

      /** Saves a file: on iPhone this opens the Share sheet (Save to Files, AirDrop, Mail...);
       *  on desktop it downloads. Must be called directly from a tap so iOS allows the Share sheet. */
      function triggerDownloadFile(content, filename, mimeType) {
        var type = mimeType || 'text/plain;charset=utf-8';
        try {
          if (isTouchDevice() && navigator.share && navigator.canShare && typeof File !== 'undefined') {
            var file = new File([content], filename, { type: type.split(';')[0] });
            if (navigator.canShare({ files: [file] })) {
              navigator.share({ files: [file] }).catch(function (err) {
                if (err && err.name !== 'AbortError') {
                  showToast('Sharing failed: ' + (err.message || err.name), 'error');
                }
              });
              return true;
            }
          }
        } catch (_) {}
        try {
          if (typeof Blob !== 'undefined' && typeof URL !== 'undefined' && URL.createObjectURL) {
            var blob = new Blob([content], { type: type });
            var url = URL.createObjectURL(blob);
            var a = document.createElement('a');
            a.href = url;
            a.download = filename;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
            return true;
          }
        } catch (_) {}
        return false;
      }

      // Encrypted Backup & Restore for Full State
      // Backups are sealed with the current passcode, so a backup file is useless without it.
      function prepareEncryptedBackup() {
        ui.preparedBackup = null;
        if (!state || !vaultKey) return Promise.resolve(null);
        var today = new Date().toISOString().slice(0, 10);
        var payload = {
          app: 'JiksBank',
          version: APP_VERSION,
          exportedAt: new Date().toISOString(),
          data: JSON.parse(JSON.stringify(state))
        };
        return window.JBVault.seal(vaultKey, payload).then(function (envelope) {
          envelope.app = 'JiksBank';
          envelope.kind = 'backup';
          envelope.exportedAt = payload.exportedAt;
          ui.preparedBackup = {
            text: JSON.stringify(envelope),
            filename: 'jiksbank-backup-' + today + '.json'
          };
          var btn = document.getElementById('btn-export-json');
          if (btn) {
            btn.disabled = false;
            btn.textContent = 'Export Encrypted Backup';
          }
          return ui.preparedBackup;
        });
      }

      function exportJsonBackup() {
        if (!ui.preparedBackup) {
          showToast('Preparing backup… tap again in a moment.', 'info');
          prepareEncryptedBackup();
          return;
        }
        var ok = triggerDownloadFile(ui.preparedBackup.text, ui.preparedBackup.filename, 'application/json');
        if (ok) showToast('Encrypted backup ready: ' + ui.preparedBackup.filename, 'success');
        else showToast('Saving files is not supported in this browser.', 'error');
      }

      function buildBackupPreview(normalized, wasEncrypted) {
        ui.backupPreview = {
          accountsCount: normalized.accounts.length,
          txCount: normalized.transactions.length,
          categoriesCount: normalized.categories.length,
          cardsCount: normalized.externalCards.length,
          walletsCount: normalized.connectedWallets.length,
          totalUsd: getCombinedBalance(normalized),
          baseCurrency: normalized.baseCurrency,
          encrypted: wasEncrypted,
          normalizedState: normalized
        };
        return ui.backupPreview;
      }

      function parseAndPreviewBackup(rawText) {
        var trimmed = String(rawText || '').trim();
        ui.pendingEncryptedBackup = null;
        if (!trimmed) {
          ui.backupPreview = null;
          return { ok: false, error: 'Paste a backup or pick a backup file first.' };
        }
        try {
          var parsed = JSON.parse(trimmed);
          if (window.JBVault.isEnvelope(parsed)) {
            ui.backupPreview = null;
            ui.pendingEncryptedBackup = parsed;
            return { ok: true, encrypted: true };
          }
          var payload = unwrapPayload(parsed);
          if (!payload || typeof payload !== 'object' || !Array.isArray(payload.accounts) || payload.accounts.length === 0) {
            ui.backupPreview = null;
            return { ok: false, error: 'Invalid backup: missing accounts.' };
          }
          return { ok: true, preview: buildBackupPreview(normalizeState(payload), false) };
        } catch (err) {
          ui.backupPreview = null;
          return { ok: false, error: 'Backup error: ' + (err && err.message ? err.message : 'Invalid file') };
        }
      }

      function decryptPendingBackup(passcode) {
        var env = ui.pendingEncryptedBackup;
        if (!env) return Promise.reject(new Error('No encrypted backup loaded.'));
        return window.JBVault.open(env, passcode).then(function (res) {
          var payload = unwrapPayload(res.value);
          if (!payload || !Array.isArray(payload.accounts)) throw new Error('Backup contents are invalid.');
          ui.pendingEncryptedBackup = null;
          return buildBackupPreview(normalizeState(payload), true);
        });
      }

      function renderBackupPreviewHtml() {
        if (ui.pendingEncryptedBackup) {
          return (
            '<form id="backup-decrypt-form" class="stack-sm" style="padding:10px;border-radius:12px;background:#eff6ff;border:1px solid #bfdbfe;color:#1e3a8a;font-size:11.5px;">' +
              '<div style="font-weight:800;">&#128274; Encrypted backup loaded</div>' +
              '<div>Enter the passcode that was in use when this backup was made.</div>' +
              '<input id="backup-decrypt-pass" type="password" autocomplete="off" placeholder="Backup passcode" />' +
              '<button type="submit" class="btn-primary" style="padding:9px 12px;font-size:12px;">Decrypt &amp; Preview</button>' +
            '</form>'
          );
        }
        if (!ui.backupPreview) return '';
        var p = ui.backupPreview;
        return (
          '<div style="padding:10px;border-radius:12px;background:#ecfdf5;border:1px solid #a7f3d0;color:#065f46;font-size:11.5px;" class="stack-sm">' +
            '<div style="font-weight:800;">Backup Preview Ready' + (p.encrypted ? '' : ' (unencrypted file)') + '</div>' +
            '<div class="mono" style="font-size:11px;">Accounts: ' + p.accountsCount + ' &bull; Tx: ' + p.txCount + ' &bull; Cats: ' + p.categoriesCount + ' &bull; Total: ≈' + escapeHtml(formatMoney(p.totalUsd, p.baseCurrency)) + '</div>' +
            '<div>Restoring replaces everything currently in the app. Your current passcode stays the same.</div>' +
            '<button type="button" data-action="apply-imported-backup" class="btn-success" style="padding:9px 12px;font-size:12px;">Restore This Backup</button>' +
          '</div>'
        );
      }

      function refreshBackupPreviewDom() {
        var slot = document.getElementById('backup-preview-slot');
        if (slot) slot.innerHTML = renderBackupPreviewHtml();
      }

      // =========================================================================
      // 4. DYNAMIC CATEGORY HELPERS (ADD, DELETE, SAFE 'GENERAL' FALLBACK)
      // =========================================================================
      function isDarkTheme() {
        return document.documentElement.getAttribute('data-theme') === 'dark';
      }

      /** Mixes a #rrggbb colour with white (amount 0..1). */
      function lightenHex(hex, amount) {
        var m = String(hex || '').match(/^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
        if (!m) return hex;
        return 'rgb(' + [m[1], m[2], m[3]].map(function (h) {
          var v = parseInt(h, 16);
          return Math.round(v + (255 - v) * amount);
        }).join(',') + ')';
      }

      function hexToRgba(hex, alpha) {
        var m = String(hex || '').match(/^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
        if (!m) return hex;
        return 'rgba(' + parseInt(m[1], 16) + ',' + parseInt(m[2], 16) + ',' + parseInt(m[3], 16) + ',' + alpha + ')';
      }

      /** Category colours, adjusted for the dark theme (soft tint of the category colour + light text). */
      function getCategoryStyle(categoryLabel) {
        var st = baseCategoryStyle(categoryLabel);
        if (!isDarkTheme()) return st;
        return {
          icon: st.icon,
          bg: hexToRgba(st.bar || st.text, 0.2),
          text: lightenHex(st.bar || st.text, 0.55),
          bar: st.bar
        };
      }

      function baseCategoryStyle(categoryLabel) {
        if (CATEGORY_STYLES[categoryLabel]) {
          return CATEGORY_STYLES[categoryLabel];
        }
        var found = state.categories.find(function (c) { return c.label === categoryLabel; });
        var icon = (found && found.icon) ? found.icon : '🏷️';
        var isCreditCat = found && found.type === 'credit';
        return {
          icon: icon,
          bg: isCreditCat ? '#dcfce7' : '#f1f5f9',
          text: isCreditCat ? '#166534' : '#334155',
          bar: isCreditCat ? '#16a34a' : '#2563eb'
        };
      }

      function getCategoryAmountForCurrency(catObj, currency) {
        var baseUsd = Number(catObj && catObj.defaultAmount ? catObj.defaultAmount : 25);
        if (!isFinite(baseUsd) || baseUsd <= 0) baseUsd = 25;
        var curr = (currency === 'EUR' || currency === 'GBP' || currency === 'USD') ? currency : 'USD';
        if (curr === 'USD') return parseFloat(baseUsd.toFixed(2));
        var rate = FX_TO_USD[curr] || 1;
        return parseFloat((baseUsd / rate).toFixed(2));
      }

      function getCategoriesForDirection(direction) {
        var dir = direction === 'credit' ? 'credit' : 'debit';
        return state.categories.filter(function (c) {
          return c.type === 'both' || c.type === dir;
        });
      }

      function ensureValidSimCategorySelection(direction) {
        var dir = direction === 'credit' ? 'credit' : 'debit';
        var matching = getCategoriesForDirection(dir);
        var currentMatch = matching.find(function (c) { return c.label === ui.simCategory; });
        if (currentMatch) return currentMatch;
        var anyMatch = state.categories.find(function (c) { return c.label === ui.simCategory; });
        if (anyMatch) return anyMatch;
        if (matching.length > 0) {
          ui.simCategory = matching[0].label;
          return matching[0];
        }
        if (state.categories.length > 0) {
          ui.simCategory = state.categories[0].label;
          return state.categories[0];
        }
        ui.simCategory = 'General';
        return {
          id: 'cat_general_fallback',
          label: 'General',
          type: 'both',
          defaultMerchant: 'General • JiksBank',
          defaultAmount: 25.00,
          icon: '🗂️'
        };
      }

      function applyCategorySelection(catObj, currency) {
        if (!catObj) return;
        ui.simCategory = catObj.label;
        if (catObj.type === 'debit' || catObj.type === 'credit') {
          ui.simDirection = catObj.type;
        }
        ui.simMerchant = catObj.defaultMerchant || (catObj.label + ' • JiksBank');
        var amt = getCategoryAmountForCurrency(catObj, currency || 'USD');
        ui.simAmount = amt.toFixed(2);
        ui.simNote = '';
      }

      function addCategoryToState(rawLabel, rawType, rawIcon, rawMerchant, rawAmount) {
        var cleanLabel = String(rawLabel || '').trim();
        if (!cleanLabel) {
          return { ok: false, error: 'Enter a category name.' };
        }
        var duplicate = state.categories.some(function (c) {
          return c.label.toLowerCase() === cleanLabel.toLowerCase();
        });
        if (duplicate) {
          return { ok: false, error: 'Category "' + cleanLabel + '" already exists.' };
        }

        var type = (rawType === 'debit' || rawType === 'credit' || rawType === 'both') ? rawType : 'both';
        var icon = String(rawIcon || '').trim() || '🏷️';
        var merchant = String(rawMerchant || '').trim() || (cleanLabel + ' • JiksBank');
        var parsedAmt = parseFloat(rawAmount);
        var defaultAmount = (isFinite(parsedAmt) && parsedAmt > 0)
          ? parseFloat(parsedAmt.toFixed(2))
          : (type === 'credit' ? 150.00 : 35.00);

        var newCat = {
          id: 'cat_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
          label: cleanLabel,
          type: type,
          defaultMerchant: merchant,
          defaultAmount: defaultAmount,
          icon: icon
        };

        state.categories.push(newCat);
        if (!CATEGORY_STYLES[cleanLabel]) {
          CATEGORY_STYLES[cleanLabel] = {
            icon: icon,
            bg: type === 'credit' ? '#dcfce7' : '#eff6ff',
            text: type === 'credit' ? '#166534' : '#1e40af',
            bar: type === 'credit' ? '#16a34a' : '#2563eb'
          };
        }

        return { ok: true, category: newCat };
      }

      function deleteCategoryFromState(catId) {
        if (state.categories.length <= 1) {
          return { ok: false, error: 'At least one category must remain in JiksBank.' };
        }

        var target = state.categories.find(function (c) { return c.id === catId; });
        if (!target) {
          return { ok: false, error: 'Category not found.' };
        }

        var deletedLabel = target.label;
        state.categories = state.categories.filter(function (c) { return c.id !== catId; });

        var reassignedCount = 0;
        state.transactions.forEach(function (tx) {
          if (tx.category === deletedLabel) {
            tx.category = 'General';
            reassignedCount += 1;
          }
        });

        if (state.filters && state.filters.category === deletedLabel) {
          state.filters.category = 'ALL';
        }

        if (ui.simCategory === deletedLabel) {
          var nextCat = getCategoriesForDirection(ui.simDirection)[0] || state.categories[0];
          ui.simCategory = nextCat ? nextCat.label : 'General';
        }

        return { ok: true, deletedLabel: deletedLabel, reassignedCount: reassignedCount };
      }

      function restoreDefaultCategoriesInState() {
        var defaults = createDefaultCategories();
        var merged = defaults.slice();
        var seen = {};
        merged.forEach(function (c) { seen[c.label.toLowerCase()] = true; });

        state.categories.forEach(function (existing) {
          var key = existing.label.toLowerCase();
          if (!seen[key]) {
            seen[key] = true;
            merged.push(existing);
          }
        });

        state.categories = merged;
        if (!ui.simCategory) {
          ui.simCategory = merged[0] ? merged[0].label : 'General';
        }
      }

      // =========================================================================
      // 5. TRANSACTION SELECTION & MULTI-FORMAT EXPORT ENGINE (CSV, JSON, MD, PDF)
      // =========================================================================
      // -------------------------------------------------------------------------
      // Ledger sorting. Every option ends with the same tie-breakers (newest date,
      // then latest time, then the order transactions are stored in), so the list
      // never jumps around between renders and equal values keep a sensible order.
      // -------------------------------------------------------------------------
      var LEDGER_SORTS = [
        ['date_desc', 'Newest first'],
        ['date_asc', 'Oldest first'],
        ['out_desc', 'Biggest spending first'],
        ['in_desc', 'Biggest income first'],
        ['abs_desc', 'Largest amount first'],
        ['abs_asc', 'Smallest amount first'],
        ['name_asc', 'Name A–Z'],
        ['name_desc', 'Name Z–A'],
        ['cat_asc', 'Category A–Z'],
        ['acc_asc', 'Account A–Z']
      ];
      var LEDGER_SORT_KEYS = LEDGER_SORTS.map(function (o) { return o[0]; });

      var ledgerCollator = (function () {
        try {
          return new Intl.Collator(undefined, { sensitivity: 'base', numeric: true, ignorePunctuation: true });
        } catch (e) {
          return null;
        }
      })();

      function compareText(a, b) {
        a = String(a || '').trim();
        b = String(b || '').trim();
        if (!a && b) return 1;   // empty names go last
        if (a && !b) return -1;
        if (ledgerCollator) return ledgerCollator.compare(a, b);
        a = a.toLowerCase();
        b = b.toLowerCase();
        return a < b ? -1 : a > b ? 1 : 0;
      }

      /** Minutes since midnight from "07:16", "7:16 PM", "19:06:34"; -1 when unknown. */
      function txMinutes(tx) {
        var m = String(tx.time || '').match(/(\d{1,2}):(\d{2})(?::\d{2})?\s*([AaPp][Mm])?/);
        if (!m) return -1;
        var h = Number(m[1]) % 24;
        if (m[3]) {
          var pm = /p/i.test(m[3]);
          h = (h % 12) + (pm ? 12 : 0);
        }
        return h * 60 + Number(m[2]);
      }

      /** Amount in the main currency, so accounts in different currencies compare fairly. */
      function txBaseAmount(tx) {
        var v = convertCurrency(Number(tx.amount) || 0, tx.currency || state.baseCurrency, state.baseCurrency);
        return isFinite(v) ? v : 0;
      }

      function sortLedger(list, sortKey) {
        var key = LEDGER_SORT_KEYS.indexOf(sortKey) >= 0 ? sortKey : 'date_desc';
        var accName = {};
        state.accounts.forEach(function (a) { accName[a.id] = a.name; });
        var order = {};
        state.transactions.forEach(function (tx, i) { order[tx.id] = i; });

        var rows = list.map(function (tx, i) {
          return {
            tx: tx,
            ts: Number(tx.ts) || txTimestamp(tx) || 0,
            min: txMinutes(tx),
            amt: txBaseAmount(tx),
            idx: order[tx.id] != null ? order[tx.id] : 1e9 + i
          };
        });

        function newestFirst(a, b) {
          return (b.ts - a.ts) || (b.min - a.min) || (a.idx - b.idx);
        }

        var primary = {
          date_desc: function () { return 0; },
          date_asc: function (a, b) { return (a.ts - b.ts) || (a.min - b.min) || (b.idx - a.idx); },
          // Spending (negative) by size first, then income smallest-first at the bottom.
          out_desc: function (a, b) {
            var ao = a.amt < 0, bo = b.amt < 0;
            if (ao !== bo) return ao ? -1 : 1;
            return ao ? a.amt - b.amt : a.amt - b.amt;
          },
          in_desc: function (a, b) {
            var ai = a.amt > 0, bi = b.amt > 0;
            if (ai !== bi) return ai ? -1 : 1;
            return ai ? b.amt - a.amt : b.amt - a.amt;
          },
          abs_desc: function (a, b) { return Math.abs(b.amt) - Math.abs(a.amt); },
          abs_asc: function (a, b) { return Math.abs(a.amt) - Math.abs(b.amt); },
          name_asc: function (a, b) { return compareText(a.tx.title, b.tx.title); },
          name_desc: function (a, b) {
            var at = String(a.tx.title || '').trim(), bt = String(b.tx.title || '').trim();
            if (!at || !bt) return compareText(at, bt);   // empty names still go last
            return compareText(bt, at);
          },
          cat_asc: function (a, b) { return compareText(a.tx.category || 'General', b.tx.category || 'General'); },
          acc_asc: function (a, b) { return compareText(accName[a.tx.accountId] || '', accName[b.tx.accountId] || ''); }
        }[key];

        rows.sort(function (a, b) {
          var d = primary(a, b);
          if (d !== 0 && isFinite(d)) return d;
          return key === 'date_asc' ? 0 : newestFirst(a, b);
        });
        return rows.map(function (r) { return r.tx; });
      }

      function getFilteredActivityTransactions() {
        var f = state.filters;
        var q = (f.search || '').trim().toLowerCase();
        var list = state.transactions.filter(function (tx) {
          var okAcc = f.accountId === 'ALL' || tx.accountId === f.accountId;
          var okCat = f.category === 'ALL' || tx.category === f.category;
          var okType = f.txType === 'ALL'
            || (f.txType === 'DEBIT' && tx.amount < 0)
            || (f.txType === 'CREDIT' && tx.amount >= 0);
          var okSearch = !q
            || (tx.title || '').toLowerCase().indexOf(q) >= 0
            || (tx.subtitle || '').toLowerCase().indexOf(q) >= 0
            || (tx.category || '').toLowerCase().indexOf(q) >= 0
            || (tx.note || '').toLowerCase().indexOf(q) >= 0;
          return okAcc && okCat && okType && okSearch;
        });
        return sortLedger(list, f.sort);
      }

      function getAccountNameById(accId) {
        var found = state.accounts.find(function (a) { return a.id === accId; });
        return found ? found.name : (accId || 'Main Checking');
      }

      function resolveExportTransactions() {
        var selectedSet = {};
        state.selectedTxIds.forEach(function (id) { selectedSet[id] = true; });
        var selectedList = state.transactions.filter(function (tx) { return Boolean(selectedSet[tx.id]); });

        var scope = ui.exportScope;
        if (scope === 'auto') {
          scope = selectedList.length > 0 ? 'selected' : 'all';
        }

        var baseList = scope === 'selected' ? selectedList : state.transactions.slice();
        if (ui.exportAccountId && ui.exportAccountId !== 'ALL') {
          baseList = baseList.filter(function (tx) { return tx.accountId === ui.exportAccountId; });
        }

        return {
          effectiveScope: scope,
          selectedCount: selectedList.length,
          allCount: state.transactions.length,
          items: sortLedger(baseList, state.filters.sort)
        };
      }

      function computeTotalsByCurrency(txList) {
        var byCurr = {};
        txList.forEach(function (tx) {
          var c = tx.currency || 'USD';
          if (!byCurr[c]) {
            byCurr[c] = { currency: c, net: 0, credits: 0, debits: 0, count: 0 };
          }
          byCurr[c].count += 1;
          byCurr[c].net = parseFloat((byCurr[c].net + Number(tx.amount || 0)).toFixed(2));
          if (tx.amount >= 0) {
            byCurr[c].credits = parseFloat((byCurr[c].credits + Number(tx.amount || 0)).toFixed(2));
          } else {
            byCurr[c].debits = parseFloat((byCurr[c].debits + Math.abs(Number(tx.amount || 0))).toFixed(2));
          }
        });
        return byCurr;
      }

      function rfc4180Escape(val) {
        var s = String(val == null ? '' : val);
        if (/[",\r\n]/.test(s)) {
          return '"' + s.replace(/"/g, '""') + '"';
        }
        return s;
      }

      function buildCsvExport(txList, includeSummary, scopeLabel) {
        var headers = [
          'id',
          'date',
          'time',
          'title',
          'subtitle',
          'category',
          'type',
          'status',
          'accountId',
          'accountName',
          'currency',
          'amountSigned',
          'amountAbs',
          'note'
        ];
        var lines = [];
        var nowIso = new Date().toISOString();

        if (includeSummary) {
          lines.push('# JiksBank Transaction Export');
          lines.push('# ExportedAt: ' + nowIso);
          lines.push('# Scope: ' + scopeLabel);
          lines.push('# Count: ' + txList.length);
        }

        lines.push(headers.map(rfc4180Escape).join(','));

        txList.forEach(function (tx) {
          var amt = Number(tx.amount || 0);
          var row = [
            tx.id,
            tx.date || '',
            tx.time || '',
            tx.title || '',
            tx.subtitle || '',
            tx.category || '',
            amt >= 0 ? 'CREDIT' : 'DEBIT',
            tx.status || 'Completed',
            tx.accountId || '',
            getAccountNameById(tx.accountId),
            tx.currency || 'USD',
            amt.toFixed(2),
            Math.abs(amt).toFixed(2),
            tx.note || ''
          ];
          lines.push(row.map(rfc4180Escape).join(','));
        });

        if (includeSummary) {
          var totals = computeTotalsByCurrency(txList);
          var keys = Object.keys(totals);
          if (keys.length) {
            lines.push('');
            lines.push('# Summary by Currency');
            keys.forEach(function (k) {
              var t = totals[k];
              lines.push('# ' + k + ' | Count: ' + t.count + ' | Credits: +' + t.credits.toFixed(2) + ' | Debits: -' + t.debits.toFixed(2) + ' | Net: ' + t.net.toFixed(2));
            });
          }
        }

        return lines.join('\n');
      }

      function buildJsonExport(txList, includeSummary, scopeLabel) {
        var totals = computeTotalsByCurrency(txList);
        var formattedTx = txList.map(function (tx) {
          var amt = Number(tx.amount || 0);
          return {
            id: tx.id,
            date: tx.date || '',
            time: tx.time || '',
            title: tx.title || '',
            subtitle: tx.subtitle || '',
            category: tx.category || '',
            type: amt >= 0 ? 'CREDIT' : 'DEBIT',
            status: tx.status || 'Completed',
            accountId: tx.accountId || '',
            accountName: getAccountNameById(tx.accountId),
            currency: tx.currency || 'USD',
            amountSigned: parseFloat(amt.toFixed(2)),
            amountAbs: parseFloat(Math.abs(amt).toFixed(2)),
            note: tx.note || ''
          };
        });

        var payload = {
          bank: 'JiksBank',
          version: APP_VERSION,
          exportedAt: new Date().toISOString(),
          scope: scopeLabel,
          count: formattedTx.length,
          totalsByCurrency: totals,
          transactions: formattedTx
        };

        if (!includeSummary) {
          delete payload.totalsByCurrency;
        }

        return JSON.stringify(payload, null, 2);
      }

      function buildMarkdownExport(txList, includeSummary, scopeLabel) {
        var lines = [
          '# JiksBank Transaction Report',
          '',
          '- **Source:** JiksBank personal tracker (not an official bank statement)',
          '- **Generated:** ' + new Date().toISOString(),
          '- **Scope:** ' + scopeLabel,
          '- **Transactions:** ' + txList.length,
          ''
        ];

        if (includeSummary) {
          var totals = computeTotalsByCurrency(txList);
          var keys = Object.keys(totals);
          lines.push('## Summary by Currency');
          lines.push('');
          if (keys.length) {
            lines.push('| Currency | Count | Credits | Debits | Net |');
            lines.push('| --- | ---: | ---: | ---: | ---: |');
            keys.forEach(function (k) {
              var t = totals[k];
              lines.push('| ' + k + ' | ' + t.count + ' | +' + formatMoney(t.credits, k) + ' | -' + formatMoney(t.debits, k) + ' | ' + formatMoney(t.net, k) + ' |');
            });
          } else {
            lines.push('_No transactions in this export scope._');
          }
          lines.push('');
        }

        lines.push('## Transactions');
        lines.push('');
        lines.push('| Date | Time | Title | Category | Account | Amount | Note |');
        lines.push('| --- | --- | --- | --- | --- | ---: | --- |');

        txList.forEach(function (tx) {
          var amt = Number(tx.amount || 0);
          var amtStr = (amt >= 0 ? '+' : '') + formatMoney(amt, tx.currency);
          function cleanMd(v) { return String(v == null ? '' : v).replace(/\|/g, '\\|').replace(/\r?\n/g, ' '); }
          lines.push(
            '| ' + cleanMd(tx.date) +
            ' | ' + cleanMd(tx.time || '') +
            ' | ' + cleanMd(tx.title) +
            ' | ' + cleanMd(tx.category) +
            ' | ' + cleanMd(getAccountNameById(tx.accountId)) +
            ' | ' + cleanMd(amtStr) +
            ' | ' + cleanMd(tx.note || '') + ' |'
          );
        });

        return lines.join('\n');
      }

      function buildStatementHtmlDocument(txList, includeSummary, scopeLabel, options) {
        var totals = computeTotalsByCurrency(txList);
        var keys = Object.keys(totals);
        var genDate = new Date().toLocaleString();

        var summaryCardsHtml = '';
        if (includeSummary && keys.length) {
          summaryCardsHtml = '<div class="summary-grid">' + keys.map(function (k) {
            var t = totals[k];
            return (
              '<div class="sum-card">' +
                '<div class="sum-curr">' + escapeHtml(k) + ' Summary (' + t.count + ')</div>' +
                '<div class="sum-net">' + escapeHtml(formatMoney(t.net, k)) + '</div>' +
                '<div class="sum-sub">Credits: +' + escapeHtml(formatMoney(t.credits, k)) + ' &bull; Debits: -' + escapeHtml(formatMoney(t.debits, k)) + '</div>' +
              '</div>'
            );
          }).join('') + '</div>';
        }

        var rowsHtml = txList.map(function (tx) {
          var amt = Number(tx.amount || 0);
          var pos = amt >= 0;
          return (
            '<tr>' +
              '<td>' + escapeHtml(tx.date || '') + '<br><span style="color:#64748b;font-size:10px;">' + escapeHtml(tx.time || '') + '</span></td>' +
              '<td><strong>' + escapeHtml(tx.title || '') + '</strong>' + (tx.note ? '<br><span style="color:#64748b;font-size:10px;">' + escapeHtml(tx.note) + '</span>' : '') + '</td>' +
              '<td>' + escapeHtml(tx.category || '') + '</td>' +
              '<td>' + escapeHtml(getAccountNameById(tx.accountId)) + '</td>' +
              '<td style="text-align:right;font-family:monospace;font-weight:700;color:' + (pos ? '#059669' : '#0f172a') + ';">' +
                (pos ? '+' : '') + escapeHtml(formatMoney(amt, tx.currency)) +
              '</td>' +
            '</tr>'
          );
        }).join('');

        var bodyHtml = (
          '<div class="hdr"><div><div class="brand">JiksBank Statement</div><div class="sub">Personal tracker summary &bull; Not an official bank statement</div></div>' +
          '<div style="text-align:right;"><div style="font-size:12px;font-weight:700;">Scope: ' + escapeHtml(scopeLabel) + '</div><div class="sub">Generated: ' + escapeHtml(genDate) + ' &bull; ' + txList.length + ' items</div></div></div>' +
          summaryCardsHtml +
          '<table><thead><tr><th>Date</th><th>Description</th><th>Category</th><th>Account</th><th style="text-align:right;">Amount</th></tr></thead><tbody>' +
          (rowsHtml || '<tr><td colspan="5" style="text-align:center;color:#64748b;padding:16px;">No transactions in selected scope.</td></tr>') +
          '</tbody></table>' +
          '<div class="foot">Generated by JiksBank, a private personal finance tracker. Figures come from your own entries and imports.</div>'
        );

        if (options && options.bodyOnly) {
          return '<style>' + statementCss('#print-root ') + '</style>' + bodyHtml;
        }
        return (
          '<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8" /><title>JiksBank Statement</title>' +
          '<style>' + statementCss('') + '</style></head><body>' + bodyHtml + '</body></html>'
        );
      }

      function statementCss(scope) {
        var p = scope || '';
        return (
          (p ? p : 'body') + '{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:#0f172a;' + (p ? 'padding:0;' : 'margin:24px;') + 'background:#ffffff;}' +
          p + '.hdr{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #1d4ed8;padding-bottom:14px;margin-bottom:18px;}' +
          p + '.brand{font-size:22px;font-weight:800;color:#1d4ed8;}' + p + '.sub{font-size:11px;color:#64748b;margin-top:2px;}' +
          p + '.summary-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;margin-bottom:18px;}' +
          p + '.sum-card{border:1px solid #e2e8f0;background:#f8fafc;border-radius:10px;padding:10px 12px;}' +
          p + '.sum-curr{font-size:11px;font-weight:700;color:#475569;}' + p + '.sum-net{font-size:16px;font-weight:800;margin-top:2px;}' + p + '.sum-sub{font-size:10px;color:#64748b;margin-top:3px;}' +
          p + 'table{width:100%;border-collapse:collapse;font-size:12px;}' + p + 'th,' + p + 'td{border-bottom:1px solid #e2e8f0;padding:8px 6px;text-align:left;vertical-align:top;}' +
          p + 'th{background:#f1f5f9;font-size:11px;text-transform:uppercase;color:#334155;}' +
          p + '.foot{margin-top:16px;font-size:10.5px;color:#64748b;text-align:center;}' +
          (p ? '' : '@media print{body{margin:10px;}}')
        );
      }

      function generateExportBundle() {
        var resolved = resolveExportTransactions();
        var scopeLabel = (resolved.effectiveScope === 'selected' ? 'Selected Transactions' : 'All Transactions')
          + (ui.exportAccountId && ui.exportAccountId !== 'ALL' ? ' (' + getAccountNameById(ui.exportAccountId) + ')' : '');
        var stamp = new Date().toISOString().slice(0, 10);
        var suffix = resolved.effectiveScope === 'selected' ? 'selected' : 'all';
        var fmt = ui.exportFormat || 'csv';

        var textContent = '';
        var filename = 'jiksbank-tx-' + suffix + '-' + stamp + '.csv';
        var mimeType = 'text/csv;charset=utf-8';
        var statementHtml = '';

        if (fmt === 'json') {
          textContent = buildJsonExport(resolved.items, ui.exportIncludeSummary, scopeLabel);
          filename = 'jiksbank-tx-' + suffix + '-' + stamp + '.json';
          mimeType = 'application/json;charset=utf-8';
        } else if (fmt === 'md') {
          textContent = buildMarkdownExport(resolved.items, ui.exportIncludeSummary, scopeLabel);
          filename = 'jiksbank-tx-' + suffix + '-' + stamp + '.md';
          mimeType = 'text/markdown;charset=utf-8';
        } else if (fmt === 'pdf') {
          statementHtml = buildStatementHtmlDocument(resolved.items, ui.exportIncludeSummary, scopeLabel);
          textContent = buildMarkdownExport(resolved.items, ui.exportIncludeSummary, scopeLabel);
          filename = 'jiksbank-statement-' + suffix + '-' + stamp + '.html';
          mimeType = 'text/html;charset=utf-8';
        } else {
          textContent = buildCsvExport(resolved.items, ui.exportIncludeSummary, scopeLabel);
          filename = 'jiksbank-tx-' + suffix + '-' + stamp + '.csv';
          mimeType = 'text/csv;charset=utf-8';
        }

        return {
          resolved: resolved,
          scopeLabel: scopeLabel,
          format: fmt,
          textContent: textContent,
          statementHtml: statementHtml,
          filename: filename,
          mimeType: mimeType
        };
      }

      function openExportTxModal(options) {
        var opts = options || {};
        ui.exportAccountId = opts.accountId || 'ALL';
        if (opts.scope) {
          ui.exportScope = opts.scope;
        } else {
          ui.exportScope = state.selectedTxIds.length > 0 ? 'selected' : 'all';
        }
        renderExportTxModal();
      }

      function renderExportTxModal() {
        var bundle = generateExportBundle();
        var res = bundle.resolved;
        var fmt = bundle.format;

        var accOpts = '<option value="ALL" ' + (ui.exportAccountId === 'ALL' ? 'selected' : '') + '>All Accounts</option>' +
          state.accounts.map(function (a) {
            return '<option value="' + escapeHtml(a.id) + '" ' + (ui.exportAccountId === a.id ? 'selected' : '') + '>' + escapeHtml(a.name) + ' (' + escapeHtml(a.currency) + ')</option>';
          }).join('');

        var emptySelectedWarning = (ui.exportScope === 'selected' && res.selectedCount === 0)
          ? '<div style="padding:9px 11px;border-radius:12px;background:#fef3c7;color:#78350f;font-size:11px;font-weight:700;" class="row-between">' +
              '<span>0 transactions selected. Check rows in Activity or switch to All.</span>' +
              '<button type="button" data-action="set-export-scope" data-scope="all" class="btn-soft" style="background:#ffffff;color:#78350f;padding:4px 8px;font-size:10.5px;">Use All</button>' +
            '</div>'
          : '';

        var previewBodyHtml = '';
        if (fmt === 'pdf') {
          var totals = computeTotalsByCurrency(res.items);
          var tKeys = Object.keys(totals);
          var sumBadges = tKeys.map(function (k) {
            return '<span class="tag-pill mono" style="background:#eff6ff;color:#1e40af;">' + escapeHtml(k) + ' Net: ' + escapeHtml(formatMoney(totals[k].net, k)) + '</span>';
          }).join(' ');

          var miniRows = res.items.slice(0, 12).map(function (tx) {
            var amt = Number(tx.amount || 0);
            var pos = amt >= 0;
            return (
              '<tr>' +
                '<td>' + escapeHtml(tx.date) + '</td>' +
                '<td><strong>' + escapeHtml(tx.title) + '</strong></td>' +
                '<td>' + escapeHtml(tx.category) + '</td>' +
                '<td style="text-align:right;font-family:monospace;font-weight:700;color:' + (pos ? '#059669' : '#0f172a') + ';">' + (pos ? '+' : '') + escapeHtml(formatMoney(amt, tx.currency)) + '</td>' +
              '</tr>'
            );
          }).join('');

          previewBodyHtml = (
            '<div class="stmt-preview-card">' +
              '<div class="row-between" style="border-bottom:1px solid #e2e8f0;padding-bottom:7px;">' +
                '<div>' +
                  '<div style="font-size:13px;font-weight:800;color:#1d4ed8;">JiksBank Statement Preview</div>' +
                  '<div style="font-size:10px;color:#64748b;">' + escapeHtml(bundle.scopeLabel) + ' &bull; ' + res.items.length + ' transaction(s)</div>' +
                '</div>' +
                '<span class="tag-pill" style="background:#dcfce7;color:#166534;">PRINT / PDF</span>' +
              '</div>' +
              (ui.exportIncludeSummary && sumBadges ? '<div style="display:flex;flex-wrap:wrap;gap:5px;margin-top:8px;">' + sumBadges + '</div>' : '') +
              '<table class="stmt-table">' +
                '<thead><tr><th>Date</th><th>Title</th><th>Category</th><th style="text-align:right;">Amount</th></tr></thead>' +
                '<tbody>' + (miniRows || '<tr><td colspan="4" style="text-align:center;color:#64748b;">No rows</td></tr>') + '</tbody>' +
              '</table>' +
              (res.items.length > 12 ? '<div style="font-size:10px;color:#64748b;margin-top:6px;">Showing first 12 of ' + res.items.length + ' rows in preview; full statement included in Print / Download.</div>' : '') +
            '</div>'
          );
        } else {
          previewBodyHtml = (
            '<textarea id="export-preview-textarea" rows="8" readonly class="mono" style="font-size:10.5px;background:#f8fafc;line-height:1.4;">' + escapeHtml(bundle.textContent) + '</textarea>'
          );
        }

        openModal('export-tx-modal', (
          '<div class="stack-md">' +
            '<div class="row-between">' +
              '<div>' +
                '<div class="sec-title" style="font-size:15px;">Export Transactions</div>' +
                '<div class="sec-sub">CSV, JSON, Markdown (.md) or Printable / PDF Statement</div>' +
              '</div>' +
              '<button type="button" data-action="close-modal" class="btn-soft" style="border-radius:50%;width:32px;height:32px;">&times;</button>' +
            '</div>' +

            '<div class="grid-2">' +
              '<div>' +
                '<label class="field-label">Scope</label>' +
                '<div class="seg-group" style="grid-template-columns:repeat(2,1fr);">' +
                  '<button type="button" data-action="set-export-scope" data-scope="selected" class="seg-tab ' + (ui.exportScope === 'selected' ? 'active' : '') + '">Selected (' + res.selectedCount + ')</button>' +
                  '<button type="button" data-action="set-export-scope" data-scope="all" class="seg-tab ' + (ui.exportScope === 'all' ? 'active' : '') + '">All (' + res.allCount + ')</button>' +
                '</div>' +
              '</div>' +
              '<div>' +
                '<label class="field-label">Account Scope</label>' +
                '<select id="export-acc-select">' + accOpts + '</select>' +
              '</div>' +
            '</div>' +

            emptySelectedWarning +

            '<div>' +
              '<label class="field-label">Export Format</label>' +
              '<div class="grid-4">' +
                '<button type="button" data-action="set-export-format" data-format="csv" class="preset-btn" style="background:' + (fmt === 'csv' ? '#1d4ed8' : 'var(--surface-2)') + ';color:' + (fmt === 'csv' ? '#fff' : 'var(--ink)') + ';">CSV (.csv)</button>' +
                '<button type="button" data-action="set-export-format" data-format="json" class="preset-btn" style="background:' + (fmt === 'json' ? '#1d4ed8' : 'var(--surface-2)') + ';color:' + (fmt === 'json' ? '#fff' : 'var(--ink)') + ';">JSON (.json)</button>' +
                '<button type="button" data-action="set-export-format" data-format="md" class="preset-btn" style="background:' + (fmt === 'md' ? '#1d4ed8' : 'var(--surface-2)') + ';color:' + (fmt === 'md' ? '#fff' : 'var(--ink)') + ';">Markdown</button>' +
                '<button type="button" data-action="set-export-format" data-format="pdf" class="preset-btn" style="background:' + (fmt === 'pdf' ? '#1d4ed8' : 'var(--surface-2)') + ';color:' + (fmt === 'pdf' ? '#fff' : 'var(--ink)') + ';">Print / PDF</button>' +
              '</div>' +
            '</div>' +

            '<label style="display:flex;align-items:center;gap:8px;font-size:11.5px;font-weight:700;cursor:pointer;padding:8px 10px;border-radius:12px;background:var(--surface-2);">' +
              '<input id="export-include-summary" type="checkbox" ' + (ui.exportIncludeSummary ? 'checked' : '') + ' />' +
              '<span>Include account names, currencies, summary totals &amp; timestamp</span>' +
            '</label>' +

            '<div class="stack-sm" style="gap:5px;">' +
              '<div class="row-between">' +
                '<span class="field-label" style="margin-bottom:0;">Preview (' + res.items.length + ' tx &bull; ' + escapeHtml(bundle.filename) + ')</span>' +
                '<span class="mono" style="font-size:10.5px;font-weight:800;color:var(--primary);">' + fmt.toUpperCase() + '</span>' +
              '</div>' +
              previewBodyHtml +
            '</div>' +

            '<div class="grid-3">' +
              '<button type="button" data-action="download-tx-export" class="btn-primary" style="padding:10px 8px;font-size:12px;">Download File</button>' +
              '<button type="button" data-action="copy-tx-export" class="btn-soft" style="padding:10px 8px;font-size:12px;border:1px solid var(--border);">Copy Text</button>' +
              '<button type="button" data-action="print-tx-statement" class="btn-soft" style="padding:10px 8px;font-size:12px;background:#ecfdf5;color:#065f46;border:1px solid #a7f3d0;">Print / PDF</button>' +
            '</div>' +
          '</div>'
        ));
      }

      /** Prints inside the app (iPhone home-screen apps cannot open pop-up windows).
       *  In the iOS print sheet, pinch out on the preview or use Share to save it as a PDF. */
      function printStatementView(bodyHtml) {
        var root = document.getElementById('print-root');
        if (!root) return;
        root.innerHTML = bodyHtml;
        document.body.classList.add('printing');
        var cleanup = function () {
          document.body.classList.remove('printing');
          root.innerHTML = '';
          window.removeEventListener('afterprint', cleanup);
        };
        window.addEventListener('afterprint', cleanup);
        setTimeout(function () {
          try {
            window.print();
          } catch (_) {
            showToast('Printing is not available here. Use Download File instead.', 'error');
          }
          // Safari does not always fire afterprint; clean up after a while regardless.
          setTimeout(cleanup, 60000);
        }, 60);
      }

      // =========================================================================
      // 6. CARD & PAYMENT APP HELPERS
      // =========================================================================
      function detectCardNetwork(digits) {
        if (!digits) return 'Card';
        if (digits.indexOf('4') === 0) return 'VISA';
        if (/^(5[1-5]|2[2-7])/.test(digits)) return 'Mastercard';
        if (/^3[47]/.test(digits)) return 'Amex';
        return 'Card';
      }

      function formatCardNumber(raw) {
        var digits = String(raw || '').replace(/\D/g, '').slice(0, 16);
        return digits.replace(/(\d{4})(?=\d)/g, '$1 ');
      }

      function formatExpiry(raw) {
        var digits = String(raw || '').replace(/\D/g, '').slice(0, 4);
        if (digits.length >= 3) return digits.slice(0, 2) + '/' + digits.slice(2);
        return digits;
      }

      function renderPaymentSystemGrid(selectedId, actionName) {
        return '<div class="wallet-grid">' + PAYMENT_SYSTEM_LIST.map(function (sys) {
          var selected = sys.id === selectedId;
          var linked = state.connectedWallets.some(function (w) { return w.providerId === sys.id; });
          return (
            '<button type="button" data-action="' + escapeHtml(actionName) + '" data-provider="' + escapeHtml(sys.id) + '" class="wallet-choice ' + (selected ? 'selected' : '') + '">' +
              '<div style="display:flex;align-items:center;gap:7px;min-width:0;">' +
                '<span class="wallet-mark" style="background:' + escapeHtml(sys.color) + ';">' + escapeHtml(sys.code) + '</span>' +
                '<div style="min-width:0;">' +
                  '<div style="font-size:12px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + escapeHtml(sys.name) + '</div>' +
                  '<div style="font-size:10px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + escapeHtml(sys.speed) + '</div>' +
                '</div>' +
              '</div>' +
              (linked ? '<span class="tag-pill" style="background:#dcfce7;color:#166534;flex-shrink:0;">Linked</span>' : '') +
            '</button>'
          );
        }).join('') + '</div>';
      }

      function renderConnectedWalletsList(returnTo) {
        var itemsHtml = state.connectedWallets.length
          ? state.connectedWallets.map(function (w) {
              var sys = PAYMENT_SYSTEMS[w.providerId] || PAYMENT_SYSTEMS.wero;
              return (
                '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px;border-radius:14px;border:1px solid var(--border);background:var(--surface-2);">' +
                  '<div style="display:flex;align-items:center;gap:8px;min-width:0;">' +
                    '<span class="wallet-mark" style="background:' + escapeHtml(sys.color) + ';">' + escapeHtml(sys.code) + '</span>' +
                    '<div style="min-width:0;">' +
                      '<div style="font-size:12px;font-weight:800;">' + escapeHtml(sys.name) + '</div>' +
                      '<div class="mono" style="font-size:11px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + escapeHtml(w.handle) + '</div>' +
                    '</div>' +
                  '</div>' +
                  '<div style="display:flex;align-items:center;gap:5px;flex-shrink:0;">' +
                    '<button type="button" data-action="quick-wallet-topup" data-provider="' + escapeHtml(sys.id) + '" class="btn-soft" style="background:#ecfdf5;color:#065f46;padding:5px 8px;font-size:11px;">+ Top Up</button>' +
                    '<button type="button" data-action="unlink-wallet" data-wallet-id="' + escapeHtml(w.id) + '" data-return-to="' + escapeHtml(returnTo) + '" aria-label="Unlink wallet" style="width:24px;height:24px;border-radius:50%;background:var(--border);color:var(--ink);font-weight:800;font-size:13px;">&times;</button>' +
                  '</div>' +
                '</div>'
              );
            }).join('')
          : '<p style="font-size:12px;color:var(--muted);text-align:center;padding:8px 0;">No payment apps linked yet.</p>';

        return (
          '<div class="stack-sm">' +
            itemsHtml +
            '<button type="button" data-action="open-link-wallet" data-return-to="' + escapeHtml(returnTo) + '" class="btn-soft" style="width:100%;padding:9px;border:1.5px dashed #93c5fd;background:#eff6ff;color:var(--primary);border-radius:13px;">' +
              '+ Link Payment App (Wero, PayPal, Apple Pay, Google Pay...)' +
            '</button>' +
          '</div>'
        );
      }

      function renderExternalCardsList(returnTo) {
        if (!state.externalCards.length) {
          return (
            '<div style="padding:12px;border-radius:14px;border:1.5px dashed var(--border);background:var(--surface-2);text-align:center;" class="stack-sm">' +
              '<p style="font-size:12px;font-weight:700;">No external cards saved</p>' +
              '<div><button type="button" data-action="open-add-card" data-return-to="' + escapeHtml(returnTo) + '" class="btn-soft" style="background:var(--primary);color:#fff;">+ Add Card</button></div>' +
            '</div>'
          );
        }

        var activeId = state.externalCards.some(function (c) { return c.id === state.selectedExternalCardId; })
          ? state.selectedExternalCardId
          : state.externalCards[0].id;

        var cardsHtml = state.externalCards.map(function (c) {
          var isSel = c.id === activeId;
          return (
            '<div data-action="select-external-card" data-card-id="' + escapeHtml(c.id) + '" data-return-to="' + escapeHtml(returnTo) + '" style="cursor:pointer;background:' + escapeHtml(c.color || '#1d4ed8') + ';color:#fff;padding:11px 13px;border-radius:15px;border:2px solid ' + (isSel ? '#34d399' : 'transparent') + ';opacity:' + (isSel ? '1' : '0.86') + ';">' +
              '<div class="row-between">' +
                '<div style="display:flex;align-items:center;gap:6px;min-width:0;">' +
                  '<span class="mono" style="padding:2px 6px;border-radius:6px;background:rgba(255,255,255,0.2);font-size:10px;font-weight:800;">' + escapeHtml(c.network) + '</span>' +
                  '<span style="font-size:12px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + escapeHtml(c.nickname) + '</span>' +
                '</div>' +
                '<div style="display:flex;align-items:center;gap:5px;flex-shrink:0;">' +
                  (isSel ? '<span class="tag-pill" style="background:#34d399;color:#064e3b;">Active</span>' : '') +
                  '<button type="button" data-action="remove-external-card" data-card-id="' + escapeHtml(c.id) + '" data-return-to="' + escapeHtml(returnTo) + '" aria-label="Remove card" style="width:22px;height:22px;border-radius:50%;background:rgba(0,0,0,0.28);color:#fff;font-weight:800;font-size:13px;">&times;</button>' +
                '</div>' +
              '</div>' +
              '<div class="mono row-between" style="margin-top:7px;font-size:11px;opacity:0.92;">' +
                '<span>&bull;&bull;&bull;&bull; ' + escapeHtml(c.last4) + '</span>' +
                '<span>EXP ' + escapeHtml(c.expiry) + '</span>' +
              '</div>' +
            '</div>'
          );
        }).join('');

        return (
          '<div class="stack-sm">' +
            cardsHtml +
            '<button type="button" data-action="open-add-card" data-return-to="' + escapeHtml(returnTo) + '" class="btn-soft" style="width:100%;padding:9px;border:1.5px dashed #93c5fd;background:#eff6ff;color:var(--primary);border-radius:13px;">+ Add Card</button>' +
          '</div>'
        );
      }

      // =========================================================================
      // 7. TAB RENDERERS: HOME, ACCOUNTS, TRANSFER, ACTIVITY
      // =========================================================================
      function renderVirtualCardBlock() {
        var vc = state.virtualCard;
        var linked = state.accounts.find(function (a) { return a.id === vc.accountId; }) || state.accounts[0];
        var pct = Math.min(100, Math.max(0, (vc.spentToday / Math.max(1, vc.dailyLimit)) * 100));

        return (
          '<section class="stack-sm">' +
            '<div class="row-between">' +
              '<div class="sec-title">Virtual Card</div>' +
              '<span class="tag-pill" style="background:' + (vc.frozen ? '#e0f2fe' : '#dcfce7') + ';color:' + (vc.frozen ? '#0369a1' : '#166534') + ';">' +
                (vc.frozen ? 'Frozen' : 'Active') +
              '</span>' +
            '</div>' +

            '<div data-action="flip-virtual-card" class="flip-scene">' +
              '<div class="flip-card ' + (vc.flipped ? 'is-flipped' : '') + '">' +
                '<div class="flip-face flip-front ' + (vc.frozen ? 'is-frozen' : '') + '">' +
                  '<div class="row-between">' +
                    '<div>' +
                      '<div style="font-size:10px;text-transform:uppercase;letter-spacing:0.06em;opacity:0.8;">JiksBank Virtual</div>' +
                      '<div style="font-size:12.5px;font-weight:700;">' + escapeHtml(linked ? linked.name : 'Main Checking') + '</div>' +
                    '</div>' +
                    '<span class="mono" style="padding:3px 8px;border-radius:8px;background:rgba(255,255,255,0.18);font-size:10.5px;font-weight:800;">' + escapeHtml(vc.network) + '</span>' +
                  '</div>' +
                  '<div>' +
                    '<div style="font-size:10px;opacity:0.78;margin-bottom:2px;">Card Number</div>' +
                    '<div class="mono" style="font-size:16px;font-weight:800;letter-spacing:0.11em;">' + escapeHtml(vc.masked) + '</div>' +
                  '</div>' +
                  '<div class="row-between" style="align-items:flex-end;font-size:11px;">' +
                    '<div>' +
                      '<div style="font-size:9px;text-transform:uppercase;opacity:0.75;">Cardholder</div>' +
                      '<div style="font-weight:700;">' + escapeHtml(vc.holder) + '</div>' +
                    '</div>' +
                    '<div style="text-align:right;">' +
                      '<div style="font-size:9px;text-transform:uppercase;opacity:0.75;">Tap to Flip</div>' +
                      '<div class="mono" style="font-weight:700;">FRONT</div>' +
                    '</div>' +
                  '</div>' +
                '</div>' +

                '<div class="flip-face flip-back">' +
                  '<div class="stripe-bar"></div>' +
                  '<div class="flip-back-inner">' +
                    '<div>' +
                      '<div style="font-size:10px;color:#93c5fd;">Card Number</div>' +
                      '<div class="mono" style="font-size:13.5px;font-weight:800;letter-spacing:0.09em;">' + escapeHtml(vc.masked) + '</div>' +
                    '</div>' +
                    '<div class="row-between">' +
                      '<div>' +
                        '<div style="font-size:10px;color:#93c5fd;">Expiry</div>' +
                        '<div class="mono" style="font-size:12px;font-weight:800;">' + escapeHtml(vc.expiry) + '</div>' +
                      '</div>' +
                      '<div style="font-size:10px;color:#93c5fd;max-width:55%;text-align:right;">Full number &amp; CVV are never stored in this app</div>' +
                    '</div>' +
                  '</div>' +
                '</div>' +
              '</div>' +
            '</div>' +

            '<div class="surface-card stack-sm">' +
              '<div class="row-between">' +
                '<div>' +
                  '<div style="font-size:12px;font-weight:800;">Card Lock Status</div>' +
                  '<div style="font-size:11px;color:var(--muted);">Freeze or unfreeze virtual card spending</div>' +
                '</div>' +
                '<button type="button" data-action="toggle-card-freeze" class="btn-soft" style="background:' + (vc.frozen ? 'var(--success)' : 'var(--surface-2)') + ';color:' + (vc.frozen ? '#ffffff' : 'var(--ink)') + ';">' +
                  (vc.frozen ? 'Unfreeze' : 'Freeze') +
                '</button>' +
              '</div>' +
              '<div style="border-top:1px solid var(--surface-2);padding-top:9px;" class="stack-sm">' +
                '<div class="row-between" style="font-size:11.5px;">' +
                  '<span style="font-weight:700;">Daily Limit</span>' +
                  '<span class="mono" style="font-weight:800;color:var(--primary);">' + escapeHtml(formatMoney(vc.dailyLimit, linked ? linked.currency : 'USD')) + '</span>' +
                '</div>' +
                '<input id="vc-limit-slider" type="range" min="200" max="5000" step="50" value="' + escapeHtml(vc.dailyLimit) + '" style="padding:0;border:none;background:transparent;box-shadow:none;accent-color:var(--primary);" />' +
                '<div class="mono row-between" style="font-size:10.5px;color:var(--muted);">' +
                  '<span>Spent today: ' + escapeHtml(formatMoney(vc.spentToday, linked ? linked.currency : 'USD')) + '</span>' +
                  '<span>' + Math.round(pct) + '%</span>' +
                '</div>' +
              '</div>' +
            '</div>' +
          '</section>'
        );
      }

      function renderHome() {
        var totalUsd = getCombinedBalance(state);
        var recent = state.transactions.slice(0, 6);

        var stripHtml = state.accounts.map(function (acc) {
          return (
            '<div data-action="open-account-detail" data-id="' + escapeHtml(acc.id) + '" class="acc-tile" style="background:' + escapeHtml(acc.theme || ACCOUNT_THEMES[0]) + ';">' +
              '<div class="row-between">' +
                '<span class="tag-pill" style="background:rgba(255,255,255,0.2);color:#fff;">' + escapeHtml(acc.currency) + '</span>' +
                (acc.frozen ? '<span class="tag-pill" style="background:rgba(14,165,233,0.35);color:#e0f2fe;">Frozen</span>' : '') +
              '</div>' +
              '<div style="margin:8px 0;">' +
                '<div style="font-size:12px;font-weight:700;opacity:0.9;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + escapeHtml(acc.name) + '</div>' +
                '<div class="mono" style="font-size:14px;font-weight:800;margin-top:2px;">' + (state.hideBalances ? '&bull;&bull;&bull;&bull;&bull;&bull;' : escapeHtml(formatMoney(acc.balance, acc.currency))) + '</div>' +
              '</div>' +
              '<div style="font-size:10.5px;opacity:0.82;">' + escapeHtml(acc.apy) + '</div>' +
            '</div>'
          );
        }).join('');

        var recentHtml = recent.length
          ? recent.map(function (tx) {
              var pos = tx.amount >= 0;
              var st = getCategoryStyle(tx.category);
              return (
                '<div data-action="inspect-tx" data-tx-id="' + escapeHtml(tx.id) + '" class="ledger-row">' +
                  '<div style="display:flex;align-items:center;gap:9px;min-width:0;">' +
                    '<div class="cat-badge-icon" style="background:' + st.bg + ';color:' + st.text + ';">' + escapeHtml(st.icon) + '</div>' +
                    '<div style="min-width:0;">' +
                      '<div style="font-size:12px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + escapeHtml(tx.title) + '</div>' +
                      '<div style="font-size:10.5px;color:var(--muted);">' + escapeHtml(tx.category) + ' &bull; ' + escapeHtml(tx.date) + '</div>' +
                    '</div>' +
                  '</div>' +
                  '<span class="mono" style="font-size:12px;font-weight:800;color:' + (pos ? 'var(--success)' : 'var(--danger)') + ';flex-shrink:0;">' +
                    (pos ? '+' : '') + escapeHtml(formatMoney(tx.amount, tx.currency)) +
                  '</span>' +
                '</div>'
              );
            }).join('')
          : '<p style="font-size:12px;color:var(--muted);text-align:center;padding:10px 0;">No transactions yet.</p>';

        return (
          '<section class="balance-hero">' +
            '<div class="row-between" style="align-items:flex-start;">' +
              '<div>' +
                '<div style="font-size:10.5px;text-transform:uppercase;letter-spacing:0.06em;color:#94a3b8;font-weight:700;">Total Combined Balance (' + escapeHtml(state.baseCurrency) + (state.accounts.some(function (a) { return a.currency !== state.baseCurrency; }) ? ', approx.' : '') + ')</div>' +
                '<div class="balance-val mono">' + (state.hideBalances ? '&bull;&bull;&bull;&bull;&bull;&bull;' : escapeHtml(formatMoney(totalUsd, state.baseCurrency))) + '</div>' +
              '</div>' +
              '<button type="button" data-action="toggle-hide-balances" style="padding:5px 10px;border-radius:10px;background:rgba(255,255,255,0.14);color:#fff;font-size:11px;font-weight:700;">' +
                (state.hideBalances ? 'Show' : 'Hide') +
              '</button>' +
            '</div>' +

            '<div class="quick-grid-4">' +
              '<button type="button" data-action="open-deposit" class="quick-action-btn" style="background:#10b981;color:#022c22;">+ Deposit</button>' +
              '<button type="button" data-action="switch-tab" data-tab="transfer" class="quick-action-btn" style="background:#3b82f6;color:#ffffff;">Transfer</button>' +
              '<button type="button" data-action="open-sim-tx" data-preset="cat_groceries" class="quick-action-btn" style="background:#0ea5e9;color:#ffffff;">+ Add Tx</button>' +
              '<button type="button" data-action="open-new-account" class="quick-action-btn" style="background:rgba(255,255,255,0.16);color:#ffffff;">+ Account</button>' +
            '</div>' +
          '</section>' +

          '<section class="stack-sm">' +
            '<div class="row-between">' +
              '<div class="sec-title">Your Accounts</div>' +
              '<button type="button" data-action="switch-tab" data-tab="accounts" style="font-size:11.5px;font-weight:700;color:var(--primary);">All Accounts</button>' +
            '</div>' +
            '<div class="h-strip">' + stripHtml + '</div>' +
          '</section>' +

          (state.isDemo ? renderVirtualCardBlock() : '') +

          '<section class="surface-card stack-sm">' +
            '<div class="row-between">' +
              '<div class="sec-title">Recent Activity</div>' +
              '<button type="button" data-action="switch-tab" data-tab="activity" style="font-size:11.5px;font-weight:700;color:var(--primary);">See All</button>' +
            '</div>' +
            '<div>' + recentHtml + '</div>' +
          '</section>'
        );
      }

      function renderAccounts() {
        var listHtml = state.accounts.map(function (acc) {
          var refCode = acc.iban || acc.accountNumber || '';
          return (
            '<div data-action="open-account-detail" data-id="' + escapeHtml(acc.id) + '" class="surface-card stack-sm" style="cursor:pointer;">' +
              '<div class="row-between">' +
                '<div style="display:flex;align-items:center;gap:9px;min-width:0;">' +
                  '<div class="mono" style="width:38px;height:38px;border-radius:12px;background:' + escapeHtml(acc.theme || ACCOUNT_THEMES[0]) + ';color:#fff;font-size:11px;font-weight:800;display:flex;align-items:center;justify-content:center;flex-shrink:0;">' + escapeHtml(acc.currency) + '</div>' +
                  '<div style="min-width:0;">' +
                    '<div style="font-size:13px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + escapeHtml(acc.name) + '</div>' +
                    '<div style="font-size:11px;color:var(--muted);">' + escapeHtml(acc.type) + ' &bull; ' + escapeHtml(acc.apy) + '</div>' +
                  '</div>' +
                '</div>' +
                '<div style="text-align:right;flex-shrink:0;">' +
                  '<div class="mono" style="font-size:13.5px;font-weight:800;">' + (state.hideBalances ? '&bull;&bull;&bull;&bull;&bull;&bull;' : escapeHtml(formatMoney(acc.balance, acc.currency))) + '</div>' +
                  '<div style="font-size:10.5px;font-weight:700;color:' + (acc.frozen ? 'var(--accent)' : 'var(--success)') + ';">' + (acc.frozen ? 'Frozen' : 'Active') + '</div>' +
                '</div>' +
              '</div>' +
              '<div class="row-between" style="border-top:1px solid var(--surface-2);padding-top:7px;font-size:11px;color:var(--muted);">' +
                '<span class="mono" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + escapeHtml(refCode) + '</span>' +
                '<span style="color:var(--primary);font-weight:700;flex-shrink:0;">Manage &rarr;</span>' +
              '</div>' +
            '</div>'
          );
        }).join('');

        return (
          '<section class="stack-md">' +
            '<div class="row-between">' +
              '<div>' +
                '<div class="sec-title" style="font-size:15.5px;">Accounts &amp; Wallets</div>' +
                '<div class="sec-sub">Open accounts, link payment apps &amp; external cards</div>' +
              '</div>' +
              '<button type="button" data-action="open-new-account" class="btn-soft" style="background:var(--primary);color:#fff;">+ Open Account</button>' +
            '</div>' +

            '<div class="stack-sm">' + listHtml + '</div>' +

            '<div class="surface-card stack-sm">' +
              '<div class="row-between">' +
                '<div>' +
                  '<div class="sec-title">Connected Payment Apps</div>' +
                  '<div class="sec-sub">Wero, PayPal, Apple Pay, Google Pay, Revolut &amp; more</div>' +
                '</div>' +
                '<span class="tag-pill" style="background:#eff6ff;color:var(--primary);">' + state.connectedWallets.length + '</span>' +
              '</div>' +
              renderConnectedWalletsList('accounts') +
            '</div>' +

            '<div class="surface-card stack-sm">' +
              '<div class="row-between">' +
                '<div>' +
                  '<div class="sec-title">Saved External Cards</div>' +
                  '<div class="sec-sub">Used for Debit Card top-ups</div>' +
                '</div>' +
                '<span class="tag-pill" style="background:var(--surface-2);color:var(--ink);">' + state.externalCards.length + '</span>' +
              '</div>' +
              renderExternalCardsList('accounts') +
            '</div>' +
          '</section>'
        );
      }

      // -------------------------------------------------------------------------
      // Previous recipients, collected from the ledger (people and companies you paid).
      // -------------------------------------------------------------------------
      var IBAN_RE = /\b([A-Z]{2}\d{2}(?:\s?[A-Z0-9]){11,30})\b/;

      function findIban(text) {
        var m = String(text || '').toUpperCase().match(IBAN_RE);
        if (!m) return '';
        var iban = m[1].replace(/\s+/g, '');
        return iban.length >= 15 && iban.length <= 34 ? iban : '';
      }

      function formatIban(iban) {
        return String(iban || '').replace(/\s+/g, '').replace(/(.{4})/g, '$1 ').trim();
      }

      /** A made-up German IBAN with correct check digits (passes IBAN validation, belongs to nobody known). */
      function makeFakeIban() {
        var digits = new Uint8Array(18);
        crypto.getRandomValues(digits);
        var bban = Array.prototype.map.call(digits, function (d) { return String(d % 10); }).join('');
        if (bban[0] === '0') bban = '1' + bban.slice(1); // bank codes never start with 0
        // Check digits: move "DE00" to the end, letters to numbers (D=13, E=14), 98 - (value mod 97).
        var rearranged = bban + '131400';
        var rem = 0;
        for (var i = 0; i < rearranged.length; i++) rem = (rem * 10 + Number(rearranged[i])) % 97;
        var check = String(98 - rem);
        if (check.length < 2) check = '0' + check;
        return 'DE' + check + bban;
      }

      function recipientKey(name) {
        return window.JBCsv.norm(name).replace(/[^a-z0-9&]+/g, ' ').trim();
      }

      // Your own simulated top-ups are not "people who paid you".
      var OWN_TOPUP_RE = /^(deposit\b|card top-up|mobile check|[\w ]+ top-up \()/i;

      function getLedgerRecipients(dir) {
        var incoming = dir === 'in';
        var byKey = {};
        var list = [];
        state.transactions.forEach(function (tx) {
          var amt = Number(tx.amount);
          if (incoming ? !(amt > 0) : !(amt < 0)) return;
          if (tx.subtitle === 'Internal Account Transfer') return;
          if (incoming && OWN_TOPUP_RE.test(String(tx.title || ''))) return;
          var name = String(tx.title || '').replace(incoming ? /^(Transfer from|Bank credit from)\s+/i : /^Transfer to\s+/i, '').replace(/\s+/g, ' ').trim();
          var key = recipientKey(name);
          if (!key) return;
          var t = Number(tx.ts) || txTimestamp(tx) || 0;
          var r = byKey[key];
          if (!r) {
            r = byKey[key] = { key: key, name: name, count: 0, total: 0, lastTs: -1, lastAmount: 0, currency: tx.currency, accountId: tx.accountId, iban: '', cats: {} };
            list.push(r);
          }
          r.count++;
          r.total += Math.abs(convertCurrency(Number(tx.amount), tx.currency, state.baseCurrency));
          var cat = tx.category || 'General';
          r.cats[cat] = (r.cats[cat] || 0) + 1;
          var iban = findIban(tx.subtitle) || findIban(tx.note);
          if (t > r.lastTs) {
            r.lastTs = t;
            r.name = name;
            r.lastAmount = Math.abs(Number(tx.amount));
            r.currency = tx.currency;
            r.accountId = tx.accountId;
            if (iban) r.iban = iban;
          } else if (iban && !r.iban) {
            r.iban = iban;
          }
        });
        list.forEach(function (r) {
          r.category = Object.keys(r.cats).sort(function (a, b) { return r.cats[b] - r.cats[a]; })[0] || 'General';
        });
        return list.sort(function (a, b) { return (b.lastTs - a.lastTs) || (b.count - a.count); });
      }

      function renderPayerList() { return renderRecipientList('in'); }

      function renderRecipientList(dir) {
        var incoming = dir === 'in';
        var search = incoming ? ui.payerSearch : ui.recipientSearch;
        var pickedKey = incoming ? ui.payerKey : ui.extRecKey;
        var all = getLedgerRecipients(dir);
        var q = recipientKey(search || '');
        var hits = q
          ? all.filter(function (r) { return r.key.indexOf(q) >= 0 || (r.iban && r.iban.toLowerCase().indexOf(q.replace(/\s/g, '')) >= 0); })
          : all;
        if (!all.length) {
          return incoming
            ? '<p style="font-size:11.5px;color:var(--muted);">Nobody has paid you in your ledger yet. Import a bank or PayPal CSV first, or type a payer below.</p>'
            : '<p style="font-size:11.5px;color:var(--muted);">No recipients in your ledger yet. Import a bank or PayPal CSV first, or type a new recipient below.</p>';
        }
        if (!hits.length) {
          return '<p style="font-size:11.5px;color:var(--muted);">No previous ' + (incoming ? 'payer' : 'recipient') + ' matches &ldquo;' + escapeHtml(search) + '&rdquo;. Type the details below' + (incoming ? ' for someone new.' : ' to pay someone new.') + '</p>';
        }
        var shown = hits.slice(0, 6);
        return shown.map(function (r) {
          var st = getCategoryStyle(r.category);
          var sel = pickedKey === r.key;
          return (
            '<button type="button" data-action="' + (incoming ? 'pick-payer' : 'pick-recipient') + '" data-key="' + escapeHtml(r.key) + '" class="recipient-row' + (sel ? ' is-selected' : '') + '">' +
              '<span class="cat-badge-icon" style="width:30px;height:30px;background:' + st.bg + ';color:' + st.text + ';">' + escapeHtml(st.icon) + '</span>' +
              '<span class="recipient-main">' +
                '<span class="recipient-name">' + escapeHtml(r.name) + '</span>' +
                '<span class="recipient-meta">' + r.count + (incoming ? ' credit' : ' payment') + (r.count === 1 ? '' : 's') + ' &bull; last ' +
                  (incoming ? '+' : '') +
                  escapeHtml(formatMoney(r.lastAmount, r.currency)) + ' on ' + escapeHtml(r.lastTs > 0 ? formatDateLabel(r.lastTs) : '–') +
                  (r.iban ? ' &bull; ' + escapeHtml(r.iban.slice(0, 4)) + '…' + escapeHtml(r.iban.slice(-4)) : '') +
                '</span>' +
              '</span>' +
              (sel ? '<span class="recipient-check">&#10003;</span>' : '') +
            '</button>'
          );
        }).join('') +
        (hits.length > shown.length ? '<div style="font-size:10.5px;color:var(--muted);text-align:center;">' + (hits.length - shown.length) + ' more &mdash; type a name to narrow down</div>' : '');
      }

      function transferCategoryOptions(selected) {
        var labels = [];
        state.categories.forEach(function (c) { if (c.type !== 'credit' && labels.indexOf(c.label) < 0) labels.push(c.label); });
        ['General', 'Transfer'].forEach(function (l) { if (labels.indexOf(l) < 0) labels.push(l); });
        if (selected && labels.indexOf(selected) < 0) labels.push(selected);
        return labels.map(function (l) {
          var st = getCategoryStyle(l);
          return '<option value="' + escapeHtml(l) + '" ' + (l === selected ? 'selected' : '') + '>' + escapeHtml(st.icon + ' ' + l) + '</option>';
        }).join('');
      }

      function creditCategoryOptions(selected) {
        var labels = [];
        state.categories.forEach(function (c) { if (c.type !== 'debit' && labels.indexOf(c.label) < 0) labels.push(c.label); });
        ['Deposit', 'Transfer', 'General'].forEach(function (l) { if (labels.indexOf(l) < 0) labels.push(l); });
        if (categoryExists('Friends & Family') && labels.indexOf('Friends & Family') < 0) labels.push('Friends & Family');
        if (selected && labels.indexOf(selected) < 0) labels.push(selected);
        return labels.map(function (l) {
          var st = getCategoryStyle(l);
          return '<option value="' + escapeHtml(l) + '" ' + (l === selected ? 'selected' : '') + '>' + escapeHtml(st.icon + ' ' + l) + '</option>';
        }).join('');
      }

      function defaultTransferCategory() {
        return categoryExists('Friends & Family') ? 'Friends & Family' : 'General';
      }

      function renderTransfer() {
        var multiAcc = state.accounts.length >= 2;
        var mode = state.transferMode || 'internal';
        if (mode === 'internal' && !multiAcc) {
          mode = 'wallets';
        }

        var fromId = state.accounts.some(function (a) { return a.id === ui.transferFromId; })
          ? ui.transferFromId
          : (state.accounts[0] ? state.accounts[0].id : '');
        var fromAcc = state.accounts.find(function (a) { return a.id === fromId; }) || state.accounts[0];

        var fromOpts = state.accounts.map(function (a) {
          return '<option value="' + escapeHtml(a.id) + '" ' + (a.id === fromId ? 'selected' : '') + '>' +
            escapeHtml(a.name) + ' (' + escapeHtml(formatMoney(a.balance, a.currency)) + ')</option>';
        }).join('');

        var bodyFields = '';

        if (mode === 'internal') {
          var destList = state.accounts.filter(function (a) { return a.id !== fromId; });
          var destOpts = destList.map(function (a) {
            return '<option value="' + escapeHtml(a.id) + '">' + escapeHtml(a.name) + ' (' + escapeHtml(formatMoney(a.balance, a.currency)) + ')</option>';
          }).join('');

          bodyFields = (
            '<div>' +
              '<label class="field-label">From Account</label>' +
              '<select id="tr-from-acc">' + fromOpts + '</select>' +
            '</div>' +
            '<div>' +
              '<label class="field-label">To Account (Same Account Excluded)</label>' +
              '<select id="tr-to-acc">' + destOpts + '</select>' +
            '</div>' +
            '<div id="tr-fx-box" class="hidden" style="padding:9px 11px;border-radius:12px;background:#eff6ff;border:1px solid #bfdbfe;font-size:11.5px;font-weight:700;color:var(--primary-dark);"></div>'
          );
        } else if (mode === 'external') {
          var notice = !multiAcc
            ? '<div style="padding:9px 11px;border-radius:12px;background:#fef3c7;color:#78350f;font-size:11px;font-weight:700;">Open a second account to unlock My Accounts transfers.</div>'
            : '';

          bodyFields = (
            notice +
            '<div>' +
              '<label class="field-label">From Account</label>' +
              '<select id="tr-from-acc">' + fromOpts + '</select>' +
            '</div>' +
            '<div class="stack-sm">' +
              '<label class="field-label" for="tr-rec-search" style="margin-bottom:0;">Pay someone from your ledger</label>' +
              '<input id="tr-rec-search" type="search" autocomplete="off" value="' + escapeHtml(ui.recipientSearch) + '" placeholder="Search ' + getLedgerRecipients().length + ' previous recipients…" />' +
              '<div id="tr-rec-list" class="stack-sm" style="gap:6px;">' + renderRecipientList() + '</div>' +
            '</div>' +
            '<div class="grid-2">' +
              '<div>' +
                '<label class="field-label">Recipient Name</label>' +
                '<input id="tr-rec-name" type="text" required value="' + escapeHtml(ui.extRecName) + '" placeholder="e.g., Jordan Taylor" />' +
              '</div>' +
              '<div>' +
                '<label class="field-label" for="tr-rec-cat">Category</label>' +
                '<select id="tr-rec-cat">' + transferCategoryOptions(ui.extRecCat || defaultTransferCategory()) + '</select>' +
              '</div>' +
            '</div>' +
            '<div>' +
              '<label class="field-label">Recipient IBAN / Account Number (Optional)</label>' +
              '<div style="display:flex;gap:6px;">' +
                '<input id="tr-rec-iban" type="text" class="mono" style="flex:1;min-width:0;" value="' + escapeHtml(ui.extRecIban ? formatIban(ui.extRecIban) : '') + '" placeholder="e.g., DE89 5005 0000 0099 8877 66" />' +
                '<button type="button" data-action="fake-iban" class="btn-soft" style="flex-shrink:0;font-size:11px;padding:6px 10px;" title="Fill in a made-up IBAN">&#127922; Fake IBAN</button>' +
              '</div>' +
            '</div>' +
            '<div class="sim-note">&#9432; This records the transfer in JiksBank and lowers the account balance. It does not send real money.</div>'
          );
        } else {
          var sys = PAYMENT_SYSTEMS[ui.transferProviderId] || PAYMENT_SYSTEMS.wero;
          var linked = state.connectedWallets.find(function (w) { return w.providerId === sys.id; });

          var quickChips = sys.contacts.map(function (ct) {
            return '<button type="button" data-action="fill-tr-contact" data-name="' + escapeHtml(ct.name) + '" data-handle="' + escapeHtml(ct.handle) + '" class="btn-soft" style="font-size:10.5px;padding:5px 8px;">' + escapeHtml(ct.name) + '</button>';
          }).join('');

          var selfChip = linked
            ? '<button type="button" data-action="fill-tr-contact" data-name="My ' + escapeHtml(sys.name) + '" data-handle="' + escapeHtml(linked.handle) + '" class="btn-soft" style="background:' + escapeHtml(sys.softBg) + ';color:' + escapeHtml(sys.softText) + ';font-size:10.5px;padding:5px 8px;">My ' + escapeHtml(sys.name) + '</button>'
            : '';

          bodyFields = (
            '<div>' +
              '<label class="field-label">Payment System</label>' +
              renderPaymentSystemGrid(sys.id, 'pick-tr-provider') +
            '</div>' +
            '<div>' +
              '<label class="field-label">From JiksBank Account</label>' +
              '<select id="tr-from-acc">' + fromOpts + '</select>' +
            '</div>' +
            '<div>' +
              '<label class="field-label">' + escapeHtml(sys.fieldLabel) + '</label>' +
              '<input id="tr-wallet-handle" type="text" required value="' + escapeHtml(ui.transferHandle) + '" placeholder="' + escapeHtml(sys.placeholder) + '" />' +
              '<div style="display:flex;flex-wrap:wrap;gap:5px;margin-top:6px;">' + selfChip + quickChips + '</div>' +
            '</div>' +
            '<div>' +
              '<label class="field-label">Recipient Name (Optional)</label>' +
              '<input id="tr-wallet-name" type="text" value="' + escapeHtml(ui.transferRecipientName) + '" placeholder="e.g., Lukas Weber" />' +
            '</div>'
          );
        }

        return (
          '<section class="stack-md">' +
            '<div>' +
              '<div class="sec-title" style="font-size:15.5px;">Transfer Money</div>' +
              '<div class="sec-sub">Between accounts, bank recipients, or Wero / PayPal / Wallets</div>' +
            '</div>' +

            '<div class="seg-group" style="grid-template-columns:repeat(3,1fr);">' +
              '<button type="button" data-action="set-tr-mode" data-mode="internal" ' + (!multiAcc ? 'disabled' : '') + ' class="seg-tab ' + (mode === 'internal' ? 'active' : '') + '">My Accounts</button>' +
              '<button type="button" data-action="set-tr-mode" data-mode="external" class="seg-tab ' + (mode === 'external' ? 'active' : '') + '">Bank Recipient</button>' +
              '<button type="button" data-action="set-tr-mode" data-mode="wallets" class="seg-tab ' + (mode === 'wallets' ? 'active' : '') + '">Wero / PayPal</button>' +
            '</div>' +

            '<form id="transfer-form" class="surface-card stack-md">' +
              bodyFields +
              '<div>' +
                '<div class="row-between" style="margin-bottom:5px;">' +
                  '<label class="field-label" style="margin-bottom:0;">Amount</label>' +
                  '<span id="tr-curr-badge" class="mono" style="font-size:11px;font-weight:800;color:var(--primary);">' + escapeHtml(fromAcc ? fromAcc.currency : 'USD') + '</span>' +
                '</div>' +
                '<input id="tr-amount" type="number" step="0.01" min="0.01" required value="' + escapeHtml(ui.transferAmount) + '" placeholder="0.00" class="mono" style="font-size:17px;font-weight:800;" />' +
                '<div class="grid-4" style="margin-top:6px;">' +
                  [25, 100, 250, 500].map(function (amt) {
                    return '<button type="button" data-action="fill-amount" data-target="tr-amount" data-amount="' + amt + '" class="preset-btn mono">' + amt + '</button>';
                  }).join('') +
                '</div>' +
                '<div id="tr-bal-preview" class="tr-bal" aria-live="polite"></div>' +
              '</div>' +
              '<div>' +
                '<label class="field-label">Note (Optional)</label>' +
                '<input id="tr-memo" type="text" value="' + escapeHtml(ui.transferMemo) + '" placeholder="e.g., Shared dinner or transfer" />' +
              '</div>' +
              '<button type="submit" class="btn-primary">' + (mode === 'external' ? 'Record Bank Transfer' : 'Send Transfer') + '</button>' +
            '</form>' +
          '</section>'
        );
      }

      function renderActivity() {
        var f = state.filters;
        var filtered = getFilteredActivityTransactions();

        var selectedMap = {};
        state.selectedTxIds.forEach(function (id) { selectedMap[id] = true; });
        var selCount = state.selectedTxIds.length;

        var allVisibleSelected = filtered.length > 0 && filtered.every(function (tx) { return Boolean(selectedMap[tx.id]); });

        var accOpts = '<option value="ALL" ' + (f.accountId === 'ALL' ? 'selected' : '') + '>All Accounts</option>' +
          state.accounts.map(function (a) {
            return '<option value="' + escapeHtml(a.id) + '" ' + (f.accountId === a.id ? 'selected' : '') + '>' + escapeHtml(a.name) + '</option>';
          }).join('');

        var isDash = ui.activityView === 'dashboard';
        var viewSwitch =
          '<div class="seg-group activity-switch" style="grid-template-columns:1fr 1fr;">' +
            '<button type="button" data-action="activity-view" data-view="ledger" class="seg-tab ' + (isDash ? '' : 'active') + '">&#9776; Ledger</button>' +
            '<button type="button" data-action="activity-view" data-view="dashboard" class="seg-tab ' + (isDash ? 'active' : '') + '">&#128202; Dashboard</button>' +
          '</div>';
        if (isDash) return viewSwitch + renderDashboard(accOpts);

        var filterCatLabels = ['ALL'];
        state.categories.forEach(function (c) {
          if (filterCatLabels.indexOf(c.label) < 0) filterCatLabels.push(c.label);
        });
        ['General', 'Deposit', 'Transfer'].forEach(function (extraCat) {
          if (filterCatLabels.indexOf(extraCat) < 0) filterCatLabels.push(extraCat);
        });
        state.transactions.forEach(function (t) {
          if (t.category && filterCatLabels.indexOf(t.category) < 0) filterCatLabels.push(t.category);
        });

        var catSelectOpts = filterCatLabels.map(function (c) {
          return '<option value="' + escapeHtml(c) + '" ' + (f.category === c ? 'selected' : '') + '>' + (c === 'ALL' ? 'All Categories' : escapeHtml(c)) + '</option>';
        }).join('');

        var txListHtml = filtered.length
          ? filtered.map(function (tx) {
              var pos = tx.amount >= 0;
              var isChecked = Boolean(selectedMap[tx.id]);
              var acc = state.accounts.find(function (a) { return a.id === tx.accountId; });
              var st = getCategoryStyle(tx.category);
              return (
                '<div data-action="inspect-tx" data-tx-id="' + escapeHtml(tx.id) + '" class="ledger-row ' + (isChecked ? 'is-selected' : '') + '">' +
                  '<div style="display:flex;align-items:flex-start;gap:7px;min-width:0;">' +
                    '<label data-action="toggle-tx-check-label" class="tx-check-wrap">' +
                      '<input type="checkbox" data-action="toggle-tx-select" data-tx-id="' + escapeHtml(tx.id) + '" ' + (isChecked ? 'checked' : '') + ' aria-label="Select transaction" />' +
                    '</label>' +
                    '<div class="cat-badge-icon" style="background:' + st.bg + ';color:' + st.text + ';">' + escapeHtml(st.icon) + '</div>' +
                    '<div style="min-width:0;">' +
                      '<div style="font-size:12px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + escapeHtml(tx.title) + '</div>' +
                      '<div style="font-size:10.5px;color:var(--muted);">' + escapeHtml(acc ? acc.name : 'Account') + ' &bull; ' + escapeHtml(tx.date) + '</div>' +
                    '</div>' +
                  '</div>' +
                  '<div style="text-align:right;flex-shrink:0;">' +
                    '<div class="mono" style="font-size:12px;font-weight:800;color:' + (pos ? 'var(--success)' : 'var(--danger)') + ';">' +
                      (pos ? '+' : '') + escapeHtml(formatMoney(tx.amount, tx.currency)) +
                    '</div>' +
                    '<span class="tag-pill" style="background:' + st.bg + ';color:' + st.text + ';margin-top:3px;">' + escapeHtml(tx.category) + '</span>' +
                  '</div>' +
                '</div>'
              );
            }).join('')
          : '<p style="font-size:12px;color:var(--muted);text-align:center;padding:18px 0;">No transactions match your filter.</p>';

        return (
          viewSwitch +
          '<button type="button" data-action="open-csv-import" data-id="' + escapeHtml(f.accountId !== 'ALL' ? f.accountId : '') + '" class="btn-soft" style="width:100%;padding:11px;border:1.5px dashed #93c5fd;background:#eff6ff;color:var(--primary);border-radius:14px;">' +
            '&#8681; Import Transactions From Bank CSV' +
          '</button>' +

          '<section id="tx-selection-export-bar" class="surface-card stack-sm" style="background:#f8fafc;border-color:#cbd5e1;">' +
            '<div class="row-between">' +
              '<div style="display:flex;align-items:center;gap:6px;">' +
                '<span class="tag-pill mono" style="background:#dbeafe;color:#1e40af;font-size:11px;">' + selCount + ' selected</span>' +
                '<span style="font-size:11px;color:var(--muted);">of ' + state.transactions.length + ' total</span>' +
              '</div>' +
              '<button type="button" data-action="open-export-tx" class="btn-soft" style="background:var(--primary);color:#ffffff;padding:6px 11px;font-size:11.5px;">' +
                'Export Tx (' + (selCount > 0 ? 'Selected' : 'All') + ')' +
              '</button>' +
            '</div>' +

            '<div class="row-between" style="flex-wrap:wrap;gap:6px;">' +
              '<div style="display:flex;gap:5px;">' +
                '<button type="button" data-action="select-all-visible-tx" class="btn-soft" style="padding:5px 9px;font-size:10.5px;background:#ffffff;border:1px solid var(--border);">' +
                  (allVisibleSelected ? 'Deselect All (' + filtered.length + ')' : 'Select All (' + filtered.length + ')') +
                '</button>' +
                '<button type="button" data-action="clear-selected-tx" ' + (selCount === 0 ? 'disabled' : '') + ' class="btn-soft" style="padding:5px 9px;font-size:10.5px;background:#ffffff;border:1px solid var(--border);">' +
                  'Clear Selection' +
                '</button>' +
              '</div>' +
              '<div style="display:flex;gap:4px;">' +
                '<button type="button" data-action="quick-export-fmt" data-format="csv" class="preset-btn" style="padding:5px 7px;background:#ffffff;border:1px solid var(--border);">CSV</button>' +
                '<button type="button" data-action="quick-export-fmt" data-format="json" class="preset-btn" style="padding:5px 7px;background:#ffffff;border:1px solid var(--border);">JSON</button>' +
                '<button type="button" data-action="quick-export-fmt" data-format="md" class="preset-btn" style="padding:5px 7px;background:#ffffff;border:1px solid var(--border);">MD</button>' +
                '<button type="button" data-action="quick-export-fmt" data-format="pdf" class="preset-btn" style="padding:5px 7px;background:#ffffff;border:1px solid var(--border);">PDF</button>' +
              '</div>' +
            '</div>' +
          '</section>' +

          '<section class="stack-sm">' +
            '<div class="grid-2">' +
              '<input id="act-search" type="search" value="' + escapeHtml(f.search) + '" placeholder="Search activity..." />' +
              '<select id="act-acc-filter">' + accOpts + '</select>' +
            '</div>' +
            '<div class="grid-2">' +
              '<select id="act-cat-filter">' + catSelectOpts + '</select>' +
              '<div class="seg-group" style="grid-template-columns:repeat(3,1fr);">' +
                '<button type="button" data-action="set-tx-type-filter" data-tx-type="ALL" class="seg-tab ' + (f.txType === 'ALL' ? 'active' : '') + '">All</button>' +
                '<button type="button" data-action="set-tx-type-filter" data-tx-type="DEBIT" class="seg-tab ' + (f.txType === 'DEBIT' ? 'active' : '') + '">Debits</button>' +
                '<button type="button" data-action="set-tx-type-filter" data-tx-type="CREDIT" class="seg-tab ' + (f.txType === 'CREDIT' ? 'active' : '') + '">Credits</button>' +
              '</div>' +
            '</div>' +
            '<div class="ledger-sort">' +
              '<label for="act-sort">&#8693; Sort</label>' +
              '<select id="act-sort" aria-label="Sort transactions">' +
                LEDGER_SORTS.map(function (o) {
                  return '<option value="' + o[0] + '" ' + ((f.sort || 'date_desc') === o[0] ? 'selected' : '') + '>' + o[1] + '</option>';
                }).join('') +
              '</select>' +
              ((f.sort || 'date_desc') !== 'date_desc'
                ? '<button type="button" data-action="reset-ledger-sort" class="ledger-sort-reset">Reset</button>'
                : '') +
            '</div>' +
          '</section>' +

          '<section class="surface-card">' +
            '<div class="row-between" style="margin-bottom:4px;">' +
              '<div style="font-size:10.5px;font-weight:800;text-transform:uppercase;color:var(--muted);">Ledger (' + filtered.length + ')</div>' +
              (filtered.length
                ? '<label class="select-all-filtered">' +
                    '<input type="checkbox" data-action="select-all-visible-tx" ' + (allVisibleSelected ? 'checked' : '') + ' aria-label="Select all filtered transactions" />' +
                    '<span>' + (allVisibleSelected ? 'All ' + filtered.length + ' selected' : 'Select all ' + filtered.length) + '</span>' +
                  '</label>'
                : '') +
            '</div>' +
            '<div>' + txListHtml + '</div>' +
          '</section>'
        );
      }

      // =========================================================================
      // 7b. ACTIVITY DASHBOARD (charts drawn as plain SVG, no outside libraries)
      // =========================================================================
      var DASH_PERIODS = [['1M', '1M'], ['3M', '3M'], ['6M', '6M'], ['12M', '1Y'], ['ALL', 'All']];
      var MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      var WEEKDAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
      var WEEKDAY_PLURAL = ['Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays', 'Sundays'];
      var DAY_MS = 86400000;

      function dashTs(tx) {
        return Number(tx.ts) || txTimestamp(tx) || todayTs();
      }

      function dashMoney(v) {
        return formatMoney(v, state.baseCurrency);
      }

      /** Short axis labels: €950, €1.2k, €15k. */
      function dashCompact(v) {
        var sym = CURRENCY_SYMBOL[state.baseCurrency] || '';
        var a = Math.abs(v);
        var sign = v < -1e-9 ? '-' : '';
        if (a >= 10000) return sign + sym + Math.round(a / 1000) + 'k';
        if (a >= 1000) return sign + sym + (a / 1000).toFixed(1).replace(/\.0$/, '') + 'k';
        return sign + sym + Math.round(a);
      }

      /** A round number (1, 2, 2.5, 5 × 10^n) at or above v. */
      function dashNice(v) {
        if (!(v > 0)) return 1;
        var p = Math.pow(10, Math.floor(Math.log(v) / Math.LN10));
        var steps = [1, 2, 2.5, 5, 10];
        for (var i = 0; i < steps.length; i++) {
          if (steps[i] * p >= v - 1e-9) return steps[i] * p;
        }
        return 10 * p;
      }

      function dashMonthLabel(ts, withYear) {
        var d = new Date(ts);
        return MONTH_NAMES[d.getUTCMonth()] + (withYear ? ' ' + d.getUTCFullYear() : '');
      }

      function dashDayLabel(ts) {
        var d = new Date(ts);
        return MONTH_NAMES[d.getUTCMonth()] + ' ' + d.getUTCDate();
      }

      /** Rounded-top column (4px data end, flat on the baseline). */
      function dashColumn(x, y, w, h, cls) {
        if (h <= 0.5) return '';
        var r = Math.min(4, w / 2, h);
        function f(n) { return n.toFixed(1); }
        return '<path class="' + cls + '" d="M' + f(x) + ',' + f(y + h) + 'V' + f(y + r) +
          'Q' + f(x) + ',' + f(y) + ' ' + f(x + r) + ',' + f(y) + 'H' + f(x + w - r) +
          'Q' + f(x + w) + ',' + f(y) + ' ' + f(x + w) + ',' + f(y + r) + 'V' + f(y + h) + 'Z"/>';
      }

      /** Horizontal grid lines with value labels on the left. */
      function dashGrid(geo, minV, maxV) {
        var out = '';
        for (var i = 0; i <= 4; i++) {
          var v = minV + (maxV - minV) * (i / 4);
          var y = geo.top + geo.h - (geo.h * i / 4);
          out += '<line class="dash-grid' + (Math.abs(v) < 1e-6 ? ' dash-zero' : '') + '" x1="' + geo.left + '" x2="' + (geo.left + geo.w) + '" y1="' + y.toFixed(1) + '" y2="' + y.toFixed(1) + '"/>' +
            '<text class="dash-axis" x="' + (geo.left - 5) + '" y="' + (y + 3).toFixed(1) + '" text-anchor="end">' + escapeHtml(dashCompact(v)) + '</text>';
        }
        return out;
      }

      /** Axis range that starts and ends on round steps (includes 0 when asked). */
      function dashScale(lo, hi, fromZero) {
        if (fromZero) { lo = Math.min(0, lo); hi = Math.max(0, hi); }
        if (hi - lo < 1) hi = lo + 1;
        var step = dashNice((hi - lo) / 4);
        var minV = Math.floor(lo / step) * step;
        var maxV = minV + step * 4;
        while (maxV < hi - 1e-9) { step = dashNice(step * 1.01); minV = Math.floor(lo / step) * step; maxV = minV + step * 4; }
        return { min: minV, max: maxV };
      }

      function dashChartBox(title, sub, legendHtml, body, tipDefault) {
        return (
          '<section class="surface-card stack-sm dash-chart">' +
            '<div>' +
              '<div class="sec-title">' + title + '</div>' +
              (sub ? '<div class="sec-sub">' + sub + '</div>' : '') +
            '</div>' +
            (legendHtml ? '<div class="dash-legend">' + legendHtml + '</div>' : '') +
            body +
            (tipDefault ? '<div class="dash-tip">' + escapeHtml(tipDefault) + '</div>' : '') +
          '</section>'
        );
      }

      function dashLegendItem(cls, label, dashed) {
        return '<span class="dash-legend-item"><span class="dash-swatch ' + cls + (dashed ? ' is-dashed' : '') + '"></span>' + escapeHtml(label) + '</span>';
      }

      /** Money in vs money out columns per bucket (one shared axis). */
      function dashCashFlowSvg(buckets) {
        var W = 340, H = 180;
        var geo = { left: 40, top: 8, w: W - 46, h: H - 30 };
        var sc = dashScale(0, Math.max.apply(null, buckets.map(function (b) { return Math.max(b.inc, b.out); }).concat([1])), true);
        var gw = geo.w / buckets.length;
        var bw = Math.max(3, Math.min(14, (gw - 6) / 2));
        var labelEvery = Math.ceil(buckets.length / 7);
        var baseY = geo.top + geo.h;
        var marks = '';
        buckets.forEach(function (b, i) {
          var cx = geo.left + gw * i + gw / 2;
          var hi = geo.h * b.inc / sc.max;
          var ho = geo.h * b.out / sc.max;
          var n = b.inc - b.out;
          var tip = b.full + ': in ' + dashMoney(b.inc) + ' · out ' + dashMoney(b.out) + ' · net ' + (n >= 0 ? '+' : '') + dashMoney(n);
          marks += '<g class="dash-mark" data-tip="' + escapeHtml(tip) + '">' +
            '<rect class="dash-hit" x="' + (cx - gw / 2).toFixed(1) + '" y="' + geo.top + '" width="' + gw.toFixed(1) + '" height="' + geo.h + '"/>' +
            dashColumn(cx - bw - 1, baseY - hi, bw, hi, 'dash-income') +
            dashColumn(cx + 1, baseY - ho, bw, ho, 'dash-spend') +
          '</g>';
          if (i % labelEvery === 0) {
            marks += '<text class="dash-axis" x="' + cx.toFixed(1) + '" y="' + (H - 8) + '" text-anchor="middle">' + escapeHtml(b.label) + '</text>';
          }
        });
        return '<svg class="dash-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Money in and out by period">' + dashGrid(geo, sc.min, sc.max) + marks + '</svg>';
      }

      /** Line chart with a crosshair. series: [{cls, dashed, area, values:[number|null]}]; tips per x index. */
      function dashLineSvg(xLabels, series, tips, opts) {
        var W = 340, H = 170;
        var geo = { left: 40, top: 10, w: W - 50, h: H - 30 };
        var all = [];
        series.forEach(function (s) { s.values.forEach(function (v) { if (v !== null && isFinite(v)) all.push(v); }); });
        if (!all.length) all = [0];
        var sc = dashScale(Math.min.apply(null, all), Math.max.apply(null, all), Boolean(opts && opts.fromZero));
        var n = xLabels.length;
        function px(i) { return geo.left + (n <= 1 ? geo.w / 2 : geo.w * i / (n - 1)); }
        function py(v) { return geo.top + geo.h - geo.h * (v - sc.min) / (sc.max - sc.min); }
        var paths = '';
        series.forEach(function (s) {
          var d = '', started = false, firstX = null, lastX = null;
          s.values.forEach(function (v, i) {
            if (v === null || !isFinite(v)) { started = false; return; }
            d += (started ? 'L' : 'M') + px(i).toFixed(1) + ',' + py(v).toFixed(1);
            if (firstX === null) firstX = px(i);
            lastX = px(i);
            started = true;
          });
          if (!d) return;
          if (s.area) {
            var floorY = py(sc.min <= 0 && sc.max >= 0 ? 0 : sc.min).toFixed(1);
            paths += '<path class="dash-area ' + s.cls + '" d="' + d + 'L' + lastX.toFixed(1) + ',' + floorY + 'L' + firstX.toFixed(1) + ',' + floorY + 'Z"/>';
          }
          paths += '<path class="dash-line ' + s.cls + (s.dashed ? ' is-dashed' : '') + '" d="' + d + '"/>';
        });
        var colW = geo.w / Math.max(1, n - 1);
        var hits = '';
        for (var i = 0; i < n; i++) {
          if (!tips[i]) continue;
          var v0 = null;
          for (var k = series.length - 1; k >= 0; k--) {
            var sv = series[k].values[i];
            if (sv !== null && sv !== undefined && isFinite(sv)) { v0 = sv; break; }
          }
          hits += '<rect class="dash-hit" data-tip="' + escapeHtml(tips[i]) + '" data-cx="' + px(i).toFixed(1) + '"' +
            (v0 !== null ? ' data-cy="' + py(v0).toFixed(1) + '"' : '') +
            ' x="' + (px(i) - colW / 2).toFixed(1) + '" y="' + geo.top + '" width="' + Math.max(2, colW).toFixed(1) + '" height="' + geo.h + '"/>';
        }
        var xl = '';
        xLabels.forEach(function (lab, i) {
          if (lab) xl += '<text class="dash-axis" x="' + px(i).toFixed(1) + '" y="' + (H - 6) + '" text-anchor="middle">' + escapeHtml(lab) + '</text>';
        });
        return '<svg class="dash-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + escapeHtml((opts && opts.label) || 'Line chart') + '">' +
          dashGrid(geo, sc.min, sc.max) + paths + xl +
          '<line class="dash-cross" x1="-10" x2="-10" y1="' + geo.top + '" y2="' + (geo.top + geo.h) + '"/>' +
          '<circle class="dash-dot" r="4.5" cx="-20" cy="-20"/>' +
          hits + '</svg>';
      }

      /** Picks about 6 evenly spaced x labels, always including the last one. */
      function dashSparseLabels(labels) {
        var n = labels.length;
        var every = Math.max(1, Math.ceil(n / 6));
        return labels.map(function (lab, i) {
          if (i === n - 1) return lab;
          if (i % every === 0 && n - 1 - i >= every * 0.6) return lab;
          return '';
        });
      }

      /** Simple columns, one series. */
      function dashColumnsSvg(items, cls, label) {
        var W = 340, H = 150;
        var geo = { left: 40, top: 8, w: W - 46, h: H - 28 };
        var sc = dashScale(0, Math.max.apply(null, items.map(function (it) { return it.v; }).concat([1])), true);
        var gw = geo.w / items.length;
        var bw = Math.min(22, gw - 8);
        var marks = '';
        items.forEach(function (it, i) {
          var cx = geo.left + gw * i + gw / 2;
          var h = geo.h * it.v / sc.max;
          marks += '<g class="dash-mark" data-tip="' + escapeHtml(it.tip) + '">' +
            '<rect class="dash-hit" x="' + (cx - gw / 2).toFixed(1) + '" y="' + geo.top + '" width="' + gw.toFixed(1) + '" height="' + geo.h + '"/>' +
            dashColumn(cx - bw / 2, geo.top + geo.h - h, bw, h, cls) +
          '</g>' +
          '<text class="dash-axis" x="' + cx.toFixed(1) + '" y="' + (H - 8) + '" text-anchor="middle">' + escapeHtml(it.label) + '</text>';
        });
        return '<svg class="dash-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + escapeHtml(label) + '">' + dashGrid(geo, sc.min, sc.max) + marks + '</svg>';
      }

      /** Horizontal bar rows (HTML). rows: [{label, value, color, extra, tip}] */
      function dashBarRows(rows, total) {
        var maxV = rows.reduce(function (m, r) { return Math.max(m, r.value); }, 0) || 1;
        return '<div class="stack-sm" style="gap:9px;">' + rows.map(function (r) {
          var pct = total > 0 ? Math.round(r.value / total * 100) : 0;
          var w = Math.max(2, Math.round(r.value / maxV * 100));
          return (
            '<div class="dash-row" data-tip="' + escapeHtml(r.tip || (r.label + ': ' + dashMoney(r.value) + ', ' + pct + '% of spending')) + '">' +
              '<div class="row-between" style="font-size:11.5px;gap:8px;">' +
                '<span style="font-weight:700;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + escapeHtml(r.label) + '</span>' +
                '<span class="mono" style="font-weight:800;flex-shrink:0;">' + escapeHtml(dashMoney(r.value)) +
                  ' <span style="color:var(--muted);font-weight:700;">' + escapeHtml(r.extra != null ? r.extra : pct + '%') + '</span></span>' +
              '</div>' +
              '<div class="bar-track"><div class="bar-fill" style="width:' + w + '%;background:' + r.color + ';"></div></div>' +
            '</div>'
          );
        }).join('') + '</div>';
      }

      function dashKpi(label, value, note, tone) {
        return (
          '<div class="dash-kpi">' +
            '<div class="dash-kpi-label">' + escapeHtml(label) + '</div>' +
            '<div class="dash-kpi-value mono' + (tone ? ' ' + tone : '') + '">' + escapeHtml(value) + '</div>' +
            '<div class="dash-kpi-note">' + (note || '&nbsp;') + '</div>' +
          '</div>'
        );
      }

      function renderDashboard(accOpts) {
        var f = state.filters;
        var period = ui.dashPeriod || '6M';
        var base = state.baseCurrency;
        var today = todayTs();
        var todayD = new Date(today);
        var ty = todayD.getUTCFullYear(), tm = todayD.getUTCMonth();
        var end = today + DAY_MS;

        var scoped = state.transactions.filter(function (tx) {
          return f.accountId === 'ALL' || tx.accountId === f.accountId;
        });
        function val(tx) { return convertCurrency(tx.amount, tx.currency, base); }

        // Categories that appear in this account, biggest first; the user can chart any of them.
        var catSize = {};
        scoped.forEach(function (tx) {
          var c = tx.category || 'General';
          catSize[c] = (catSize[c] || 0) + Math.abs(val(tx));
        });
        var allCats = Object.keys(catSize).sort(function (a2, b2) { return catSize[b2] - catSize[a2]; });
        var pickedCats = (ui.dashCats || []).filter(function (c) { return catSize[c] !== undefined; });
        var pickedMap = {};
        pickedCats.forEach(function (c) { pickedMap[c] = true; });
        var catFiltered = pickedCats.length > 0;

        // Moves between your own accounts are neither income nor spending (unless Transfer is picked).
        var flows = scoped.filter(function (tx) {
          var c = tx.category || 'General';
          return catFiltered ? Boolean(pickedMap[c]) : c !== 'Transfer';
        });
        function inRange(tx, a, b) { var t = dashTs(tx); return t >= a && t < b; }

        var monthsBack = { '1M': 1, '3M': 3, '6M': 6, '12M': 12 }[period];
        var start;
        if (monthsBack) {
          start = Date.UTC(ty, tm - monthsBack + 1, 1);
        } else {
          var minTs = scoped.reduce(function (m, tx) { return Math.min(m, dashTs(tx)); }, today);
          var md = new Date(minTs);
          start = Date.UTC(md.getUTCFullYear(), md.getUTCMonth(), 1);
        }
        // Previous period of the same length, for the ▲▼ comparisons.
        var prevStart = monthsBack ? Date.UTC(ty, tm - 2 * monthsBack + 1, 1) : null;
        var prevEnd = prevStart !== null ? Math.min(start, prevStart + (end - start)) : null;

        var cur = flows.filter(function (tx) { return inRange(tx, start, end); });
        var income = 0, spend = 0, prevIncome = 0, prevSpend = 0;
        cur.forEach(function (tx) { var v = val(tx); if (v >= 0) income += v; else spend -= v; });
        if (prevStart !== null) {
          flows.forEach(function (tx) {
            if (!inRange(tx, prevStart, prevEnd)) return;
            var v = val(tx);
            if (v >= 0) prevIncome += v; else prevSpend -= v;
          });
        }
        var days = Math.max(1, Math.round((today - start) / DAY_MS) + 1);
        var net = income - spend;

        var periodBtns = DASH_PERIODS.map(function (p) {
          return '<button type="button" data-action="dash-period" data-period="' + p[0] + '" class="seg-tab ' + (period === p[0] ? 'active' : '') + '">' + p[1] + '</button>';
        }).join('');
        var startD = new Date(start);
        var rangeText = dashDayLabel(start) + (startD.getUTCFullYear() !== ty ? ' ' + startD.getUTCFullYear() : '') + ' – ' + dashDayLabel(today) + ' ' + ty;

        var controls =
          '<section class="stack-sm">' +
            '<div class="grid-2" style="align-items:center;">' +
              '<select id="act-acc-filter">' + accOpts + '</select>' +
              '<div class="dash-range">' + escapeHtml(rangeText) + '<br><span>in ' + escapeHtml(base) +
                (catFiltered ? ' · ' + pickedCats.length + ' categor' + (pickedCats.length === 1 ? 'y' : 'ies') : ' · transfers left out') + '</span></div>' +
            '</div>' +
            '<div class="seg-group" style="grid-template-columns:repeat(5,1fr);">' + periodBtns + '</div>' +
            (allCats.length
              ? '<div class="dash-cats">' +
                  '<div class="dash-cats-label">Chart categories' + (catFiltered ? ' <button type="button" data-action="dash-cat" data-cat="" class="dash-cats-clear">Show all</button>' : '') + '</div>' +
                  '<div class="cat-pill-strip">' +
                    '<button type="button" data-action="dash-cat" data-cat="" class="cat-pill ' + (catFiltered ? '' : 'active') + '">All</button>' +
                    allCats.map(function (c) {
                      return '<button type="button" data-action="dash-cat" data-cat="' + escapeHtml(c) + '" class="cat-pill ' + (pickedMap[c] ? 'active' : '') + '" aria-pressed="' + (pickedMap[c] ? 'true' : 'false') + '">' +
                        escapeHtml(getCategoryStyle(c).icon) + ' ' + escapeHtml(c) + '</button>';
                    }).join('') +
                  '</div>' +
                '</div>'
              : '') +
          '</section>';

        if (!scoped.length) {
          return controls + '<section class="surface-card"><p style="font-size:12px;color:var(--muted);text-align:center;padding:18px 0;">No transactions yet. Import a bank CSV or add a transaction to see your charts.</p></section>';
        }

        function changeNote(now, before, goodWhenLower) {
          if (prevStart === null || !(before > 0)) return '';
          var pct = Math.round((now - before) / before * 100);
          if (pct === 0) return 'same as before';
          var good = goodWhenLower ? pct < 0 : pct > 0;
          return '<span class="' + (good ? 'dash-good' : 'dash-bad') + '">' + (pct > 0 ? '▲ ' : '▼ ') + Math.abs(pct) + '%</span> vs previous';
        }

        // --- Summary tiles
        var oneSided = catFiltered && (income === 0 || spend === 0);
        var spendSide = spend > 0 || income === 0;
        var sideCount = cur.filter(function (tx) { return spendSide ? val(tx) < 0 : val(tx) >= 0; }).length;
        var sideTotal = spendSide ? spend : income;
        var kpis = oneSided
          ? '<section class="dash-kpis">' +
              (spendSide
                ? dashKpi('Money out', dashMoney(spend), changeNote(spend, prevSpend, true), 'dash-bad')
                : dashKpi('Money in', dashMoney(income), changeNote(income, prevIncome, false), 'dash-good')) +
              dashKpi(spendSide ? 'Payments' : 'Credits', String(sideCount), 'in this period', '') +
              dashKpi('Average amount', dashMoney(sideCount ? sideTotal / sideCount : 0), 'per transaction', '') +
              dashKpi(spendSide ? 'Spent per day' : 'Received per day', dashMoney(sideTotal / days), 'average over ' + days + ' day' + (days === 1 ? '' : 's'), '') +
            '</section>'
          : '<section class="dash-kpis">' +
            dashKpi('Money in', dashMoney(income), changeNote(income, prevIncome, false), 'dash-good') +
            dashKpi('Money out', dashMoney(spend), changeNote(spend, prevSpend, true), 'dash-bad') +
            dashKpi('Net', (net >= 0 ? '+' : '') + dashMoney(net), income > 0 ? (net >= 0 ? 'You kept ' + Math.round(net / income * 100) + '% of income' : 'Spent more than came in') : '', net >= 0 ? 'dash-good' : 'dash-bad') +
            dashKpi('Spent per day', dashMoney(spend / days), 'average over ' + days + ' day' + (days === 1 ? '' : 's'), '') +
          '</section>';

        // --- Cash flow: weeks for one month, months otherwise
        var buckets = [];
        if (period === '1M') {
          for (var ws = start; ws < end; ws += 7 * DAY_MS) {
            var we = Math.min(end, ws + 7 * DAY_MS);
            buckets.push({ a: ws, b: we, label: dashDayLabel(ws), full: dashDayLabel(ws) + '–' + dashDayLabel(we - DAY_MS), inc: 0, out: 0 });
          }
        } else {
          var multiYear = startD.getUTCFullYear() !== ty;
          for (var mi = 0; mi < 240; mi++) {
            var a = Date.UTC(startD.getUTCFullYear(), startD.getUTCMonth() + mi, 1);
            if (a >= end) break;
            var b = Date.UTC(startD.getUTCFullYear(), startD.getUTCMonth() + mi + 1, 1);
            var ad = new Date(a);
            var lab = MONTH_NAMES[ad.getUTCMonth()];
            if (multiYear && (ad.getUTCMonth() === 0 || mi === 0)) lab += " '" + String(ad.getUTCFullYear()).slice(2);
            buckets.push({ a: a, b: b, label: lab, full: dashMonthLabel(a, true), inc: 0, out: 0 });
          }
        }
        cur.forEach(function (tx) {
          var t = dashTs(tx);
          for (var i = 0; i < buckets.length; i++) {
            if (t >= buckets[i].a && t < buckets[i].b) {
              var v = val(tx);
              if (v >= 0) buckets[i].inc += v; else buckets[i].out -= v;
              break;
            }
          }
        });
        var unit = period === '1M' ? 'week' : 'month';
        var cashFlow = dashChartBox(
          'Cash flow',
          'Money in and out per ' + unit,
          dashLegendItem('dash-income', 'Money in') + dashLegendItem('dash-spend', 'Money out'),
          dashCashFlowSvg(buckets),
          'Tap a ' + unit + ' to see its totals'
        );

        // --- Balance over time, rebuilt backwards from today's balance
        var balanceBox;
        if (catFiltered) {
          balanceBox = '';  // account balance does not belong to a category
        } else if (state.hideBalances) {
          balanceBox = '<section class="surface-card stack-sm"><div class="sec-title">Balance over time</div>' +
            '<p style="font-size:11.5px;color:var(--muted);">Balances are hidden. Tap <b>Show</b> on the Home tab to see this chart.</p></section>';
        } else {
          var accs = state.accounts.filter(function (ac) { return f.accountId === 'ALL' || ac.id === f.accountId; });
          var balNow = accs.reduce(function (s, ac) { return s + convertCurrency(ac.balance, ac.currency, base); }, 0);
          var totalDays = Math.round((today - start) / DAY_MS) + 1;
          var stepDays = Math.max(1, Math.ceil(totalDays / 60));
          var pointDays = [];
          for (var dd = today; dd >= start; dd -= stepDays * DAY_MS) pointDays.unshift(dd);
          // Balance at the end of day D = today's balance minus everything dated after D.
          var later = scoped.map(function (tx) { return { t: dashTs(tx), v: val(tx) }; }).sort(function (x, y) { return y.t - x.t; });
          var balVals = [];
          var li = 0, after = 0;
          for (var pi = pointDays.length - 1; pi >= 0; pi--) {
            while (li < later.length && later[li].t > pointDays[pi]) { after += later[li].v; li++; }
            balVals[pi] = balNow - after;
          }
          var balTips = pointDays.map(function (d, i) { return dashDayLabel(d) + ' ' + new Date(d).getUTCFullYear() + ': ' + dashMoney(balVals[i]); });
          var diff = balVals[balVals.length - 1] - balVals[0];
          balanceBox = dashChartBox(
            'Balance over time',
            escapeHtml(accs.length === 1 ? accs[0].name : 'All accounts') + ' · ' + (diff >= 0 ? 'up ' : 'down ') + escapeHtml(dashMoney(Math.abs(diff))) + ' in this period',
            '',
            dashLineSvg(dashSparseLabels(pointDays.map(dashDayLabel)), [{ cls: 'dash-balance', area: true, values: balVals }], balTips, { label: 'Balance over time' }),
            'Today: ' + dashMoney(balNow) + ' · tap the line for other days'
          );
        }

        // --- This month vs last month (spending added up day by day)
        var lmStart = Date.UTC(ty, tm - 1, 1), tmStart = Date.UTC(ty, tm, 1);
        var lmDays = Math.round((tmStart - lmStart) / DAY_MS);
        var tmDays = new Date(Date.UTC(ty, tm + 1, 0)).getUTCDate();
        var nDays = Math.max(lmDays, tmDays);
        var thisDaily = [], lastDaily = [];
        for (var z = 0; z < nDays; z++) { thisDaily.push(0); lastDaily.push(0); }
        flows.forEach(function (tx) {
          var v = val(tx);
          if (v >= 0) return;
          var t = dashTs(tx);
          if (t >= tmStart && t < end) thisDaily[new Date(t).getUTCDate() - 1] -= v;
          else if (t >= lmStart && t < tmStart) lastDaily[new Date(t).getUTCDate() - 1] -= v;
        });
        var todayDom = todayD.getUTCDate();
        var cumThis = [], cumLast = [], runT = 0, runL = 0;
        for (var q = 0; q < nDays; q++) {
          runT += thisDaily[q];
          runL += lastDaily[q];
          cumThis.push(q < todayDom ? runT : null);
          cumLast.push(q < lmDays ? runL : null);
        }
        var thisName = MONTH_NAMES[tm], lastName = MONTH_NAMES[(tm + 11) % 12];
        var spentSoFar = cumThis[todayDom - 1] || 0;
        var lastSameDay = cumLast[Math.min(todayDom, lmDays) - 1] || 0;
        var paceDiff = spentSoFar - lastSameDay;
        var paceTips = cumThis.map(function (v, i) {
          return 'By day ' + (i + 1) + ': ' + thisName + ' ' + (v === null ? '–' : dashMoney(v)) + ' · ' + lastName + ' ' + (cumLast[i] === null ? '–' : dashMoney(cumLast[i]));
        });
        var paceSub = 'By day ' + todayDom + ': ' + escapeHtml(dashMoney(spentSoFar)) +
          (lastSameDay > 0 || spentSoFar > 0
            ? ', ' + escapeHtml(dashMoney(Math.abs(paceDiff))) + (paceDiff > 0 ? ' more' : ' less') + ' than ' + lastName + ' by the same day'
            : '');
        var pace = dashChartBox(
          'This month vs last month',
          paceSub,
          dashLegendItem('dash-this', thisName) + dashLegendItem('dash-last', lastName, true),
          dashLineSvg(cumThis.map(function (_, i) { return i === 0 || (i + 1) % 5 === 0 ? String(i + 1) : ''; }),
            [{ cls: 'dash-last', dashed: true, values: cumLast }, { cls: 'dash-this', values: cumThis }],
            paceTips, { fromZero: true, label: 'Spending added up through this month and last month' }),
          'Tap a day to compare both months'
        );

        // --- Spending by category
        var catTotals = {};
        cur.forEach(function (tx) {
          var v = val(tx);
          var c = tx.category || 'General';
          if (v < 0) catTotals[c] = (catTotals[c] || 0) - v;
        });
        var catKeys = Object.keys(catTotals).sort(function (a2, b2) { return catTotals[b2] - catTotals[a2]; });
        var catRows = catKeys.slice(0, 7).map(function (c) {
          var st = getCategoryStyle(c);
          return { label: st.icon + ' ' + c, value: catTotals[c], color: st.bar };
        });
        if (catKeys.length > 7) {
          catRows.push({
            label: 'Other (' + (catKeys.length - 7) + ')',
            value: catKeys.slice(7).reduce(function (s, c) { return s + catTotals[c]; }, 0),
            color: 'var(--muted)'
          });
        }
        var categories = dashChartBox(
          'Spending by category',
          catRows.length
            ? (catFiltered && catKeys.length === 1 ? escapeHtml(catKeys[0]) + ' only' : escapeHtml(catKeys[0]) + ' is the biggest expense')
            : 'No spending in this period',
          '',
          catRows.length ? dashBarRows(catRows, spend) : '',
          catRows.length ? 'Tap a row for details' : ''
        );

        // --- Top shops and payees
        var merch = {};
        cur.forEach(function (tx) {
          var v = val(tx);
          if (v >= 0) return;
          var name = String(tx.title || 'Unknown').replace(/\s+/g, ' ').trim();
          var key = name.toLowerCase();
          if (!merch[key]) merch[key] = { name: name, v: 0, n: 0 };
          merch[key].v -= v;
          merch[key].n += 1;
        });
        var merchList = Object.keys(merch).map(function (k) { return merch[k]; })
          .sort(function (a2, b2) { return b2.v - a2.v; }).slice(0, 6);
        var merchants = dashChartBox(
          'Where your money goes',
          'Top shops and payees by total spent',
          '',
          merchList.length
            ? dashBarRows(merchList.map(function (m) {
                return {
                  label: m.name, value: m.v, color: 'var(--primary)', extra: m.n + '×',
                  tip: m.name + ': ' + dashMoney(m.v) + ' over ' + m.n + ' payment' + (m.n === 1 ? '' : 's') + ', ' + dashMoney(m.v / m.n) + ' on average'
                };
              }), spend)
            : '<p style="font-size:12px;color:var(--muted);">No spending in this period.</p>',
          merchList.length ? 'Tap a row for the average payment' : ''
        );

        // --- Spending by weekday
        var wd = [0, 0, 0, 0, 0, 0, 0], wn = [0, 0, 0, 0, 0, 0, 0];
        cur.forEach(function (tx) {
          var v = val(tx);
          if (v >= 0) return;
          var i = (new Date(dashTs(tx)).getUTCDay() + 6) % 7;
          wd[i] -= v;
          wn[i] += 1;
        });
        var busiest = wd.indexOf(Math.max.apply(null, wd));
        var weekday = dashChartBox(
          'Spending by weekday',
          spend > 0 ? 'You spend the most on ' + WEEKDAY_PLURAL[busiest] : 'No spending in this period',
          '',
          dashColumnsSvg(WEEKDAY_NAMES.map(function (nm, i) {
            return { label: nm, v: wd[i], tip: WEEKDAY_PLURAL[i] + ': ' + dashMoney(wd[i]) + ' over ' + wn[i] + ' payment' + (wn[i] === 1 ? '' : 's') };
          }), 'dash-spend', 'Spending by weekday'),
          'Tap a day for its total'
        );

        return controls + kpis + cashFlow + balanceBox + pace + categories + merchants + weekday;
      }

      /** Tap / hover on a chart mark shows its numbers in the line under that chart. */
      function dashShowTip(target) {
        var mark = target.closest('[data-tip]');
        var box = target.closest('.dash-chart');
        if (!mark || !box || !box.contains(mark)) return;
        var tip = box.querySelector('.dash-tip');
        if (tip) tip.textContent = mark.getAttribute('data-tip');
        box.querySelectorAll('.is-active').forEach(function (nd) { nd.classList.remove('is-active'); });
        mark.classList.add('is-active');
        var cross = box.querySelector('.dash-cross');
        var dot = box.querySelector('.dash-dot');
        if (cross && mark.hasAttribute('data-cx')) {
          var cx = mark.getAttribute('data-cx');
          cross.setAttribute('x1', cx);
          cross.setAttribute('x2', cx);
          cross.classList.add('is-on');
          if (dot && mark.hasAttribute('data-cy')) {
            dot.setAttribute('cx', cx);
            dot.setAttribute('cy', mark.getAttribute('data-cy'));
            dot.classList.add('is-on');
          } else if (dot) {
            dot.classList.remove('is-on');
          }
        }
      }

      document.addEventListener('click', function (e) {
        if (e.target && e.target.closest) dashShowTip(e.target);
      });
      document.addEventListener('pointermove', function (e) {
        if (e.pointerType === 'mouse' && e.target && e.target.closest) dashShowTip(e.target);
      });
      // Sliding a finger along a chart moves the crosshair.
      document.addEventListener('touchmove', function (e) {
        var t = e.touches && e.touches[0];
        if (!t) return;
        var el = document.elementFromPoint(t.clientX, t.clientY);
        if (el && el.closest && el.closest('.dash-svg')) dashShowTip(el);
      }, { passive: true });

      // =========================================================================
      // 8. SIM SPEND / EVERYDAY TX SIMULATOR + DYNAMIC CATEGORY MANAGER
      // =========================================================================
      function openSimTxModal(accountId, presetOrCatId) {
        ui.scanInfo = null;
        ui.receiptBoxOpen = false;
        ui.receiptDraft = '';
        ui.simDate = '';
        ui.simTime = '';
        if (accountId && state.accounts.some(function (a) { return a.id === accountId; })) {
          ui.simAccountId = accountId;
        } else if (!state.accounts.some(function (a) { return a.id === ui.simAccountId; })) {
          ui.simAccountId = state.accounts[0] ? state.accounts[0].id : '';
        }
        var acc = state.accounts.find(function (a) { return a.id === ui.simAccountId; }) || state.accounts[0];
        if (!acc) return;

        if (presetOrCatId) {
          var foundCat = state.categories.find(function (c) {
            return c.id === presetOrCatId || c.label.toLowerCase() === String(presetOrCatId).toLowerCase();
          });
          if (foundCat) {
            applyCategorySelection(foundCat, acc.currency);
          }
        } else {
          ensureValidSimCategorySelection(ui.simDirection);
        }

        renderSimTxModal();
      }

      function renderSimTxModal() {
        var acc = state.accounts.find(function (a) { return a.id === ui.simAccountId; }) || state.accounts[0];
        if (!acc) return;

        var activeCatObj = ensureValidSimCategorySelection(ui.simDirection);
        var isDebit = ui.simDirection !== 'credit';

        var accOpts = state.accounts.map(function (a) {
          return '<option value="' + escapeHtml(a.id) + '" ' + (a.id === acc.id ? 'selected' : '') + '>' +
            escapeHtml(a.name) + ' (' + escapeHtml(formatMoney(a.balance, a.currency)) + ')</option>';
        }).join('');

        var debitCats = getCategoriesForDirection('debit');
        var creditCats = getCategoriesForDirection('credit');

        var debitPresetsHtml = debitCats.length
          ? debitCats.map(function (c) {
              var amt = getCategoryAmountForCurrency(c, acc.currency);
              var isAct = activeCatObj.label === c.label && isDebit;
              return (
                '<button type="button" data-action="pick-sim-category" data-cat-id="' + escapeHtml(c.id) + '" data-force-dir="debit" style="padding:8px;border-radius:12px;background:' + (isAct ? '#fee2e2' : '#fef2f2') + ';border:1.5px solid ' + (isAct ? '#dc2626' : '#fecaca') + ';text-align:left;">' +
                  '<div style="font-size:11px;font-weight:800;color:#991b1b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + escapeHtml(c.icon || '🏷️') + ' - ' + escapeHtml(c.label) + '</div>' +
                  '<div class="mono" style="font-size:10.5px;font-weight:700;color:#b91c1c;margin-top:2px;">' + escapeHtml(formatMoney(amt, acc.currency)) + '</div>' +
                '</button>'
              );
            }).join('')
          : '<p style="grid-column:1/-1;font-size:11px;color:var(--muted);">No debit categories yet. Add one below.</p>';

        var creditPresetsHtml = creditCats.length
          ? creditCats.map(function (c) {
              var amt = getCategoryAmountForCurrency(c, acc.currency);
              var isAct = activeCatObj.label === c.label && !isDebit;
              return (
                '<button type="button" data-action="pick-sim-category" data-cat-id="' + escapeHtml(c.id) + '" data-force-dir="credit" style="padding:8px;border-radius:12px;background:' + (isAct ? '#d1fae5' : '#ecfdf5') + ';border:1.5px solid ' + (isAct ? '#059669' : '#a7f3d0') + ';text-align:left;">' +
                  '<div style="font-size:11px;font-weight:800;color:#065f46;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + escapeHtml(c.icon || '🏷️') + ' + ' + escapeHtml(c.label) + '</div>' +
                  '<div class="mono" style="font-size:10.5px;font-weight:700;color:#047857;margin-top:2px;">' + escapeHtml(formatMoney(amt, acc.currency)) + '</div>' +
                '</button>'
              );
            }).join('')
          : '<p style="grid-column:1/-1;font-size:11px;color:var(--muted);">No credit categories yet. Add one below.</p>';

        // Category pills for quick selection
        var pillsHtml = state.categories.map(function (c) {
          var selected = c.label === activeCatObj.label;
          return (
            '<button type="button" data-action="pick-sim-category" data-cat-id="' + escapeHtml(c.id) + '" class="cat-pill ' + (selected ? 'active' : '') + '">' +
              '<span>' + escapeHtml(c.icon || '🏷️') + '</span>' +
              '<span>' + escapeHtml(c.label) + '</span>' +
            '</button>'
          );
        }).join('');

        // Category dropdown options from state.categories + safe General fallback if empty
        var dropdownList = state.categories.slice();
        if (!dropdownList.some(function (c) { return c.label === 'General'; })) {
          dropdownList.push({ id: 'cat_general_opt', label: 'General', icon: '🗂️' });
        }
        var catOpts = dropdownList.map(function (c) {
          return '<option value="' + escapeHtml(c.label) + '" ' + (activeCatObj.label === c.label ? 'selected' : '') + '>' +
            escapeHtml((c.icon || '🏷️') + ' ' + c.label) + '</option>';
        }).join('');

        // Manage Categories (Delete any category + Add new category)
        var manageChipsHtml = state.categories.length
          ? state.categories.map(function (c) {
              var badge = c.type === 'debit' ? 'D' : (c.type === 'credit' ? 'C' : 'D/C');
              return (
                '<div class="cat-manage-chip">' +
                  '<span>' + escapeHtml(c.icon || '🏷️') + ' ' + escapeHtml(c.label) + '</span>' +
                  '<span class="mono" style="font-size:9.5px;color:var(--muted);">[' + badge + ']</span>' +
                  '<button type="button" data-action="delete-sim-category" data-cat-id="' + escapeHtml(c.id) + '" aria-label="Delete ' + escapeHtml(c.label) + '" class="cat-del-btn" title="Delete category">&times;</button>' +
                '</div>'
              );
            }).join('')
          : '<span style="font-size:11px;color:var(--muted);">All categories removed — transactions default to General.</span>';

        openModal('sim-tx-modal', (
          '<div class="stack-md">' +
            '<div class="row-between">' +
              '<div>' +
                '<div class="sec-title" style="font-size:15px;">Add Transaction</div>' +
                '<div class="sec-sub">Record spending or income by hand &amp; manage categories (' + state.categories.length + ')</div>' +
              '</div>' +
              '<button type="button" data-action="close-modal" class="btn-soft" style="border-radius:50%;width:32px;height:32px;">&times;</button>' +
            '</div>' +

            '<div class="scan-actions">' +
              '<button type="button" data-action="scan-start" class="btn-soft scan-btn">&#128247; Scan QR / barcode</button>' +
              '<button type="button" data-action="scan-photo" class="btn-soft scan-btn">&#128444;&#65039; From photo</button>' +
              '<button type="button" data-action="receipt-paste" class="btn-soft scan-btn scan-wide">&#128203; Paste receipt text</button>' +
            '</div>' +
            '<div class="receipt-help">' +
              '<button type="button" data-action="receipt-help" class="receipt-help-link">' + (ui.receiptHelp ? 'Hide' : 'How do I copy text from a receipt?') + '</button>' +
              (ui.receiptHelp
                ? '<ol>' +
                    '<li>Take a photo of the receipt (flat, good light).</li>' +
                    '<li>Open it in <b>Photos</b>, touch and hold on the text, then tap <b>Select All</b> &rarr; <b>Copy</b>. (Or tap the Live Text icon in the corner first.)</li>' +
                    '<li>Come back here and tap <b>Paste receipt text</b>. If iPhone shows a <b>Paste</b> bubble, tap it.</li>' +
                  '</ol>'
                : '') +
            '</div>' +
            (ui.receiptBoxOpen
              ? '<div class="stack-sm receipt-box">' +
                  '<label class="field-label" for="receipt-text">Receipt text</label>' +
                  '<textarea id="receipt-text" rows="5" placeholder="Paste the text you copied from the receipt photo here">' + escapeHtml(ui.receiptDraft || '') + '</textarea>' +
                  '<button type="button" data-action="receipt-read" class="btn-primary">Read text</button>' +
                '</div>'
              : '') +
            (ui.scanInfo ? '<div class="scan-info' + (ui.scanInfo.warn ? ' warn' : '') + '">' + escapeHtml(ui.scanInfo.text) + '</div>' : '') +

            '<div>' +
              '<label class="field-label">Target Account</label>' +
              '<select id="sim-acc-select">' + accOpts + '</select>' +
            '</div>' +

            '<div class="stack-sm" style="gap:5px;">' +
              '<label class="field-label" style="margin-bottom:0;">Debit Category Presets</label>' +
              '<div class="grid-3">' + debitPresetsHtml + '</div>' +
            '</div>' +

            '<div class="stack-sm" style="gap:5px;">' +
              '<label class="field-label" style="margin-bottom:0;">Credit Category Presets</label>' +
              '<div class="grid-2">' + creditPresetsHtml + '</div>' +
            '</div>' +

            (state.isDemo
              ? '<button type="button" data-action="simulate-realistic-day" data-account-id="' + escapeHtml(acc.id) + '" class="btn-soft" style="width:100%;padding:10px;background:var(--ink-block);color:#ffffff;border-radius:13px;">' +
                  'Simulate Realistic Day (4 Transactions on ' + escapeHtml(acc.name) + ')' +
                '</button>'
              : '') +

            // Simulate Transaction Form
            '<form id="sim-tx-form" class="surface-card stack-sm" style="background:var(--surface-2);">' +
              '<div class="row-between">' +
                '<span class="sec-title" style="font-size:12.5px;">Record Transaction</span>' +
                '<span class="tag-pill mono" style="background:#eff6ff;color:var(--primary);">' + escapeHtml(activeCatObj.label) + '</span>' +
              '</div>' +

              '<div class="cat-pill-strip">' + pillsHtml + '</div>' +

              '<div class="grid-2">' +
                '<div>' +
                  '<label class="field-label">Type</label>' +
                  '<select id="sim-direction">' +
                    '<option value="debit" ' + (isDebit ? 'selected' : '') + '>Debit (-)</option>' +
                    '<option value="credit" ' + (!isDebit ? 'selected' : '') + '>Credit (+)</option>' +
                  '</select>' +
                '</div>' +
                '<div>' +
                  '<label class="field-label">Category</label>' +
                  '<select id="sim-category">' + catOpts + '</select>' +
                '</div>' +
              '</div>' +
              '<div>' +
                '<label class="field-label">Merchant / Source Name</label>' +
                '<input id="sim-merchant" type="text" required value="' + escapeHtml(ui.simMerchant) + '" placeholder="e.g., Groceries • Whole Harvest" />' +
              '</div>' +
              '<div>' +
                '<label class="field-label">Amount (' + escapeHtml(acc.currency) + ')</label>' +
                '<input id="sim-amount" type="number" step="0.01" min="0.01" required value="' + escapeHtml(ui.simAmount) + '" placeholder="0.00" class="mono" style="font-size:16px;font-weight:800;" />' +
              '</div>' +
              '<div>' +
                '<label class="field-label" for="sim-date">Date</label>' +
                '<input id="sim-date" type="date" value="' + escapeHtml(ui.simDate || isoDay(todayTs())) + '" />' +
              '</div>' +
              '<div>' +
                '<label class="field-label">Note (Optional)</label>' +
                '<input id="sim-note" type="text" value="' + escapeHtml(ui.simNote) + '" placeholder="Optional description" />' +
              '</div>' +
              '<button type="submit" class="' + (isDebit ? 'btn-primary' : 'btn-success') + '">' +
                (isDebit ? 'Record Debit (-)' : 'Record Credit (+)') +
              '</button>' +
            '</form>' +

            // Add & Delete Categories Manager directly inside #sim-tx-modal
            '<section id="sim-category-manager" class="surface-card stack-sm" style="background:#f8fafc;border-color:#cbd5e1;">' +
              '<div class="row-between">' +
                '<div>' +
                  '<div class="sec-title" style="font-size:13px;">Manage Categories</div>' +
                  '<div class="sec-sub">Add new categories or delete any category (&rarr; General)</div>' +
                '</div>' +
                '<button type="button" data-action="restore-default-categories" class="btn-soft" style="font-size:10.5px;padding:4px 8px;background:#ffffff;border:1px solid var(--border);">Restore Defaults</button>' +
              '</div>' +

              '<div id="sim-category-chips" style="display:flex;flex-wrap:wrap;gap:6px;">' + manageChipsHtml + '</div>' +

              '<form id="add-category-form" class="stack-sm" style="border-top:1px solid var(--border);padding-top:9px;">' +
                '<div style="font-size:11.5px;font-weight:800;color:var(--primary-dark);">+ Add Category</div>' +
                '<div class="grid-2">' +
                  '<div>' +
                    '<label class="field-label">Category Name</label>' +
                    '<input id="new-cat-label" type="text" required value="' + escapeHtml(ui.simNewCatLabel) + '" placeholder="e.g., Pet Care" />' +
                  '</div>' +
                  '<div>' +
                    '<label class="field-label">Applies To</label>' +
                    '<select id="new-cat-type">' +
                      '<option value="debit" ' + (ui.simNewCatType === 'debit' ? 'selected' : '') + '>Debit (-)</option>' +
                      '<option value="credit" ' + (ui.simNewCatType === 'credit' ? 'selected' : '') + '>Credit (+)</option>' +
                      '<option value="both" ' + (ui.simNewCatType === 'both' ? 'selected' : '') + '>Both (Debit &amp; Credit)</option>' +
                    '</select>' +
                  '</div>' +
                '</div>' +
                '<div class="grid-2">' +
                  '<div>' +
                    '<label class="field-label">Icon Emoji</label>' +
                    '<input id="new-cat-icon" type="text" maxlength="6" value="' + escapeHtml(ui.simNewCatIcon) + '" placeholder="🐾" />' +
                  '</div>' +
                  '<div>' +
                    '<label class="field-label">Default Amount (USD)</label>' +
                    '<input id="new-cat-amount" type="number" step="0.01" min="0.01" value="' + escapeHtml(ui.simNewCatAmount) + '" placeholder="35.00" class="mono" />' +
                  '</div>' +
                '</div>' +
                '<div>' +
                  '<label class="field-label">Default Merchant / Source (Optional)</label>' +
                  '<input id="new-cat-merchant" type="text" value="' + escapeHtml(ui.simNewCatMerchant) + '" placeholder="e.g., Pet Care • Happy Paws" />' +
                '</div>' +
                '<button type="submit" class="btn-primary" style="padding:10px 12px;font-size:12.5px;">+ Add Category</button>' +
              '</form>' +
            '</section>' +
          '</div>'
        ));
      }

      function recordSimulatedTx(accountId, direction, category, merchant, amount, note, dateLabel, dayTs, timeLabel) {
        var acc = state.accounts.find(function (a) { return a.id === accountId; }) || state.accounts[0];
        if (!acc) return { ok: false, error: 'Target account not found.' };
        if (acc.frozen) return { ok: false, error: acc.name + ' is frozen.' };

        var num = parseFloat(Number(amount).toFixed(2));
        if (!isFinite(num) || num <= 0) return { ok: false, error: 'Amount must be greater than zero.' };

        var isDebit = direction === 'debit';
        if (state.isDemo && isDebit && num > acc.balance) {
          return { ok: false, error: 'Insufficient funds in ' + acc.name + ' (' + formatMoney(acc.balance, acc.currency) + ').' };
        }

        var cleanCat = String(category || '').trim() || 'General';
        var delta = isDebit ? -num : num;
        acc.balance = parseFloat((acc.balance + delta).toFixed(2));

        var now = new Date();
        var timeStr = timeLabel || now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        var dateStr = dayTs ? formatDateLabel(dayTs) : (dateLabel || now.toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' }));

        state.transactions.unshift({
          id: 'tx_' + Date.now() + '_' + Math.floor(Math.random() * 10000),
          accountId: acc.id,
          title: merchant || (isDebit ? 'Simulated Debit' : 'Simulated Credit'),
          subtitle: isDebit ? 'Manual Debit Entry' : 'Manual Credit Entry',
          category: cleanCat,
          status: 'Completed',
          amount: delta,
          currency: acc.currency,
          date: dateStr,
          time: timeStr,
          ts: dayTs || todayTs(),
          note: note || ''
        });

        return { ok: true, account: acc, delta: delta };
      }

      function simulateRealisticDay(accountId) {
        var acc = state.accounts.find(function (a) { return a.id === accountId; })
          || state.accounts.find(function (a) { return a.id === ui.simAccountId; })
          || state.accounts[0];
        if (!acc) return;
        if (acc.frozen) {
          showToast(acc.name + ' is frozen.', 'error');
          return;
        }

        var c = acc.currency;
        var steps = [
          { dir: 'credit', cat: 'Refund', title: 'Order Refund • Retail Return', amt: c === 'EUR' ? 38.00 : (c === 'GBP' ? 32.50 : 42.00), note: 'Morning credit', when: 'Dec 12, 2026' },
          { dir: 'debit', cat: 'Dining', title: 'Coffee & Lunch • Bistro Corner', amt: c === 'EUR' ? 14.50 : (c === 'GBP' ? 12.20 : 16.50), note: 'Morning coffee & lunch', when: 'Dec 12, 2026' },
          { dir: 'debit', cat: 'Groceries', title: 'Groceries • Whole Harvest', amt: c === 'EUR' ? 62.00 : (c === 'GBP' ? 54.00 : 71.25), note: 'Afternoon groceries', when: 'Dec 12, 2026' },
          { dir: 'debit', cat: 'Transit', title: 'Metro Pass • Transit Authority', amt: c === 'EUR' ? 9.60 : (c === 'GBP' ? 8.40 : 11.00), note: 'Evening commute', when: 'Dec 12, 2026' }
        ];

        var done = 0;
        var skipped = 0;
        steps.forEach(function (st) {
          var res = recordSimulatedTx(acc.id, st.dir, st.cat, st.title, st.amt, st.note, st.when);
          if (res.ok) done += 1;
          else skipped += 1;
        });

        saveState();
        closeAllModals();
        render();
        if (done > 0) {
          showToast('Simulated ' + done + ' day transactions on ' + acc.name + (skipped ? ' (' + skipped + ' skipped)' : ''), 'info');
        } else {
          showToast('Not enough balance in ' + acc.name + ' for day debits.', 'error');
        }
      }

      // =========================================================================
      // 9. DEPOSIT, ADD CARD, LINK WALLET, ACCOUNT & SETTINGS MODALS
      // =========================================================================
      function openDepositModal(accountId, method, providerId) {
        ui.depositAccountId = accountId || (state.accounts[0] ? state.accounts[0].id : '');
        ui.depositMethod = method || 'bank';
        ui.depositAmount = '';
        ui.depositCustomBank = false;
        ui.checkFront = false;
        ui.checkBack = false;
        if (providerId && PAYMENT_SYSTEMS[providerId]) {
          ui.depositProviderId = providerId;
        }
        ui.depositOneTimeHandle = '';
        ui.payerSearch = '';
        ui.payerKey = '';
        ui.payerName = '';
        ui.payerIban = '';
        ui.payerCat = '';
        ui.payerRef = '';
        renderDepositModal();
      }

      function capturePayerInputs() {
        var map = { 'dep-payer-name': 'payerName', 'dep-payer-cat': 'payerCat', 'dep-payer-ref': 'payerRef', 'dep-amount': 'depositAmount' };
        Object.keys(map).forEach(function (id) {
          var el = document.getElementById(id);
          if (el) ui[map[id]] = el.value;
        });
        var ib = document.getElementById('dep-payer-iban');
        if (ib) ui.payerIban = ib.value.replace(/\s+/g, '');
      }

      function renderDepositModal() {
        var acc = state.accounts.find(function (a) { return a.id === ui.depositAccountId; }) || state.accounts[0];
        if (!acc) return;

        var curr = acc.currency;
        var sym = CURRENCY_SYMBOL[curr] || '$';
        var m = ui.depositMethod;

        var accOpts = state.accounts.map(function (a) {
          return '<option value="' + escapeHtml(a.id) + '" ' + (a.id === acc.id ? 'selected' : '') + '>' +
            escapeHtml(a.name) + ' (' + escapeHtml(formatMoney(a.balance, a.currency)) + ')</option>';
        }).join('');

        var methodHtml = '';

        if (m === 'bank') {
          var payerCount = getLedgerRecipients('in').length;
          methodHtml = (
            '<div class="stack-sm">' +
              '<label class="field-label" for="dep-payer-search" style="margin-bottom:0;">Receive from someone in your ledger</label>' +
              '<input id="dep-payer-search" type="search" autocomplete="off" value="' + escapeHtml(ui.payerSearch) + '" placeholder="Search ' + payerCount + ' previous payer' + (payerCount === 1 ? '' : 's') + '…" />' +
              '<div id="dep-payer-list" class="stack-sm" style="gap:6px;">' + renderPayerList() + '</div>' +
            '</div>' +
            '<div class="grid-2">' +
              '<div>' +
                '<label class="field-label" for="dep-payer-name">Payer Name</label>' +
                '<input id="dep-payer-name" type="text" value="' + escapeHtml(ui.payerName) + '" placeholder="Leave empty for own top-up" />' +
              '</div>' +
              '<div>' +
                '<label class="field-label" for="dep-payer-cat">Category</label>' +
                '<select id="dep-payer-cat">' + creditCategoryOptions(ui.payerCat || 'Deposit') + '</select>' +
              '</div>' +
            '</div>' +
            '<div>' +
              '<label class="field-label" for="dep-payer-iban">Payer IBAN (Optional)</label>' +
              '<div style="display:flex;gap:6px;">' +
                '<input id="dep-payer-iban" type="text" class="mono" style="flex:1;min-width:0;" value="' + escapeHtml(ui.payerIban ? formatIban(ui.payerIban) : '') + '" placeholder="e.g., DE89 5005 0000 0099 8877 66" />' +
                '<button type="button" data-action="fake-iban" data-target="dep-payer-iban" class="btn-soft" style="flex-shrink:0;font-size:11px;padding:6px 10px;" title="Fill in a made-up IBAN">&#127922; Fake IBAN</button>' +
              '</div>' +
            '</div>' +
            '<div>' +
              '<label class="field-label" for="dep-payer-ref">Reference (Optional)</label>' +
              '<input id="dep-payer-ref" type="text" value="' + escapeHtml(ui.payerRef) + '" placeholder="e.g., Salary December, rent share" />' +
            '</div>' +
            '<div class="sim-note">&#9432; This records an incoming bank credit in JiksBank and raises the balance. No real money moves.</div>' +
            '<div>' +
              '<label class="field-label">' + (ui.payerName ? 'Paying Bank (Optional)' : 'External Bank') + '</label>' +
              '<select id="dep-bank-select">' +
                '<option value="Chase Checking •••• 1904" ' + (!ui.depositCustomBank ? 'selected' : '') + '>Chase Checking •••• 1904</option>' +
                '<option value="Deutsche Bank Giro •••• 7721">Deutsche Bank Giro •••• 7721</option>' +
                '<option value="Barclays Current •••• 5032">Barclays Current •••• 5032</option>' +
                '<option value="CUSTOM" ' + (ui.depositCustomBank ? 'selected' : '') + '>Custom Bank...</option>' +
              '</select>' +
              '<input id="dep-custom-bank" type="text" placeholder="Enter custom bank name" class="' + (ui.depositCustomBank ? '' : 'hidden') + '" style="margin-top:7px;" />' +
            '</div>' +
            '<div>' +
              '<label class="field-label">Settlement Speed</label>' +
              '<div class="grid-2">' +
                '<label style="display:flex;align-items:center;gap:6px;padding:9px;border-radius:12px;background:var(--surface-2);border:1px solid var(--border);font-size:11.5px;font-weight:700;">' +
                  '<input type="radio" name="dep-speed" value="Instant Demo" checked style="width:auto;accent-color:var(--success);" />' +
                  '<span>Instant Demo</span>' +
                '</label>' +
                '<label style="display:flex;align-items:center;gap:6px;padding:9px;border-radius:12px;background:var(--surface-2);border:1px solid var(--border);font-size:11.5px;font-weight:700;">' +
                  '<input type="radio" name="dep-speed" value="Standard Simulated" style="width:auto;accent-color:var(--success);" />' +
                  '<span>Standard Simulated</span>' +
                '</label>' +
              '</div>' +
            '</div>'
          );
        } else if (m === 'check') {
          methodHtml = (
            '<div class="grid-2">' +
              '<div>' +
                '<label class="field-label">Check Number</label>' +
                '<input id="dep-check-num" type="text" class="mono" placeholder="e.g., 1042" />' +
              '</div>' +
              '<div>' +
                '<label class="field-label">Payer / Memo</label>' +
                '<input id="dep-check-payer" type="text" placeholder="e.g., Client Retainer" />' +
              '</div>' +
            '</div>' +
            '<div class="grid-2">' +
              '<button type="button" data-action="toggle-check" data-side="front" style="padding:11px;border-radius:13px;border:2px ' + (ui.checkFront ? 'solid var(--success)' : 'dashed var(--border)') + ';background:' + (ui.checkFront ? '#ecfdf5' : 'var(--surface-2)') + ';text-align:left;">' +
                '<div style="font-size:11.5px;font-weight:800;color:' + (ui.checkFront ? '#065f46' : 'var(--ink)') + ';">' + (ui.checkFront ? '✓ Front Captured' : 'Capture Front') + '</div>' +
                '<div style="font-size:10px;color:var(--muted);margin-top:2px;">Tap to toggle</div>' +
              '</button>' +
              '<button type="button" data-action="toggle-check" data-side="back" style="padding:11px;border-radius:13px;border:2px ' + (ui.checkBack ? 'solid var(--success)' : 'dashed var(--border)') + ';background:' + (ui.checkBack ? '#ecfdf5' : 'var(--surface-2)') + ';text-align:left;">' +
                '<div style="font-size:11.5px;font-weight:800;color:' + (ui.checkBack ? '#065f46' : 'var(--ink)') + ';">' + (ui.checkBack ? '✓ Back (Endorsed)' : 'Capture Back') + '</div>' +
                '<div style="font-size:10px;color:var(--muted);margin-top:2px;">Tap to toggle</div>' +
              '</button>' +
            '</div>'
          );
        } else if (m === 'card') {
          methodHtml = (
            '<div>' +
              '<div class="row-between" style="margin-bottom:6px;">' +
                '<label class="field-label" style="margin-bottom:0;">Saved External Card</label>' +
                '<button type="button" data-action="open-add-card" data-return-to="deposit" style="font-size:11px;font-weight:800;color:var(--primary);">+ Add Card</button>' +
              '</div>' +
              renderExternalCardsList('deposit') +
            '</div>'
          );
        } else {
          var sys = PAYMENT_SYSTEMS[ui.depositProviderId] || PAYMENT_SYSTEMS.wero;
          var linked = state.connectedWallets.find(function (w) { return w.providerId === sys.id; });

          var linkInfo = linked
            ? '<div style="padding:10px;border-radius:13px;background:' + escapeHtml(sys.softBg) + ';color:' + escapeHtml(sys.softText) + ';font-size:11.5px;font-weight:700;">Linked ' + escapeHtml(sys.name) + ': <span class="mono">' + escapeHtml(linked.handle) + '</span></div>'
            : '<div class="stack-sm" style="padding:10px;border-radius:13px;background:var(--surface-2);border:1px solid var(--border);">' +
                '<div class="row-between">' +
                  '<span style="font-size:11px;font-weight:700;">' + escapeHtml(sys.name) + ' Handle</span>' +
                  '<button type="button" data-action="open-link-wallet" data-return-to="deposit" data-provider="' + escapeHtml(sys.id) + '" style="font-size:11px;font-weight:800;color:var(--primary);">+ Link</button>' +
                '</div>' +
                '<input id="dep-wallet-handle" type="text" value="' + escapeHtml(ui.depositOneTimeHandle) + '" placeholder="' + escapeHtml(sys.placeholder) + '" />' +
              '</div>';

          methodHtml = (
            '<div>' +
              '<label class="field-label">Select Payment System</label>' +
              renderPaymentSystemGrid(sys.id, 'pick-dep-provider') +
            '</div>' +
            linkInfo
          );
        }

        openModal('deposit-modal', (
          '<div class="stack-md">' +
            '<div class="row-between">' +
              '<div>' +
                '<div class="sec-title" style="font-size:15px;">Deposit Money</div>' +
                '<div class="sec-sub">Top up via Bank ACH / SEPA, Check, Card, or Wallets</div>' +
              '</div>' +
              '<button type="button" data-action="close-modal" class="btn-soft" style="border-radius:50%;width:32px;height:32px;">&times;</button>' +
            '</div>' +

            '<div class="seg-group" style="grid-template-columns:repeat(4,1fr);">' +
              '<button type="button" data-action="set-dep-method" data-method="bank" class="seg-tab ' + (m === 'bank' ? 'active' : '') + '">Bank ACH / SEPA</button>' +
              '<button type="button" data-action="set-dep-method" data-method="check" class="seg-tab ' + (m === 'check' ? 'active' : '') + '">Mobile Check</button>' +
              '<button type="button" data-action="set-dep-method" data-method="card" class="seg-tab ' + (m === 'card' ? 'active' : '') + '">Debit Card</button>' +
              '<button type="button" data-action="set-dep-method" data-method="wallets" class="seg-tab ' + (m === 'wallets' ? 'active' : '') + '">Wallets / Pay</button>' +
            '</div>' +

            '<form id="deposit-form" class="stack-md">' +
              '<div>' +
                '<label class="field-label">Destination Account</label>' +
                '<select id="dep-acc-select">' + accOpts + '</select>' +
              '</div>' +

              '<div>' +
                '<div class="row-between" style="margin-bottom:5px;">' +
                  '<label class="field-label" style="margin-bottom:0;">Amount</label>' +
                  '<span id="dep-curr-tag" class="mono" style="font-size:11px;font-weight:800;color:var(--success);">' + escapeHtml(curr) + '</span>' +
                '</div>' +
                '<div style="position:relative;">' +
                  '<span id="dep-sym-tag" class="mono" style="position:absolute;left:12px;top:50%;transform:translateY(-50%);font-size:15px;font-weight:800;color:var(--muted);">' + escapeHtml(sym) + '</span>' +
                  '<input id="dep-amount" type="number" step="0.01" min="0.01" required value="' + escapeHtml(ui.depositAmount) + '" placeholder="0.00" class="mono" style="padding-left:28px;font-size:17px;font-weight:800;" />' +
                '</div>' +
                '<div class="grid-4" style="margin-top:6px;">' +
                  [100, 500, 1000, 2500].map(function (amt) {
                    return '<button type="button" data-action="fill-amount" data-target="dep-amount" data-amount="' + amt + '" class="preset-btn mono">+' + amt + '</button>';
                  }).join('') +
                '</div>' +
                '<div id="dep-bal-preview" class="tr-bal" aria-live="polite"></div>' +
              '</div>' +

              methodHtml +

              '<button type="submit" class="btn-success">Complete Deposit</button>' +
            '</form>' +
          '</div>'
        ));
        syncDepositBalancePreview();
      }

      function openAddCardModal(returnTo) {
        ui.addCardReturnTo = returnTo || 'deposit';
        ui.addCardColor = '#1d4ed8';

        var swatches = CARD_SWATCHES.map(function (sw) {
          var active = sw.hex === ui.addCardColor;
          return (
            '<button type="button" data-action="pick-card-color" data-color="' + sw.hex + '" aria-label="' + sw.name + '" class="card-swatch" style="width:25px;height:25px;border-radius:50%;background:' + sw.hex + ';outline:' + (active ? '2px solid var(--ink)' : 'none') + ';outline-offset:2px;"></button>'
          );
        }).join('');

        openModal('add-card-modal', (
          '<div class="stack-md">' +
            '<div class="row-between">' +
              '<div style="display:flex;align-items:center;gap:8px;">' +
                '<button type="button" data-action="cancel-add-card" class="btn-soft" style="border-radius:50%;width:30px;height:30px;">&larr;</button>' +
                '<div>' +
                  '<div class="sec-title" style="font-size:15px;">Add External Card</div>' +
                  '<div class="sec-sub">Simulated card for account top-ups</div>' +
                '</div>' +
              '</div>' +
              '<button type="button" data-action="fill-sample-card" class="btn-soft" style="background:#eff6ff;color:var(--primary);font-size:11px;">Fill Sample Card</button>' +
            '</div>' +

            '<div id="card-live-preview" style="background:' + ui.addCardColor + ';color:#fff;border-radius:18px;padding:15px;height:132px;display:flex;flex-direction:column;justify-content:space-between;">' +
              '<div class="row-between">' +
                '<span id="prev-card-nick" style="font-size:12px;font-weight:800;">External Card</span>' +
                '<span id="prev-card-net" class="mono" style="padding:2px 6px;border-radius:6px;background:rgba(255,255,255,0.2);font-size:10px;font-weight:800;">CARD</span>' +
              '</div>' +
              '<div id="prev-card-num" class="mono" style="font-size:14.5px;font-weight:800;letter-spacing:0.11em;">&bull;&bull;&bull;&bull; &bull;&bull;&bull;&bull; &bull;&bull;&bull;&bull; &bull;&bull;&bull;&bull;</div>' +
              '<div class="row-between" style="align-items:flex-end;font-size:11px;">' +
                '<span id="prev-card-holder" style="font-weight:700;">JIKS MERCER</span>' +
                '<span id="prev-card-exp" class="mono" style="font-weight:700;">MM/YY</span>' +
              '</div>' +
            '</div>' +

            '<form id="add-card-form" class="stack-sm">' +
              '<div class="grid-2">' +
                '<div>' +
                  '<label class="field-label">Cardholder Name</label>' +
                  '<input id="ac-holder" type="text" required value="' + escapeHtml(state.isDemo ? 'Jiks Mercer' : '') + '" placeholder="Name on card" />' +
                '</div>' +
                '<div>' +
                  '<label class="field-label">Nickname</label>' +
                  '<input id="ac-nick" type="text" placeholder="e.g., Monzo Debit" />' +
                '</div>' +
              '</div>' +
              '<div style="padding:8px 10px;border-radius:11px;background:#fef3c7;color:#78350f;font-size:11px;font-weight:700;">For your safety, only the last 4 digits are saved. Never enter a full card number or CVV.</div>' +
              '<div class="grid-3">' +
                '<div>' +
                  '<label class="field-label">Last 4 Digits</label>' +
                  '<input id="ac-number" type="text" inputmode="numeric" maxlength="4" required placeholder="0366" class="mono" />' +
                '</div>' +
                '<div>' +
                  '<label class="field-label">Network</label>' +
                  '<select id="ac-network">' +
                    '<option value="VISA">Visa</option>' +
                    '<option value="Mastercard">Mastercard</option>' +
                    '<option value="Amex">Amex</option>' +
                    '<option value="Card">Other</option>' +
                  '</select>' +
                '</div>' +
                '<div>' +
                  '<label class="field-label">Expiry</label>' +
                  '<input id="ac-expiry" type="text" inputmode="numeric" maxlength="5" placeholder="MM/YY" class="mono" />' +
                '</div>' +
              '</div>' +
              '<div class="row-between">' +
                '<span style="font-size:11.5px;font-weight:700;">Color Swatch</span>' +
                '<div style="display:flex;gap:7px;">' + swatches + '</div>' +
              '</div>' +
              '<button type="submit" class="btn-primary" style="margin-top:4px;">Save External Card</button>' +
            '</form>' +
          '</div>'
        ));
      }

      function syncCardPreview() {
        var holder = (document.getElementById('ac-holder') && document.getElementById('ac-holder').value.trim()) || 'JIKS MERCER';
        var nick = (document.getElementById('ac-nick') && document.getElementById('ac-nick').value.trim()) || '';
        var numEl = document.getElementById('ac-number');
        var expEl = document.getElementById('ac-expiry');

        var digits = '';
        if (numEl) {
          var only4 = String(numEl.value || '').replace(/\D/g, '').slice(0, 4);
          if (numEl.value !== only4) numEl.value = only4;
          digits = only4;
        }
        var netEl = document.getElementById('ac-network');

        var expText = 'MM/YY';
        if (expEl) {
          var fmtExp = formatExpiry(expEl.value);
          if (expEl.value !== fmtExp) expEl.value = fmtExp;
          expText = fmtExp || 'MM/YY';
        }

        var net = netEl ? netEl.value : 'Card';
        var last4 = digits.length === 4 ? digits : '&bull;&bull;&bull;&bull;';
        var numDisplay = '&bull;&bull;&bull;&bull; &bull;&bull;&bull;&bull; &bull;&bull;&bull;&bull; ' + last4;

        var pNick = document.getElementById('prev-card-nick');
        var pNet = document.getElementById('prev-card-net');
        var pNum = document.getElementById('prev-card-num');
        var pHolder = document.getElementById('prev-card-holder');
        var pExp = document.getElementById('prev-card-exp');
        var badge = document.getElementById('ac-net-badge');

        if (pNick) pNick.textContent = nick || (net + ' Card');
        if (pNet) pNet.textContent = net.toUpperCase();
        if (pNum) pNum.innerHTML = numDisplay;
        if (pHolder) pHolder.textContent = holder.toUpperCase();
        if (pExp) pExp.textContent = expText;
        if (badge) badge.textContent = net;
      }

      function openLinkWalletModal(returnTo, providerId) {
        ui.linkReturnTo = returnTo || 'accounts';
        if (providerId && PAYMENT_SYSTEMS[providerId]) {
          ui.linkProviderId = providerId;
        }
        renderLinkWalletModal();
      }

      function renderLinkWalletModal() {
        var sys = PAYMENT_SYSTEMS[ui.linkProviderId] || PAYMENT_SYSTEMS.wero;
        openModal('link-wallet-modal', (
          '<div class="stack-md">' +
            '<div class="row-between">' +
              '<div style="display:flex;align-items:center;gap:8px;">' +
                '<button type="button" data-action="cancel-link-wallet" class="btn-soft" style="border-radius:50%;width:30px;height:30px;">&larr;</button>' +
                '<div>' +
                  '<div class="sec-title" style="font-size:15px;">Link Payment App</div>' +
                  '<div class="sec-sub">Connect a wallet handle for top-ups &amp; transfers</div>' +
                '</div>' +
              '</div>' +
              '<button type="button" data-action="fill-sample-wallet" class="btn-soft" style="background:#eff6ff;color:var(--primary);font-size:11px;">Sample</button>' +
            '</div>' +

            '<div>' +
              '<label class="field-label">Choose System</label>' +
              renderPaymentSystemGrid(sys.id, 'pick-link-provider') +
            '</div>' +

            '<form id="link-wallet-form" class="stack-sm">' +
              '<div>' +
                '<label class="field-label">' + escapeHtml(sys.fieldLabel) + '</label>' +
                '<input id="lw-handle" type="text" required placeholder="' + escapeHtml(sys.placeholder) + '" />' +
              '</div>' +
              '<div>' +
                '<label class="field-label">Note (Optional)</label>' +
                '<input id="lw-note" type="text" placeholder="' + escapeHtml(sys.speed) + '" />' +
              '</div>' +
              '<button type="submit" class="btn-primary" style="margin-top:4px;">Link ' + escapeHtml(sys.name) + '</button>' +
            '</form>' +
          '</div>'
        ));
      }

      function openNewAccountModal() {
        openModal('open-account-modal', (
          '<div class="stack-md">' +
            '<div class="row-between">' +
              '<div>' +
                '<div class="sec-title" style="font-size:15px;">Open New Account</div>' +
                '<div class="sec-sub">Checking, High-Yield Savings, Wallet, or Goal Pot</div>' +
              '</div>' +
              '<button type="button" data-action="close-modal" class="btn-soft" style="border-radius:50%;width:32px;height:32px;">&times;</button>' +
            '</div>' +

            '<form id="new-account-form" class="stack-sm">' +
              '<div>' +
                '<label class="field-label">Account Type</label>' +
                '<select id="na-type">' +
                  '<option value="Checking">Checking Account</option>' +
                  '<option value="Savings Vault">High-Yield Savings Vault</option>' +
                  '<option value="Multi-Currency Wallet">Multi-Currency Wallet</option>' +
                  '<option value="Goal Pot">Goal Pot</option>' +
                '</select>' +
              '</div>' +
              '<div>' +
                '<label class="field-label">Account Name</label>' +
                '<input id="na-name" type="text" required placeholder="e.g., Travel & Bills Vault" />' +
              '</div>' +
              '<div class="grid-2">' +
                '<div>' +
                  '<label class="field-label">Currency</label>' +
                  '<select id="na-curr" class="mono" style="font-weight:700;">' +
                    '<option value="USD">USD ($)</option>' +
                    '<option value="EUR">EUR (€)</option>' +
                    '<option value="GBP">GBP (£)</option>' +
                  '</select>' +
                '</div>' +
                '<div>' +
                  '<label class="field-label">Initial Balance</label>' +
                  '<input id="na-bal" type="number" step="0.01" min="0" value="250" class="mono" style="font-weight:700;" />' +
                '</div>' +
              '</div>' +
              '<button type="submit" class="btn-primary" style="margin-top:4px;">Open Account</button>' +
            '</form>' +
          '</div>'
        ));
      }

      function openAccountDetailModal(accountId) {
        var acc = state.accounts.find(function (a) { return a.id === accountId; });
        if (!acc) return;

        var idLine = acc.iban
          ? '<div class="row-between"><span style="color:var(--muted);">IBAN</span><button type="button" data-action="copy-val" data-val="' + escapeHtml(acc.iban) + '" data-label="IBAN" class="mono" style="font-weight:700;color:var(--primary);">' + escapeHtml(acc.iban) + '</button></div>' +
            '<div class="row-between"><span style="color:var(--muted);">BIC</span><button type="button" data-action="copy-val" data-val="' + escapeHtml(acc.bic || 'JIKSDEFFXXX') + '" data-label="BIC" class="mono" style="font-weight:700;color:var(--primary);">' + escapeHtml(acc.bic || 'JIKSDEFFXXX') + '</button></div>'
          : '<div class="row-between"><span style="color:var(--muted);">Reference</span><span class="mono" style="font-weight:700;">' + escapeHtml(acc.accountNumber || '—') + '</span></div>' +
            (acc.routing ? '<div class="row-between"><span style="color:var(--muted);">Routing</span><button type="button" data-action="copy-val" data-val="' + escapeHtml(acc.routing) + '" data-label="Routing" class="mono" style="font-weight:700;color:var(--primary);">' + escapeHtml(acc.routing) + '</button></div>' : '');

        var recentAccTx = state.transactions.filter(function (t) { return t.accountId === acc.id; }).slice(0, 4);
        var txHtml = recentAccTx.length
          ? recentAccTx.map(function (tx) {
              var pos = tx.amount >= 0;
              return (
                '<div class="ledger-row" style="padding:7px 0;cursor:default;">' +
                  '<div style="min-width:0;padding-right:8px;">' +
                    '<div style="font-size:11.5px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + escapeHtml(tx.title) + '</div>' +
                    '<div style="font-size:10px;color:var(--muted);">' + escapeHtml(tx.date) + '</div>' +
                  '</div>' +
                  '<span class="mono" style="font-size:11.5px;font-weight:800;color:' + (pos ? 'var(--success)' : 'var(--danger)') + ';flex-shrink:0;">' +
                    (pos ? '+' : '') + escapeHtml(formatMoney(tx.amount, tx.currency)) +
                  '</span>' +
                '</div>'
              );
            }).join('')
          : '<p style="font-size:11.5px;color:var(--muted);padding:8px 0;">No recent entries for this account.</p>';

        var canClose = state.accounts.length > 1;

        openModal('account-detail-modal', (
          '<div class="stack-md">' +
            '<div class="row-between" style="align-items:flex-start;">' +
              '<div>' +
                '<span class="tag-pill" style="background:#eff6ff;color:var(--primary);">' + escapeHtml(acc.type) + '</span>' +
                '<div style="font-size:15.5px;font-weight:800;margin-top:4px;">' + escapeHtml(acc.name) + '</div>' +
                '<div class="mono" style="font-size:20px;font-weight:800;margin-top:2px;">' + escapeHtml(formatMoney(acc.balance, acc.currency)) + '</div>' +
              '</div>' +
              '<button type="button" data-action="close-modal" class="btn-soft" style="border-radius:50%;width:32px;height:32px;">&times;</button>' +
            '</div>' +

            '<div class="surface-card stack-sm" style="background:var(--surface-2);font-size:11.5px;">' +
              idLine +
              '<div class="row-between"><span style="color:var(--muted);">Rate / APY</span><span class="mono" style="font-weight:700;color:var(--success);">' + escapeHtml(acc.apy) + '</span></div>' +
            '</div>' +

            '<div class="grid-2">' +
              '<button type="button" data-action="open-csv-import" data-id="' + escapeHtml(acc.id) + '" class="btn-soft" style="background:var(--primary);color:#fff;padding:9px;">&#8681; Import Bank CSV</button>' +
              '<button type="button" data-action="open-sim-tx" data-id="' + escapeHtml(acc.id) + '" class="btn-soft" style="background:#eff6ff;color:var(--primary);padding:9px;">+ Add Transaction</button>' +
            '</div>' +

            '<details class="surface-card" style="padding:10px 12px;">' +
              '<summary style="font-size:12px;font-weight:800;cursor:pointer;">Edit account</summary>' +
              '<form id="edit-account-form" data-id="' + escapeHtml(acc.id) + '" class="stack-sm" style="margin-top:9px;">' +
                '<div>' +
                  '<label class="field-label">Name</label>' +
                  '<input id="ea-name" type="text" required value="' + escapeHtml(acc.name) + '" />' +
                '</div>' +
                '<div class="grid-2">' +
                  '<div>' +
                    '<label class="field-label">Current balance (' + escapeHtml(acc.currency) + ')</label>' +
                    '<input id="ea-balance" type="number" step="0.01" inputmode="decimal" required value="' + escapeHtml(acc.balance.toFixed(2)) + '" class="mono" />' +
                  '</div>' +
                  '<div>' +
                    '<label class="field-label">Reference (optional)</label>' +
                    '<input id="ea-ref" type="text" maxlength="24" value="' + escapeHtml(acc.accountNumber || '') + '" placeholder="e.g. ••1234" />' +
                  '</div>' +
                '</div>' +
                '<div style="font-size:10.5px;color:var(--muted);">Tip: set the balance to match your banking app after importing. Store only the last digits as a reference.</div>' +
                '<button type="submit" class="btn-primary" style="padding:9px 12px;font-size:12.5px;">Save Changes</button>' +
              '</form>' +
            '</details>' +

            '<div class="grid-2">' +
              '<button type="button" data-action="open-deposit" data-id="' + escapeHtml(acc.id) + '" class="btn-soft" style="background:var(--success);color:#fff;padding:9px;">+ Deposit</button>' +
              '<button type="button" data-action="switch-tab" data-tab="transfer" class="btn-soft" style="padding:9px;">Transfer</button>' +
            '</div>' +

            '<div class="grid-2">' +
              '<button type="button" data-action="open-export-tx" data-account-id="' + escapeHtml(acc.id) + '" data-scope="all" class="btn-soft" style="background:#eef2ff;color:#1e40af;padding:9px;">Export Account Tx</button>' +
              '<button type="button" data-action="toggle-acc-freeze" data-id="' + escapeHtml(acc.id) + '" class="btn-soft" style="padding:9px;">' + (acc.frozen ? 'Unfreeze Account' : 'Freeze Account') + '</button>' +
            '</div>' +

            (canClose
              ? '<button type="button" data-action="close-account" data-id="' + escapeHtml(acc.id) + '" class="btn-soft" style="width:100%;padding:8px;background:#fef2f2;color:var(--danger);border:1px solid #fecaca;">Close Account</button>'
              : '') +

            '<div>' +
              '<div style="font-size:10.5px;font-weight:800;text-transform:uppercase;color:var(--muted);margin-bottom:2px;">Recent Account Activity</div>' +
              txHtml +
            '</div>' +
          '</div>'
        ));
      }

      // -------------------------------------------------------------------------
      // Transfer confirmation (one-page document for a single transaction)
      // -------------------------------------------------------------------------
      /** Stable reference like 6b01ab77-757a-4a17-a09c-3f0e12d4b8a1, derived from the transaction. */
      function txReferenceCode(tx) {
        var seed = String(tx.id) + '|' + tx.amount + '|' + tx.accountId;
        var out = '';
        for (var round = 0; round < 4; round++) {
          var h = 0x811c9dc5 ^ (round * 0x9e3779b1);
          for (var i = 0; i < seed.length; i++) {
            h ^= seed.charCodeAt(i);
            h = Math.imul(h, 0x01000193) >>> 0;
          }
          out += ('00000000' + h.toString(16)).slice(-8);
        }
        return out.slice(0, 8) + '-' + out.slice(8, 12) + '-4' + out.slice(13, 16) + '-' + 'a' + out.slice(17, 20) + '-' + out.slice(20, 32);
      }

      function isoDate(ts) {
        var d = new Date(ts);
        if (isNaN(d.getTime())) return '—';
        return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
      }

      /** Everything the confirmation shows, worked out from one transaction. */
      function txConfirmationData(tx) {
        var acc = state.accounts.find(function (a) { return a.id === tx.accountId; }) || {};
        var out = Number(tx.amount) < 0;
        var internal = tx.subtitle === 'Internal Account Transfer';
        var holder = (state.holderName || '').trim();
        var cpName = String(tx.title || '').replace(/^(Transfer to|Transfer from)\s+/i, '').trim() || '—';
        var cpIban = findIban(tx.subtitle) || findIban(tx.note) || '';
        if (internal) {
          var other = state.accounts.find(function (a) { return a.name === cpName && a.id !== acc.id; });
          if (other && other.iban) cpIban = other.iban;
          cpName = (holder || 'Account holder') + ' · ' + cpName;
        }
        var type;
        if (internal) type = 'Internal Transfer';
        else if (/bank transfer|bank credit|sepa|überweisung|gutschrift/i.test(String(tx.subtitle || '')) || cpIban) type = out ? 'SEPA Credit Transfer' : 'Incoming SEPA Transfer';
        else if (/paypal/i.test((tx.subtitle || '') + ' ' + (acc.name || ''))) type = out ? 'PayPal Payment' : 'PayPal Payment Received';
        else type = out ? 'Outgoing Payment' : 'Incoming Payment';
        var ts = txTimestamp(tx) || Date.now();
        return {
          acc: acc,
          out: out,
          holder: holder,
          type: type,
          valueDate: isoDate(ts),
          opDate: isoDate(ts) + (tx.time ? ' ' + String(tx.time).slice(0, 5) : ''),
          status: tx.status || 'Completed',
          amount: formatMoney(Math.abs(Number(tx.amount)), tx.currency),
          fee: formatMoney(0, tx.currency),
          reference: (tx.note || '').trim() || '—',
          txRef: txReferenceCode(tx),
          cpName: cpName,
          cpIban: cpIban ? formatIban(cpIban) : '—',
          source: tx.source === 'csv' ? 'Bank statement import' : 'Entered in JiksBank',
          generated: new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
        };
      }

      var CONF_CSS =
        '.jbc{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;color:#0f172a;background:#fff;font-size:11px;line-height:1.35;display:flex;flex-direction:column;min-height:100%;}' +
        '.jbc *{box-sizing:border-box;}' +
        '.jbc-band{height:6px;background:linear-gradient(90deg,#1d4ed8,#3b82f6 55%,#10b981);border-radius:3px;}' +
        '.jbc-top{display:flex;justify-content:space-between;align-items:center;margin:18px 0 6px;}' +
        '.jbc-brand{display:flex;align-items:center;gap:8px;}' +
        '.jbc-logo{width:30px;height:30px;border-radius:9px;background:linear-gradient(135deg,#1d4ed8,#3b82f6);color:#fff;font-weight:900;font-size:16px;display:flex;align-items:center;justify-content:center;}' +
        '.jbc-word{font-size:16px;font-weight:900;letter-spacing:-.2px;color:#0f172a;}' +
        '.jbc-word span{color:#1d4ed8;}' +
        '.jbc-gen{font-size:10px;color:#64748b;text-align:right;}' +
        '.jbc-title{font-size:21px;font-weight:800;letter-spacing:-.3px;margin:14px 0 16px;}' +
        '.jbc-head{display:grid;grid-template-columns:1fr 1fr;gap:16px;align-items:start;margin-bottom:22px;}' +
        '.jbc-holder{font-size:12.5px;font-weight:800;margin-bottom:10px;}' +
        '.jbc-kv{display:flex;gap:10px;font-size:10.5px;margin-top:4px;}' +
        '.jbc-kv b{min-width:34px;}' +
        '.jbc-mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;letter-spacing:.2px;}' +
        '.jbc-panel{background:#f1f5f9;border-radius:10px;padding:6px 12px;border-left:3px solid #1d4ed8;}' +
        '.jbc-row{display:flex;justify-content:space-between;gap:10px;padding:6px 0;border-bottom:1px solid #e2e8f0;}' +
        '.jbc-row:last-child{border-bottom:none;}' +
        '.jbc-row b{font-weight:700;color:#334155;white-space:nowrap;}' +
        '.jbc-row span{text-align:right;word-break:break-word;}' +
        '.jbc-sec{font-size:12.5px;font-weight:800;margin:0 0 8px;}' +
        '.jbc-grid{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-bottom:18px;}' +
        '.jbc-amt{font-size:13px;font-weight:800;}' +
        '.jbc-amt.out{color:#dc2626;}' +
        '.jbc-amt.in{color:#059669;}' +
        '.jbc-status{display:inline-block;padding:1px 8px;border-radius:999px;background:#dcfce7;color:#166534;font-weight:800;font-size:10px;}' +
        '.jbc-spacer{flex:1;min-height:24px;}' +
        '.jbc-foot{border-top:1px solid #e2e8f0;padding-top:10px;display:flex;gap:12px;align-items:flex-start;}' +
        '.jbc-seal{flex-shrink:0;width:54px;height:54px;border-radius:50%;border:2px solid #1d4ed8;color:#1d4ed8;display:flex;flex-direction:column;align-items:center;justify-content:center;font-size:7px;font-weight:900;letter-spacing:.6px;text-align:center;line-height:1.15;}' +
        '.jbc-seal i{font-style:normal;font-size:15px;}' +
        '.jbc-fine{font-size:8px;color:#64748b;line-height:1.45;}' +
        '.jbc-fine b{color:#334155;}' +
        '.jbc-base{display:flex;justify-content:space-between;font-size:8.5px;color:#64748b;margin-top:8px;}' +
        '@media (max-width:420px){.jbc-head,.jbc-grid{grid-template-columns:1fr;gap:12px;}}' +
        '@media print{@page{size:A4;margin:14mm;}.jbc{min-height:calc(297mm - 28mm);font-size:11px;}.jbc-head,.jbc-grid{grid-template-columns:1fr 1fr;}' +
          '.jbc-panel,.jbc-band,.jbc-logo,.jbc-status{-webkit-print-color-adjust:exact;print-color-adjust:exact;}}';

      function txConfirmationHtml(tx) {
        var d = txConfirmationData(tx);
        var row = function (k, v, cls) { return '<div class="jbc-row"><b>' + escapeHtml(k) + '</b><span' + (cls ? ' class="' + cls + '"' : '') + '>' + v + '</span></div>'; };
        return (
          '<style>' + CONF_CSS + '</style>' +
          '<div class="jbc">' +
            '<div class="jbc-band"></div>' +
            '<div class="jbc-top">' +
              '<div class="jbc-brand"><div class="jbc-logo">J</div><div class="jbc-word">Jiks<span>Bank</span></div></div>' +
              '<div class="jbc-gen">Generated on ' + escapeHtml(d.generated) + '</div>' +
            '</div>' +
            '<div class="jbc-title">Transfer Confirmation</div>' +
            '<div class="jbc-head">' +
              '<div>' +
                '<div class="jbc-holder">' + escapeHtml(d.holder || 'Account holder') + '</div>' +
                '<div class="jbc-kv"><b>Account</b><span>' + escapeHtml(d.acc.name || '—') + '</span></div>' +
                '<div class="jbc-kv"><b>IBAN</b><span class="jbc-mono">' + escapeHtml(d.acc.iban ? formatIban(d.acc.iban) : '—') + '</span></div>' +
                '<div class="jbc-kv"><b>Currency</b><span>' + escapeHtml(d.acc.currency || tx.currency) + '</span></div>' +
              '</div>' +
              '<div class="jbc-panel">' +
                row('Value Date', escapeHtml(d.valueDate)) +
                row('Operation Date', escapeHtml(d.opDate)) +
                row('Status', '<span class="jbc-status">' + escapeHtml(d.status) + '</span>') +
                row('Type', escapeHtml(d.type)) +
              '</div>' +
            '</div>' +
            '<div class="jbc-grid">' +
              '<div>' +
                '<div class="jbc-sec">Transfer details</div>' +
                '<div class="jbc-panel">' +
                  row('Amount', (d.out ? '−' : '+') + escapeHtml(d.amount), 'jbc-amt ' + (d.out ? 'out' : 'in')) +
                  row('Fee', escapeHtml(d.fee)) +
                  row('Reference', escapeHtml(d.reference)) +
                  row('Transaction Reference', '<span class="jbc-mono">' + escapeHtml(d.txRef) + '</span>') +
                '</div>' +
              '</div>' +
              '<div>' +
                '<div class="jbc-sec">' + (d.out ? 'Beneficiary details' : 'Payer details') + '</div>' +
                '<div class="jbc-panel">' +
                  row('Name', escapeHtml(d.cpName)) +
                  row('Account Number', '<span class="jbc-mono">' + escapeHtml(d.cpIban) + '</span>') +
                  row('Category', escapeHtml(tx.category || 'General')) +
                  row('Recorded via', escapeHtml(d.source)) +
                '</div>' +
              '</div>' +
            '</div>' +
            '<div class="jbc-spacer"></div>' +
            '<div class="jbc-foot">' +
              '<div class="jbc-seal"><i>&#10003;</i>JIKSBANK<br>RECORD</div>' +
              '<div class="jbc-fine">' +
                '<b>About this document.</b> JiksBank is a private personal-finance tracker that keeps your records encrypted on your own device. ' +
                'It is not a bank or payment service and does not move money. This confirmation summarises an entry in the account holder&rsquo;s own JiksBank records' +
                (tx.source === 'csv' ? ', imported from a bank statement' : '') + '. It is not issued by a bank and is not proof that a payment was made. ' +
                'Reference ' + escapeHtml(d.txRef.slice(0, 8).toUpperCase()) + ' identifies this entry in JiksBank (Activity &rarr; Ledger).' +
              '</div>' +
            '</div>' +
            '<div class="jbc-base"><span>&copy; ' + new Date().getFullYear() + ' JiksBank &middot; Personal tracker</span><span>Page 1 of 1</span></div>' +
          '</div>'
        );
      }

      function openTxConfirmation(txId) {
        var tx = state.transactions.find(function (t) { return t.id === txId; });
        if (!tx) return;
        openModal('account-detail-modal', (
          '<div class="stack-md">' +
            '<div class="row-between">' +
              '<button type="button" data-action="inspect-tx" data-tx-id="' + escapeHtml(tx.id) + '" class="btn-soft" style="font-size:11.5px;padding:6px 10px;">&larr; Back</button>' +
              '<div class="sec-title" style="font-size:14px;">Transfer Confirmation</div>' +
              '<button type="button" data-action="close-modal" class="btn-soft" style="border-radius:50%;width:32px;height:32px;">&times;</button>' +
            '</div>' +
            '<div>' +
              '<label class="field-label" for="conf-holder">Account holder name</label>' +
              '<input id="conf-holder" type="text" autocomplete="name" maxlength="80" value="' + escapeHtml(state.holderName || '') + '" placeholder="Your full name" />' +
            '</div>' +
            '<div class="conf-paper"><div id="conf-doc">' + txConfirmationHtml(tx) + '</div></div>' +
            '<button type="button" data-action="print-confirmation" data-tx-id="' + escapeHtml(tx.id) + '" class="btn-primary">&#128196; Save as PDF / Print</button>' +
            '<div class="sim-note" style="text-align:center;">On iPhone: tap Save as PDF, then use the Share button in the print preview to save it to Files.</div>' +
          '</div>'
        ));
      }

      function openTxDetailModal(txId) {
        var tx = state.transactions.find(function (t) { return t.id === txId; });
        if (!tx) return;
        var acc = state.accounts.find(function (a) { return a.id === tx.accountId; });
        var pos = tx.amount >= 0;

        var labels = state.categories.map(function (c) { return c.label; });
        ['General', 'Transfer', 'Deposit'].forEach(function (x) { if (labels.indexOf(x) < 0) labels.push(x); });
        if (labels.indexOf(tx.category) < 0) labels.push(tx.category);
        var catOpts = labels.map(function (l) {
          var st = getCategoryStyle(l);
          return '<option value="' + escapeHtml(l) + '" ' + (l === tx.category ? 'selected' : '') + '>' + escapeHtml(st.icon + ' ' + l) + '</option>';
        }).join('');
        var merchantKey = merchantRuleKey(tx.title);

        openModal('account-detail-modal', (
          '<div class="stack-md">' +
            '<div class="row-between" style="align-items:flex-start;">' +
              '<div style="min-width:0;">' +
                '<span class="tag-pill" style="background:#eff6ff;color:var(--primary);">' + escapeHtml(tx.category) + '</span>' +
                '<div style="font-size:15px;font-weight:800;margin-top:4px;word-break:break-word;">' + escapeHtml(tx.title) + '</div>' +
                '<div class="mono" style="font-size:20px;font-weight:800;color:' + (pos ? 'var(--success)' : 'var(--danger)') + ';margin-top:2px;">' +
                  (pos ? '+' : '') + escapeHtml(formatMoney(tx.amount, tx.currency)) +
                '</div>' +
              '</div>' +
              '<button type="button" data-action="close-modal" class="btn-soft" style="border-radius:50%;width:32px;height:32px;flex-shrink:0;">&times;</button>' +
            '</div>' +

            '<div class="surface-card stack-sm" style="background:var(--surface-2);font-size:12px;">' +
              '<div class="row-between"><span style="color:var(--muted);">Account</span><span style="font-weight:700;">' + escapeHtml(acc ? acc.name : tx.accountId) + '</span></div>' +
              '<div class="row-between"><span style="color:var(--muted);">Date</span><span style="font-weight:700;">' + escapeHtml(tx.date) + (tx.time ? ' &bull; ' + escapeHtml(tx.time) : '') + '</span></div>' +
              (tx.subtitle ? '<div class="row-between" style="align-items:flex-start;"><span style="color:var(--muted);flex-shrink:0;">Details</span><span style="font-weight:700;text-align:right;word-break:break-word;">' + escapeHtml(tx.subtitle) + '</span></div>' : '') +
              (tx.note ? '<div class="row-between" style="align-items:flex-start;"><span style="color:var(--muted);flex-shrink:0;">Note</span><span style="font-weight:700;text-align:right;word-break:break-word;">' + escapeHtml(tx.note) + '</span></div>' : '') +
              '<div class="row-between"><span style="color:var(--muted);">Source</span><span style="font-weight:700;">' + (tx.source === 'csv' ? 'Bank CSV import' : 'Entered in app') + '</span></div>' +
            '</div>' +

            '<form id="tx-category-form" data-tx-id="' + escapeHtml(tx.id) + '" class="surface-card stack-sm">' +
              '<label class="field-label" for="tx-cat-select" style="margin-bottom:0;">Category</label>' +
              '<select id="tx-cat-select">' + catOpts + '</select>' +
              (merchantKey
                ? '<label style="display:flex;align-items:center;gap:8px;font-size:11.5px;font-weight:700;">' +
                    '<input id="tx-cat-learn" type="checkbox" checked />' +
                    '<span>Always use this for &ldquo;' + escapeHtml(merchantKey) + '&rdquo; (past and future)</span>' +
                  '</label>'
                : '') +
              '<button type="submit" class="btn-primary" style="padding:9px 12px;font-size:12.5px;">Save Category</button>' +
            '</form>' +

            '<button type="button" data-action="open-confirmation" data-tx-id="' + escapeHtml(tx.id) + '" class="btn-soft" style="width:100%;padding:10px;">&#128196; ' + (tx.amount < 0 ? 'Transfer' : 'Payment') + ' Confirmation</button>' +
            '<button type="button" data-action="delete-tx" data-tx-id="' + escapeHtml(tx.id) + '" class="btn-soft" style="width:100%;padding:9px;background:#fef2f2;color:var(--danger);border:1px solid #fecaca;">Delete Transaction</button>' +
          '</div>'
        ));
      }

      function openSettingsModal() {
        var total = getCombinedBalance(state);
        var summaryText = 'JiksBank Summary | Accounts: ' + state.accounts.length +
          ' | Combined ' + state.baseCurrency + ': ≈' + formatMoney(total, state.baseCurrency) +
          ' | Transactions: ' + state.transactions.length +
          ' | Categories: ' + state.categories.length;

        var lockOpts = [[0, 'Immediately when I leave the app'], [60000, 'After 1 minute away'], [300000, 'After 5 minutes away']]
          .map(function (o) {
            return '<option value="' + o[0] + '" ' + (state.autoLockMs === o[0] ? 'selected' : '') + '>' + o[1] + '</option>';
          }).join('');

        var currOpts = ['EUR', 'USD', 'GBP'].map(function (c) {
          return '<option value="' + c + '" ' + (state.baseCurrency === c ? 'selected' : '') + '>' + c + '</option>';
        }).join('');

        openModal('settings-modal', (
          '<div class="stack-md">' +
            '<div class="row-between">' +
              '<div>' +
                '<div class="sec-title" style="font-size:15.5px;">Settings</div>' +
                '<div class="sec-sub">Security, backups, imports &amp; data</div>' +
              '</div>' +
              '<button type="button" data-action="close-modal" class="btn-soft" style="border-radius:50%;width:32px;height:32px;">&times;</button>' +
            '</div>' +

            // Security
            '<section class="surface-card stack-sm">' +
              '<div class="row-between">' +
                '<div>' +
                  '<div class="sec-title">Security</div>' +
                  '<div class="sec-sub">Data is encrypted with your passcode (AES-256)</div>' +
                '</div>' +
                '<button type="button" data-action="lock-now" class="btn-soft" style="background:var(--ink-block);color:#fff;">Lock Now</button>' +
              '</div>' +
              '<div class="grid-2">' +
                '<div>' +
                  '<label class="field-label" for="set-autolock">Auto-lock</label>' +
                  '<select id="set-autolock">' + lockOpts + '</select>' +
                '</div>' +
                '<div>' +
                  '<label class="field-label" for="set-theme">Appearance</label>' +
                  '<select id="set-theme">' +
                    [['system', 'Match iPhone'], ['light', 'Light'], ['dark', 'Dark']].map(function (o) {
                      var cur = window.JBTheme ? window.JBTheme.get() : 'system';
                      return '<option value="' + o[0] + '"' + (cur === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
                    }).join('') +
                  '</select>' +
                '</div>' +
              '</div>' +
              '<form id="change-pass-form" class="stack-sm" style="border-top:1px solid var(--border);padding-top:9px;">' +
                '<div style="font-size:11.5px;font-weight:800;">Change passcode</div>' +
                '<input type="text" name="username" autocomplete="username" value="JiksBank" class="hidden" readonly />' +
                '<input id="cp-current" type="password" autocomplete="current-password" placeholder="Current passcode" required />' +
                '<input id="cp-new" type="password" autocomplete="new-password" placeholder="New passcode (min ' + MIN_PASSCODE_LENGTH + ' characters)" required />' +
                '<input id="cp-confirm" type="password" autocomplete="new-password" placeholder="Repeat new passcode" required />' +
                '<button type="submit" class="btn-soft" style="width:100%;padding:9px;">Change Passcode</button>' +
              '</form>' +
            '</section>' +

            // Bank import
            '<section class="surface-card stack-sm">' +
              '<div class="row-between">' +
                '<div>' +
                  '<div class="sec-title">Bank Statement Import</div>' +
                  '<div class="sec-sub">Import a CSV export from your bank</div>' +
                '</div>' +
                '<button type="button" data-action="open-csv-import" class="btn-soft" style="background:var(--primary);color:#fff;">Import CSV</button>' +
              '</div>' +
              '<div style="font-size:11px;color:var(--muted);">Learned category rules: ' + state.categoryRules.length +
                (state.categoryRules.length ? ' &bull; <button type="button" data-action="clear-category-rules" style="color:var(--danger);font-weight:700;font-size:11px;">Clear rules</button>' : '') +
              '</div>' +
              '<div>' +
                '<label class="field-label" for="set-base-curr">Main currency (for totals)</label>' +
                '<select id="set-base-curr">' + currOpts + '</select>' +
              '</div>' +
            '</section>' +

            // Backup
            '<section id="settings-backup-section" class="surface-card stack-sm" style="background:#f8fafc;border-color:#cbd5e1;">' +
              '<div class="row-between">' +
                '<div>' +
                  '<div class="sec-title">Backup &amp; Restore</div>' +
                  '<div class="sec-sub">Backups are encrypted with your current passcode</div>' +
                '</div>' +
                '<span class="tag-pill" style="background:#dbeafe;color:#1e40af;">&#128274; Encrypted</span>' +
              '</div>' +

              '<div class="grid-2">' +
                '<button id="btn-export-json" type="button" data-action="export-json-backup" class="btn-primary" style="padding:10px 12px;font-size:12.5px;" disabled>Preparing…</button>' +
                '<button id="btn-pick-json-file" type="button" data-action="trigger-import-file" class="btn-soft" style="padding:10px 12px;font-size:12.5px;background:#ffffff;border:1px solid var(--border);">Restore from File</button>' +
              '</div>' +
              '<div style="font-size:11px;color:var(--muted);">Keep a recent backup in Files or iCloud Drive. If you forget your passcode, your data and backups cannot be recovered.</div>' +

              '<div class="stack-sm" style="border-top:1px solid var(--border);padding-top:8px;">' +
                '<div class="row-between">' +
                  '<label for="backup-import-textarea" class="field-label" style="margin-bottom:0;">Or paste backup contents</label>' +
                  '<button type="button" data-action="preview-pasted-json" class="btn-soft" style="font-size:10.5px;padding:4px 8px;">Check</button>' +
                '</div>' +
                '<textarea id="backup-import-textarea" rows="2" placeholder="Paste a JiksBank backup here…" class="mono" style="font-size:11px;background:#ffffff;">' + escapeHtml(ui.backupImportDraft) + '</textarea>' +
                '<div id="backup-preview-slot">' + renderBackupPreviewHtml() + '</div>' +
              '</div>' +
            '</section>' +

            '<div class="stack-sm">' +
              '<label class="field-label" style="margin-bottom:0;">External Cards (' + state.externalCards.length + ')</label>' +
              renderExternalCardsList('settings') +
            '</div>' +

            '<div class="stack-sm">' +
              '<label class="field-label" style="margin-bottom:0;">Connected Payment Apps (' + state.connectedWallets.length + ')</label>' +
              renderConnectedWalletsList('settings') +
            '</div>' +

            '<div class="surface-card stack-sm" style="background:var(--surface-2);">' +
              '<div class="row-between">' +
                '<span style="font-size:12px;font-weight:800;">Portfolio Summary</span>' +
                '<button type="button" data-action="copy-val" data-val="' + escapeHtml(summaryText) + '" data-label="Summary" class="btn-soft" style="font-size:11px;padding:5px 9px;">Copy Summary</button>' +
              '</div>' +
              '<div class="mono" style="font-size:11px;color:var(--muted);line-height:1.4;">' + escapeHtml(summaryText) + '</div>' +
            '</div>' +

            '<div class="stack-sm" style="border-top:1px solid var(--border);padding-top:12px;">' +
              '<button type="button" data-action="start-fresh" class="btn-soft" style="width:100%;padding:11px;border:1px solid var(--border);">' +
                (state.isDemo ? 'Clear Demo Data &amp; Track My Real Accounts' : 'Clear All Data &amp; Start Fresh (keep passcode)') +
              '</button>' +
              '<button type="button" data-action="erase-device" class="btn-soft" style="width:100%;padding:11px;background:#fef2f2;color:var(--danger);border:1px solid #fecaca;">Erase Everything on This Device</button>' +
              outdatedFilesNotice() +
              '<div style="text-align:center;font-size:11px;color:var(--muted);">JiksBank version ' + APP_BUILD + '</div>' +
              '<div style="font-size:10.5px;color:var(--muted);text-align:center;">JiksBank v' + APP_VERSION + ' &bull; Your data never leaves this device</div>' +
            '</div>' +
          '</div>'
        ));
        prepareEncryptedBackup().catch(function () {});
      }

      // =========================================================================
      // 9b. AUTO-CATEGORISATION (learned rules + built-in merchant keywords)
      // =========================================================================
      function escapeRegex(s) {
        return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      }

      var BUILTIN_CATEGORY_RULES = [
        // Repaying PayPal "Pay Later" / buyer credit: the purchase itself was already counted.
        { cat: 'Transfer', dir: 'debit', kw: ['paypal (europe)', 'paypal europe', 'paypal ratenzahlung', 'paypal pay later'] },
        { cat: 'Salary', dir: 'credit', kw: ['gehalt', 'lohn', 'salary', 'payroll', 'bezuege', 'wages', 'besoldung', 'paye'] },
        { cat: 'Refund', dir: 'credit', kw: ['erstattung', 'rueckerstattung', 'refund', 'storno', 'retoure', 'rueckzahlung'] },
        { cat: 'Cashback', dir: 'credit', kw: ['cashback', 'cash back'] },
        { cat: 'Rent', dir: 'debit', kw: ['miete', 'rent', 'vermieter', 'hausverwaltung', 'landlord', 'wohnungsbau', 'wohnungsgesellschaft', 'kaltmiete', 'warmmiete'] },
        { cat: 'Groceries', dir: 'debit', kw: ['rewe', 'edeka', 'aldi', 'lidl', 'kaufland', 'netto', 'penny', 'norma', 'tegut', 'globus', 'denns', 'alnatura', 'rossmann', 'dm drogerie', 'dm-drogerie', 'mueller drogerie', 'tesco', 'sainsbury', 'sainsburys', 'asda', 'morrisons', 'waitrose', 'co-op', 'whole foods', 'trader joe', 'walmart', 'kroger', 'safeway', 'costco', 'target', 'carrefour', 'billa', 'hofer', 'jumbo', 'albert heijn', 'mercadona', 'monoprix', 'leclerc', 'intermarche', 'auchan', 'supermarkt', 'supermarket', 'grocery', 'groceries'] },
        { cat: 'Dining', dir: 'debit', kw: ['restaurant', 'cafe', 'coffee', 'starbucks', 'mcdonalds', 'mcdonald', 'burger king', 'kfc', 'subway', 'pizza', 'lieferando', 'uber eats', 'ubereats', 'deliveroo', 'wolt', 'doordash', 'grubhub', 'just eat', 'bistro', 'baeckerei', 'backerei', 'bakery', 'imbiss', 'dominos', 'vapiano', 'kebab', 'sushi', 'pret', 'costa coffee', 'greggs', 'nandos'] },
        { cat: 'Transit', dir: 'debit', kw: ['db vertrieb', 'deutsche bahn', 'db fernverkehr', 'db bahn', 'bvg', 'mvg', 'hvv', 'vbb', 'rmv', 'kvb', 'vrr', 'flixbus', 'flixtrain', 'uber', 'bolt', 'lyft', 'freenow', 'free now', 'tfl', 'trainline', 'shell', 'aral', 'esso', 'jet tankstelle', 'tankstelle', 'parkhaus', 'parking', 'sixt', 'ryanair', 'lufthansa', 'easyjet', 'eurowings', 'deutschlandticket', 'oyster', 'mta', 'amtrak'] },
        { cat: 'Subscriptions', dir: 'debit', kw: ['netflix', 'spotify', 'disney', 'apple.com', 'apple com bill', 'itunes', 'google play', 'youtube', 'amazon prime', 'prime video', 'audible', 'dazn', 'sky deutschland', 'adobe', 'microsoft', 'icloud', 'openai', 'chatgpt', 'patreon', 'dropbox', 'xbox', 'playstation', 'nintendo', 'paramount', 'hbo', 'hulu', 'crunchyroll', 'google payment', 'catholic match', 'tinder', 'bumble', 'badoo', 'social online payments', 'parship', 'elitepartner', 'match.com', 'hinge'] },
        { cat: 'Education', dir: 'debit', kw: ['udemy', 'coursera', 'skillshare', 'duolingo', 'babbel', 'linkedin learning', 'edx', 'masterclass', 'busuu', 'volkshochschule', 'vhs', 'goethe-institut', 'goethe institut'] },
        { cat: 'Shopping', dir: 'debit', kw: ['vinted', 'kleiderkreisel', 'temu', 'amazon', 'amzn', 'ebay', 'zalando', 'otto', 'aliexpress', 'shein', 'wish', 'etsy', 'ikea', 'mediamarkt', 'media markt', 'saturn', 'h&m', 'primark', 'tk maxx', 'about you', 'decathlon', 'kik', 'deichmann', 'zara', 'c&a', 'handyhuellen', 'apple store', 'conrad', 'alternate', 'notebooksbilliger', 'cyberport', 'thalia', 'hugendubel', 'galeria'] },
        { cat: 'Utilities', dir: 'debit', kw: ['strom', 'stadtwerke', 'vattenfall', 'e.on', 'eon energie', 'enbw', 'rwe', 'gasag', 'wasser', 'vodafone', 'telekom', 'o2', 'congstar', '1&1', 'rundfunk', 'ard zdf', 'electric', 'electricity', 'water', 'british gas', 'octopus energy', 'virgin media', 'comcast', 'verizon', 'at&t', 't-mobile', 'internet', 'mobilfunk', 'energie', 'energy', 'yolla', 'lycamobile', 'lebara', 'skype', 'rebtel', 'aldi talk', 'fonic', 'blau.de', 'ortel'] },
        // PayPal person-to-person payments ("Mobile Payment") go to or come from people.
        { cat: 'Friends & Family', dir: 'any', kw: ['mobile payment', 'freunde und familie', 'friends and family'] },
        { cat: 'Transfer', dir: 'any', kw: ['umbuchung', 'eigenuebertrag', 'transfer to', 'transfer from', 'top-up', 'topup', 'aufladung', 'sparplan', 'savings transfer'] }
      ];
      BUILTIN_CATEGORY_RULES.forEach(function (r) {
        r.res = r.kw.map(function (k) { return new RegExp('(^|[^a-z0-9])' + escapeRegex(k) + '($|[^a-z0-9])'); });
      });

      function categoryExists(label) {
        return ['General', 'Transfer', 'Deposit'].indexOf(label) >= 0 ||
          state.categories.some(function (c) { return c.label === label; });
      }

      /** A short, stable key for a merchant, e.g. "REWE SAGT DANKE 4711" -> "rewe sagt danke". */
      function merchantRuleKey(title) {
        var words = window.JBCsv.norm(title)
          .replace(/[0-9]+/g, ' ')
          .replace(/[^a-z&.\- ]+/g, ' ')
          .split(' ')
          .filter(function (w) { return w.replace(/[.\-&]/g, '').length >= 2; });
        var key = words.slice(0, 3).join(' ');
        return key.length >= 3 ? key : '';
      }

      function autoCategory(desc, desc2, amount, bankCategory) {
        var text = window.JBCsv.norm(desc + ' ' + (desc2 || ''));
        for (var i = 0; i < state.categoryRules.length; i++) {
          var rule = state.categoryRules[i];
          if (text.indexOf(rule.match) >= 0 && categoryExists(rule.category)) return rule.category;
        }
        if (bankCategory) {
          var bc = String(bankCategory).toLowerCase().trim();
          var hit = state.categories.find(function (c) { return c.label.toLowerCase() === bc; });
          if (hit) return hit.label;
        }
        for (var j = 0; j < BUILTIN_CATEGORY_RULES.length; j++) {
          var b = BUILTIN_CATEGORY_RULES[j];
          if (b.dir === 'credit' && amount < 0) continue;
          if (b.dir === 'debit' && amount > 0) continue;
          if (!categoryExists(b.cat)) continue;
          if (b.res.some(function (re) { return re.test(text); })) return b.cat;
        }
        return 'General';
      }

      // =========================================================================
      // 9b2. QR / BARCODE SCANNING (camera or photo, decoded on the device)
      // =========================================================================
      var scanStop = null;
      var scanSession = 0;

      function isoDay(ts) {
        return new Date(ts).toISOString().slice(0, 10);
      }

      function parseIsoDay(v) {
        var m = String(v || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
        return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
      }

      function setScanStatus(text) {
        var st = document.getElementById('scan-status');
        if (st) st.textContent = text;
      }

      function closeScanner() {
        scanSession++;
        if (scanStop) {
          try { scanStop(); } catch (e) { /* already stopped */ }
          scanStop = null;
        }
        var ov = document.getElementById('scan-overlay');
        if (ov) ov.classList.add('hidden');
      }

      function openScanner() {
        if (!window.JBScan) {
          showToast('The scanner is not available.', 'error');
          return;
        }
        var ov = document.getElementById('scan-overlay');
        var video = document.getElementById('scan-video');
        if (!ov || !video) return;
        var session = ++scanSession;
        ov.classList.remove('hidden');
        setScanStatus('Starting camera…');
        window.JBScan.startCamera(video, function (res) {
          if (session !== scanSession) return;
          scanStop = null;
          closeScanner();
          if (navigator.vibrate) navigator.vibrate(60);
          applyScanResult(res);
        }, null, document.getElementById('scan-frame'), function (info) {
          if (session !== scanSession) return;
          var diag = document.getElementById('scan-diag');
          if (!diag) return;
          var picture = !info.width ? 'no picture yet'
            : (info.brightness >= 0 && info.brightness < 12 ? 'picture is BLACK' : 'picture OK');
          diag.textContent = 'v' + APP_BUILD + ' • camera ' + info.width + '×' + info.height + ' • ' +
            picture + (info.brightness >= 0 ? ' (' + info.brightness + ')' : '') + ' • ' + info.checks + ' checks in ' +
            info.seconds + 's' + (info.error ? ' • error: ' + info.error : '');
        }).then(function (stop) {
          if (session !== scanSession) {
            stop();
            return;
          }
          scanStop = stop;
          setScanStatus('Looking for a code… hold steady');
          setTimeout(function () {
            if (session === scanSession && scanStop) {
              setScanStatus('Still looking… move a little closer or further away, avoid glare. Or tap "Take photo instead": photos are sharper.');
            }
          }, 9000);
        }).catch(function (err) {
          if (session !== scanSession) return;
          closeScanner();
          showToast(err && err.message ? err.message : 'The camera could not be started.', 'error');
        });
      }

      function scanFromPhoto(file) {
        if (!window.JBScan) return;
        showToast('Reading the picture… this can take a few seconds');
        window.JBScan.decodeFile(file).then(function (res) {
          if (!res) {
            showToast('No QR code or barcode found. Try a sharper, closer picture.', 'error');
            return;
          }
          applyScanResult(res);
        }).catch(function (err) {
          showToast(err && err.message ? err.message : 'Could not read the picture.', 'error');
        });
      }

      function applyScanResult(res) {
        if (!state) return;
        applyParsedDetails(window.JBScan.interpret(res.text, res.format));
      }

      function applyReceiptText(text) {
        if (!state) return;
        var clean = String(text || '').trim();
        if (!clean) {
          showToast('Nothing to read. Copy the receipt text first.', 'error');
          return;
        }
        var r = window.JBScan.parseReceiptText(clean);
        if (!r.merchant && !isFinite(r.amount) && !r.ts) {
          ui.receiptBoxOpen = true;
          ui.receiptDraft = clean;
          renderSimTxModal();
          showToast('No shop, total or date found in that text. Is it the receipt text?', 'error');
          return;
        }
        ui.receiptBoxOpen = false;
        ui.receiptDraft = '';
        applyParsedDetails(r);
      }

      function pasteReceiptText() {
        if (navigator.clipboard && navigator.clipboard.readText) {
          navigator.clipboard.readText().then(function (t) {
            if (t && t.trim()) {
              applyReceiptText(t);
            } else {
              ui.receiptBoxOpen = true;
              renderSimTxModal();
              showToast('The clipboard is empty. Copy the text from the receipt photo first.', 'error');
            }
          }).catch(function () {
            ui.receiptBoxOpen = true;
            renderSimTxModal();
            var box = document.getElementById('receipt-text');
            if (box) box.focus();
          });
        } else {
          ui.receiptBoxOpen = true;
          renderSimTxModal();
        }
      }

      function applyParsedDetails(r) {
        var acc = state.accounts.find(function (a) { return a.id === ui.simAccountId; }) || state.accounts[0];

        ui.simDirection = r.direction === 'credit' ? 'credit' : 'debit';
        ui.simMerchant = r.merchant || '';
        ui.simAmount = isFinite(r.amount) && r.amount ? Math.abs(r.amount).toFixed(2) : '';
        ui.simNote = r.note || '';
        ui.simDate = r.ts ? isoDay(r.ts) : '';
        ui.simTime = r.time || '';

        var cat = autoCategory(r.merchant || '', r.note || '', ui.simDirection === 'debit' ? -1 : 1, '');
        if (cat && cat !== 'General' && categoryExists(cat)) ui.simCategory = cat;
        ensureValidSimCategorySelection(ui.simDirection);

        var todo = [];
        if (!ui.simAmount) todo.push('the amount');
        if (!ui.simMerchant) todo.push('the shop or payee name');
        var text = '\u2713 ' + r.label + ' read.';
        if (todo.length) text += ' Please add ' + todo.join(' and ') + '.';
        else text += ' Check the details, then record it.';
        var warn = todo.indexOf('the amount') >= 0;
        if (r.kind === 'barcode' && todo.length) {
          text += ' (Receipt barcodes only hold the receipt number and date. Tip: "Paste receipt text" fills in the shop and total too.)';
        }
        if (r.unsure && ui.simAmount) {
          text += ' The total was a best guess, so please check it.';
          warn = true;
        }
        if (r.currency && acc && r.currency !== acc.currency) {
          text += ' Note: the code is in ' + r.currency + ' but this account uses ' + acc.currency + '.';
          warn = true;
        }
        ui.scanInfo = { text: text, warn: warn };

        var modal = document.getElementById('sim-tx-modal');
        if (!modal || modal.classList.contains('hidden')) {
          var keep = ui.scanInfo;
          var keepDate = ui.simDate;
          var keepTime = ui.simTime;
          openSimTxModal(null, null);
          ui.scanInfo = keep;
          ui.simDate = keepDate;
          ui.simTime = keepTime;
        }
        renderSimTxModal();
        var focusId = !ui.simMerchant ? 'sim-merchant' : (!ui.simAmount ? 'sim-amount' : null);
        if (focusId) {
          var f = document.getElementById(focusId);
          if (f) f.focus();
        }
      }

      document.addEventListener('visibilitychange', function () {
        if (document.hidden) closeScanner();
      });

      // Redraw when the theme changes (category colours are computed per theme).
      window.addEventListener('jb-theme-change', function () {
        if (!state) return;
        render();
        var open = document.querySelector('.modal-overlay:not(.hidden)');
        if (open && open.id === 'sim-tx-modal') renderSimTxModal();
      });

      // =========================================================================
      // 9c. BANK CSV IMPORT
      // =========================================================================
      var CSV_FIELD_KEYS = ['date', 'amount', 'debit', 'credit', 'desc', 'desc2', 'descCredit', 'balance', 'currency', 'category', 'uid', 'time'];

      function currentCsvAccount() {
        return state.accounts.find(function (a) { return a.id === ui.csvAccountId; }) || state.accounts[0];
      }

      function openCsvImport(accountId) {
        if (accountId && state.accounts.some(function (a) { return a.id === accountId; })) {
          ui.csvAccountId = accountId;
        } else if (!state.accounts.some(function (a) { return a.id === ui.csvAccountId; })) {
          ui.csvAccountId = state.accounts[0] ? state.accounts[0].id : '';
        }
        ui.csv = null;
        renderCsvImportModal();
      }

      function handleCsvFile(file) {
        var reader = new FileReader();
        reader.onload = function () {
          try {
            var text = window.JBCsv.decode(reader.result);
            var analysis = window.JBCsv.analyze(text);
            if (!analysis.dataRows.length) throw new Error('no transaction rows were found');

            var profile = state.importProfiles[analysis.signature];
            if (profile && profile.accountId && state.accounts.some(function (a) { return a.id === profile.accountId; })) {
              ui.csvAccountId = profile.accountId;
            }
            var acc = currentCsvAccount();
            var mapping = {};
            CSV_FIELD_KEYS.forEach(function (k) { mapping[k] = analysis.guess[k] == null ? -1 : analysis.guess[k]; });
            mapping.dateFormat = analysis.dateFormat;
            mapping.decimal = analysis.decimal;
            mapping.flipSign = false;
            mapping.cents = Boolean(analysis.centsLikely);
            if (acc && acc.currency === 'USD' && analysis.guess.date >= 0) {
              var dateSamples = analysis.dataRows.slice(0, 60).map(function (r) { return r[analysis.guess.date]; });
              if (window.JBCsv.isDateAmbiguous(dateSamples)) mapping.dateFormat = 'MDY';
            }
            // Profiles saved before v2 used an older column guesser; ignore them.
            if (profile && profile.v !== 2) profile = null;
            if (profile && profile.mapping) {
              Object.keys(profile.mapping).forEach(function (k) { mapping[k] = profile.mapping[k]; });
            }
            ui.csv = {
              fileName: file.name || 'statement.csv',
              analysis: analysis,
              mapping: mapping,
              useBalanceCol: mapping.balance >= 0,
              addToBalance: true,
              replaceMode: false,
              fromProfile: Boolean(profile),
              centsAuto: Boolean(analysis.centsLikely)
            };
            renderCsvImportModal();
          } catch (err) {
            showToast('Could not read this file: ' + (err && err.message ? err.message : 'unknown error'), 'error');
          }
        };
        reader.onerror = function () { showToast('Could not read the selected file.', 'error'); };
        reader.readAsArrayBuffer(file);
      }

      function makeImportFp(accountId, item) {
        // Files with a unique transaction ID (e.g. PayPal) match exactly on it.
        if (item.uid) return accountId + '|id|' + item.uid;
        return accountId + '|' + item.iso + '|' + Math.round(item.amount * 100) + '|' + window.JBCsv.norm(item.desc).slice(0, 40);
      }

      function computeCsvPlan() {
        var c = ui.csv;
        var acc = currentCsvAccount();
        var built = window.JBCsv.buildRows(c.analysis, c.mapping);
        var existing = {};
        state.transactions.forEach(function (tx) {
          if (tx.accountId === acc.id && tx.importFp) existing[tx.importFp] = (existing[tx.importFp] || 0) + 1;
        });
        var seen = {};
        var fresh = [];
        var dup = 0;
        var sum = 0;
        var currencyMismatch = 0;

        // "Replace" mode: earlier imports into this account dated inside this file's date range are
        // removed and the whole file is imported again (manually added transactions are kept).
        var replaceMode = Boolean(c.replaceMode);
        var replaced = [];
        var replacedSum = 0;
        var keepEdits = {};
        var rangeStart = null, rangeEnd = null;
        built.items.forEach(function (it) {
          if (rangeStart === null || it.ts < rangeStart) rangeStart = it.ts;
          if (rangeEnd === null || it.ts > rangeEnd) rangeEnd = it.ts;
        });
        var earlierInRange = state.transactions.filter(function (tx) {
          var t = Number(tx.ts) || txTimestamp(tx);
          return tx.accountId === acc.id && (tx.source === 'csv' || tx.importFp) && rangeStart !== null && t >= rangeStart && t <= rangeEnd;
        });
        if (replaceMode) {
          replaced = earlierInRange;
          replaced.forEach(function (tx) {
            replacedSum += Number(tx.amount) || 0;
            existing[tx.importFp] = 0;
            // Remember categories/notes you changed by hand, to carry them over. A category the
            // importer picked itself is not kept, so improved category rules apply on re-import.
            if (tx.importFp) {
              var handSet = tx.autoCategory ? tx.category !== tx.autoCategory : tx.category !== 'General';
              keepEdits[tx.importFp] = { category: handSet ? tx.category : '', note: tx.note };
            }
          });
        }

        built.items.forEach(function (it) {
          var fp = makeImportFp(acc.id, it);
          seen[fp] = (seen[fp] || 0) + 1;
          if (it.currency && /^[A-Z]{3}$/.test(it.currency) && it.currency !== acc.currency) currencyMismatch++;
          if (!replaceMode && seen[fp] <= (existing[fp] || 0)) {
            dup++;
            return;
          }
          it.fp = fp;
          it.autoCategory = autoCategory(it.desc, it.desc2, it.amount, it.bankCategory);
          it.category = keepEdits[fp] && keepEdits[fp].category && categoryExists(keepEdits[fp].category) ? keepEdits[fp].category : it.autoCategory;
          it.note = keepEdits[fp] ? keepEdits[fp].note || '' : '';
          sum += it.amount;
          fresh.push(it);
        });

        // Newest balance in the file (files may be sorted newest-first or oldest-first).
        var latestBalance = null;
        var withBal = built.items.filter(function (it) { return it.balance !== null; });
        if (withBal.length) {
          var descending = withBal[0].ts >= withBal[withBal.length - 1].ts;
          var maxTs = Math.max.apply(null, withBal.map(function (it) { return it.ts; }));
          var newest = withBal.filter(function (it) { return it.ts === maxTs; });
          latestBalance = (descending ? newest[0] : newest[newest.length - 1]).balance;
        }

        return {
          account: acc,
          total: built.items.length,
          fresh: fresh,
          dup: dup,
          skipped: built.skipped,
          sum: Math.round(sum * 100) / 100,
          latestBalance: latestBalance,
          currencyMismatch: currencyMismatch,
          replaceMode: replaceMode,
          replaced: replaced,
          replacedSum: Math.round(replacedSum * 100) / 100,
          earlierInRange: earlierInRange.length,
          rangeStart: rangeStart,
          rangeEnd: rangeEnd
        };
      }

      function csvColumnSelect(id, field, label, allowNone) {
        var c = ui.csv;
        var first = c.analysis.dataRows[0] || [];
        var opts = (allowNone ? '<option value="-1">— None —</option>' : '') +
          c.analysis.headers.map(function (h, idx) {
            var sample = first[idx] ? ' · ' + String(first[idx]).slice(0, 18) : '';
            return '<option value="' + idx + '" ' + (c.mapping[field] === idx ? 'selected' : '') + '>' + escapeHtml(h + sample) + '</option>';
          }).join('');
        return (
          '<div>' +
            '<label class="field-label" for="' + id + '">' + label + '</label>' +
            '<select id="' + id + '" data-csv-field="' + field + '">' + opts + '</select>' +
          '</div>'
        );
      }

      function renderCsvImportModal() {
        var bodyEl = document.getElementById('csv-import-modal-body');
        var prevScroll = bodyEl && !document.getElementById('csv-import-modal').classList.contains('hidden') ? bodyEl.scrollTop : 0;
        var acc = currentCsvAccount();
        if (!acc) return;

        var accOpts = state.accounts.map(function (a) {
          return '<option value="' + escapeHtml(a.id) + '" ' + (a.id === acc.id ? 'selected' : '') + '>' + escapeHtml(a.name) + ' (' + escapeHtml(a.currency) + ')</option>';
        }).join('');

        var head = (
          '<div class="row-between">' +
            '<div>' +
              '<div class="sec-title" style="font-size:15px;">Import Bank CSV</div>' +
              '<div class="sec-sub">The file is read on this device only. Nothing is uploaded.</div>' +
            '</div>' +
            '<button type="button" data-action="close-modal" class="btn-soft" style="border-radius:50%;width:32px;height:32px;">&times;</button>' +
          '</div>' +
          '<div>' +
            '<label class="field-label" for="csv-acc">Import into account</label>' +
            '<select id="csv-acc">' + accOpts + '</select>' +
          '</div>' +
          outdatedFilesNotice()
        );

        var html;
        if (!ui.csv) {
          html = (
            '<div class="stack-md">' +
              head +
              (state.isDemo
                ? '<div class="stack-sm" style="padding:10px;border-radius:12px;background:#fef3c7;color:#78350f;font-size:11.5px;font-weight:700;">' +
                    '<span>You are still using demo data. Clear it first so your real transactions are not mixed with sample ones.</span>' +
                    '<button type="button" data-action="start-fresh" class="btn-soft" style="background:#fff;color:#78350f;">Clear Demo Data &amp; Set Up My Accounts</button>' +
                  '</div>'
                : '') +
              '<button type="button" data-action="csv-pick-file" class="btn-primary" style="padding:14px;">Choose CSV File</button>' +
              '<div class="surface-card stack-sm" style="background:var(--surface-2);font-size:11.5px;line-height:1.45;">' +
                '<div style="font-weight:800;">How to get the file</div>' +
                '<div>1. In your bank&rsquo;s app or online banking, open the account&rsquo;s transactions.</div>' +
                '<div>2. Choose <b>Export</b> / <b>Download</b> / <b>Umsätze exportieren</b> and pick <b>CSV</b>.</div>' +
                '<div>3. Save it to the Files app, then tap <b>Choose CSV File</b> above.</div>' +
                '<div style="color:var(--muted);">Works with most banks (e.g. Sparkasse, DKB, ING, N26, Revolut, Monzo, Chase). PayPal activity exports are supported too. Re-importing an overlapping period skips transactions that are already here, or you can choose to replace them with the newer file.</div>' +
              '</div>' +
            '</div>'
          );
        } else {
          var c = ui.csv;
          var m = c.mapping;
          var plan = computeCsvPlan();
          var useSplit = m.amount < 0;

          var previewRows = plan.fresh.slice(0, 8).map(function (it) {
            var st = getCategoryStyle(it.category);
            var pos = it.amount >= 0;
            return (
              '<div class="ledger-row" style="cursor:default;padding:7px 2px;">' +
                '<div style="display:flex;align-items:center;gap:8px;min-width:0;">' +
                  '<div class="cat-badge-icon" style="width:28px;height:28px;background:' + st.bg + ';color:' + st.text + ';">' + escapeHtml(st.icon) + '</div>' +
                  '<div style="min-width:0;">' +
                    '<div style="font-size:11.5px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + escapeHtml(it.desc) + '</div>' +
                    '<div style="font-size:10px;color:var(--muted);">' + escapeHtml(formatDateLabel(it.ts)) + ' &bull; ' + escapeHtml(it.category) + '</div>' +
                  '</div>' +
                '</div>' +
                '<span class="mono" style="font-size:11.5px;font-weight:800;flex-shrink:0;color:' + (pos ? 'var(--success)' : 'var(--danger)') + ';">' + (pos ? '+' : '') + escapeHtml(formatMoney(it.amount, acc.currency)) + '</span>' +
              '</div>'
            );
          }).join('');

          var balanceOption = m.balance >= 0 && plan.latestBalance !== null
            ? '<label style="display:flex;align-items:flex-start;gap:8px;font-size:11.5px;font-weight:700;">' +
                '<input id="csv-usebal" type="checkbox" ' + (c.useBalanceCol ? 'checked' : '') + ' />' +
                '<span>Set account balance to the newest balance in the file (' + escapeHtml(formatMoney(plan.latestBalance, acc.currency)) + ')</span>' +
              '</label>'
            : '<label style="display:flex;align-items:flex-start;gap:8px;font-size:11.5px;font-weight:700;">' +
                '<input id="csv-addbal" type="checkbox" ' + (c.addToBalance ? 'checked' : '') + ' />' +
                '<span>' + (plan.replaceMode
                  ? 'Adjust the account balance by the difference (' + ((plan.sum - plan.replacedSum) >= 0 ? '+' : '') + escapeHtml(formatMoney(plan.sum - plan.replacedSum, acc.currency)) + ')'
                  : 'Add the imported total (' + (plan.sum >= 0 ? '+' : '') + escapeHtml(formatMoney(plan.sum, acc.currency)) + ') to the account balance') + '</span>' +
              '</label>';

          html = (
            '<div class="stack-md">' +
              head +
              '<div class="row-between" style="padding:9px 11px;border-radius:12px;background:var(--surface-2);font-size:11.5px;">' +
                '<span style="font-weight:800;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">&#128196; ' + escapeHtml(c.fileName) + '</span>' +
                '<button type="button" data-action="csv-pick-file" style="font-weight:800;color:var(--primary);flex-shrink:0;">Change</button>' +
              '</div>' +
              (c.centsAuto && c.mapping.cents ? '<div style="font-size:11px;color:var(--success);font-weight:700;">&#10003; This file writes amounts in cents (63000 = 630.00), so they are divided by 100. Untick under Columns &amp; formats if that is wrong.</div>' : '') +
              (c.fromProfile ? '<div style="font-size:11px;color:var(--success);font-weight:700;">&#10003; Using the column settings you saved for this bank format.</div>' : '') +

              (c.analysis.paypal
                ? '<div style="padding:9px 11px;border-radius:12px;background:#ecfdf5;color:#065f46;font-size:11px;font-weight:700;line-height:1.45;">&#10003; PayPal file recognised. Using ' + c.analysis.paypal.kept + ' payments, refunds and money received. ' +
                    c.analysis.paypal.internal + ' internal PayPal rows (bank/card top-ups, currency conversions, withdrawals) are left out so nothing is counted twice.' +
                    (c.analysis.paypal.converted ? ' ' + c.analysis.paypal.converted + ' foreign-currency payments use the ' + escapeHtml(c.analysis.paypal.home) + ' amount you were charged.' : '') +
                  '</div>'
                : '') +
              (plan.earlierInRange
                ? '<div class="stack-sm" style="padding:9px 11px;border-radius:12px;background:var(--surface-2);font-size:11.5px;">' +
                    '<div style="font-weight:800;">' + plan.earlierInRange + ' transaction' + (plan.earlierInRange === 1 ? ' was' : 's were') + ' imported into ' + escapeHtml(acc.name) + ' before for ' +
                      escapeHtml(formatDateLabel(plan.rangeStart)) + ' – ' + escapeHtml(formatDateLabel(plan.rangeEnd)) + '</div>' +
                    '<label style="display:flex;align-items:flex-start;gap:8px;font-weight:700;">' +
                      '<input type="radio" name="csv-mode" id="csv-mode-keep" style="flex-shrink:0;margin-top:2px;" ' + (plan.replaceMode ? '' : 'checked') + ' />' +
                      '<span>Keep them and add only new transactions</span>' +
                    '</label>' +
                    '<label style="display:flex;align-items:flex-start;gap:8px;font-weight:700;">' +
                      '<input type="radio" name="csv-mode" id="csv-mode-replace" style="flex-shrink:0;margin-top:2px;" ' + (plan.replaceMode ? 'checked' : '') + ' />' +
                      '<span>Replace them with this file (latest version wins). Transactions you added by hand are kept; categories you changed are carried over.</span>' +
                    '</label>' +
                  '</div>'
                : '') +
              '<div class="row-between" style="flex-wrap:wrap;gap:6px;">' +
                '<span class="tag-pill" style="background:#dcfce7;color:#166534;">' + plan.fresh.length + (plan.replaceMode ? ' to import' : ' new') + '</span>' +
                (plan.replaceMode
                  ? '<span class="tag-pill" style="background:#fef2f2;color:#991b1b;">' + plan.replaced.length + ' replaced</span>'
                  : '<span class="tag-pill" style="background:#e0f2fe;color:#075985;">' + plan.dup + ' already imported</span>') +
                '<span class="tag-pill" style="background:' + (plan.skipped ? '#fef3c7' : 'var(--surface-2)') + ';color:' + (plan.skipped ? '#92400e' : 'var(--muted)') + ';">' + plan.skipped + ' unreadable rows</span>' +
              '</div>' +
              (plan.currencyMismatch
                ? '<div style="padding:9px 11px;border-radius:12px;background:#fef3c7;color:#78350f;font-size:11px;font-weight:700;">' + plan.currencyMismatch + ' rows are in a different currency than ' + escapeHtml(acc.name) + ' (' + escapeHtml(acc.currency) + '). Amounts are imported as they appear in the file.</div>'
                : '') +

              '<div class="surface-card stack-sm">' +
                '<div class="sec-title" style="font-size:12.5px;">Preview' + (plan.fresh.length > 8 ? ' (first 8 of ' + plan.fresh.length + ')' : '') + '</div>' +
                (previewRows || '<p style="font-size:11.5px;color:var(--muted);padding:6px 0;">' + (plan.total ? 'Everything in this file is already imported.' : 'No readable transactions. Check the columns and formats below.') + '</p>') +
              '</div>' +

              '<details class="surface-card" ' + (plan.total && !plan.skipped ? '' : 'open') + ' style="padding:10px 12px;">' +
                '<summary style="font-size:12px;font-weight:800;cursor:pointer;">Columns &amp; formats</summary>' +
                '<div class="stack-sm" style="margin-top:9px;">' +
                  '<div class="grid-2">' +
                    csvColumnSelect('csv-map-date', 'date', 'Date', false) +
                    csvColumnSelect('csv-map-desc', 'desc', 'Description', false) +
                  '</div>' +
                  '<div class="grid-2">' +
                    csvColumnSelect('csv-map-amount', 'amount', 'Amount (+/-)', true) +
                    csvColumnSelect('csv-map-desc2', 'desc2', 'Extra details', true) +
                  '</div>' +
                  (useSplit
                    ? '<div class="grid-2">' +
                        csvColumnSelect('csv-map-debit', 'debit', 'Money out', true) +
                        csvColumnSelect('csv-map-credit', 'credit', 'Money in', true) +
                      '</div>'
                    : '') +
                  '<div class="grid-2">' +
                    csvColumnSelect('csv-map-balance', 'balance', 'Balance', true) +
                    csvColumnSelect('csv-map-descCredit', 'descCredit', 'Payer (money in)', true) +
                  '</div>' +
                  '<div class="grid-2">' +
                    '<div>' +
                      '<label class="field-label" for="csv-datefmt">Date format</label>' +
                      '<select id="csv-datefmt">' +
                        [['DMY', 'Day first (31.12.2026)'], ['MDY', 'Month first (12/31/2026)'], ['YMD', 'Year first (2026-12-31)'], ['TEXT', 'Month name (31 Dec 2026)']].map(function (o) {
                          return '<option value="' + o[0] + '" ' + (m.dateFormat === o[0] ? 'selected' : '') + '>' + o[1] + '</option>';
                        }).join('') +
                      '</select>' +
                    '</div>' +
                    '<div>' +
                      '<label class="field-label" for="csv-decimal">Number format</label>' +
                      '<select id="csv-decimal">' +
                        '<option value="," ' + (m.decimal === ',' ? 'selected' : '') + '>1.234,56</option>' +
                        '<option value="." ' + (m.decimal === '.' ? 'selected' : '') + '>1,234.56</option>' +
                      '</select>' +
                    '</div>' +
                  '</div>' +
                  '<label style="display:flex;align-items:flex-start;gap:8px;font-size:11.5px;font-weight:700;">' +
                    '<input id="csv-flip" type="checkbox" ' + (m.flipSign ? 'checked' : '') + ' />' +
                    '<span>Spending shows as positive numbers in this file (common for credit cards)</span>' +
                  '</label>' +
                  '<label style="display:flex;align-items:flex-start;gap:8px;font-size:11.5px;font-weight:700;">' +
                    '<input id="csv-cents" type="checkbox" ' + (m.cents ? 'checked' : '') + ' />' +
                    '<span>Amounts are 100× too big (file stores cents, e.g. 1999 = 19.99)</span>' +
                  '</label>' +
                '</div>' +
              '</details>' +

              balanceOption +

              '<button type="button" data-action="csv-apply" class="' + (plan.replaceMode ? 'btn-primary' : 'btn-success') + '" ' + (plan.fresh.length ? '' : 'disabled') + '>' +
                (plan.replaceMode
                  ? 'Replace ' + plan.replaced.length + ' &amp; Import ' + plan.fresh.length
                  : 'Import ' + plan.fresh.length + ' Transaction' + (plan.fresh.length === 1 ? '' : 's')) +
              '</button>' +
            '</div>'
          );
        }

        openModal('csv-import-modal', html);
        if (prevScroll && bodyEl) bodyEl.scrollTop = prevScroll;
      }

      function applyCsvImport() {
        if (!ui.csv) return;
        var plan = computeCsvPlan();
        var acc = plan.account;
        if (!plan.fresh.length) {
          showToast('Nothing new to import.', 'info');
          return;
        }
        if (plan.replaceMode && plan.replaced.length) {
          var gone = {};
          plan.replaced.forEach(function (tx) { gone[tx.id] = true; });
          state.transactions = state.transactions.filter(function (tx) { return !gone[tx.id]; });
          state.selectedTxIds = state.selectedTxIds.filter(function (id) { return !gone[id]; });
        }
        var stamp = Date.now();
        plan.fresh.forEach(function (it, i) {
          state.transactions.push({
            id: 'tx_imp_' + stamp + '_' + i,
            accountId: acc.id,
            title: it.desc.slice(0, 90),
            subtitle: it.desc2 ? it.desc2.slice(0, 140) : 'Bank import',
            category: it.category,
            status: 'Completed',
            amount: it.amount,
            currency: acc.currency,
            date: formatDateLabel(it.ts),
            time: it.time || '',
            note: it.note || '',
            ts: it.ts,
            importFp: it.fp,
            autoCategory: it.autoCategory,
            source: 'csv'
          });
        });

        if (ui.csv.mapping.balance >= 0 && plan.latestBalance !== null && ui.csv.useBalanceCol) {
          acc.balance = Math.round(plan.latestBalance * 100) / 100;
        } else if (ui.csv.addToBalance) {
          acc.balance = Math.round((acc.balance + plan.sum - (plan.replaceMode ? plan.replacedSum : 0)) * 100) / 100;
        }

        var saved = {};
        CSV_FIELD_KEYS.concat(['dateFormat', 'decimal', 'flipSign', 'cents']).forEach(function (k) { saved[k] = ui.csv.mapping[k]; });
        state.importProfiles[ui.csv.analysis.signature] = { v: 2, mapping: saved, accountId: acc.id, savedAt: new Date().toISOString() };

        sortTransactions();
        state.selectedTxIds = [];
        state.filters = { search: '', accountId: acc.id, category: 'ALL', txType: 'ALL', sort: (state.filters && state.filters.sort) || 'date_desc' };
        state.activeTab = 'activity';
        ui.csv = null;
        saveState();
        closeAllModals();
        render();
        showToast(plan.replaceMode && plan.replaced.length
          ? 'Replaced ' + plan.replaced.length + ' earlier imports with ' + plan.fresh.length + ' from this file'
          : 'Imported ' + plan.fresh.length + ' transactions into ' + acc.name, 'success');
      }

      // =========================================================================
      // 9d. LOCK SCREEN, FIRST-RUN SETUP & AUTO-LOCK
      // =========================================================================
      var IDLE_LOCK_MS = 5 * 60 * 1000;
      var lockUi = {
        mode: 'loading',      // loading | unsupported | setup-pass | setup-data | unlock | forgot
        busy: false,
        error: '',
        hasLegacy: false,
        keepKey: false,       // "start fresh" from Settings keeps the current passcode
        restoreEnv: null      // encrypted backup chosen during setup
      };
      var lastInteraction = Date.now();
      var hiddenAt = 0;

      function getLockout() {
        try {
          var v = JSON.parse(localStorage.getItem(LOCKOUT_LS_KEY) || 'null');
          if (v && typeof v === 'object') return { count: Number(v.count) || 0, until: Number(v.until) || 0 };
        } catch (_) {}
        return { count: 0, until: 0 };
      }

      function setLockout(v) {
        try { localStorage.setItem(LOCKOUT_LS_KEY, JSON.stringify(v)); } catch (_) {}
      }

      function showLockScreen() {
        var el = document.getElementById('lock-screen');
        if (el) el.classList.remove('hidden');
        document.body.classList.add('locked');
      }

      function hideLockScreen() {
        var el = document.getElementById('lock-screen');
        if (el) {
          el.classList.add('hidden');
          el.innerHTML = '';
        }
        document.body.classList.remove('locked');
      }

      function lockLogo(sub) {
        return (
          '<div class="lock-logo">J</div>' +
          '<div class="lock-title">JiksBank</div>' +
          '<div class="lock-sub">' + sub + '</div>'
        );
      }

      function lockError() {
        return lockUi.error ? '<div class="lock-error">' + escapeHtml(lockUi.error) + '</div>' : '';
      }

      // Hidden username field lets iCloud Keychain offer to save the passcode and fill it with Face ID.
      var KEYCHAIN_USER_FIELD = '<input type="text" name="username" autocomplete="username" value="JiksBank" class="sr-only" tabindex="-1" aria-hidden="true" readonly />';

      function renderLockScreen() {
        var el = document.getElementById('lock-screen');
        if (!el) return;
        var html = '';
        var lockout = getLockout();
        var waitSec = Math.max(0, Math.ceil((lockout.until - Date.now()) / 1000));

        if (lockUi.mode === 'loading') {
          html = '<div class="lock-card">' + lockLogo('Loading…') + '</div>';
        } else if (lockUi.mode === 'unsupported') {
          html = (
            '<div class="lock-card">' + lockLogo('Secure storage is not available') +
              '<p class="lock-text">JiksBank encrypts your data, which browsers only allow on a secure (https://) address. ' +
              'Open the app from its GitHub Pages link (https://…github.io/…) and add it to your Home Screen from there.</p>' +
            '</div>'
          );
        } else if (lockUi.mode === 'setup-pass') {
          html = (
            '<form id="lock-setup-form" class="lock-card" autocomplete="on">' + lockLogo('Create a passcode to protect your data') +
              '<ul class="lock-list">' +
                '<li>Everything is encrypted on this iPhone with this passcode.</li>' +
                '<li>Nothing is sent to any server.</li>' +
                '<li><b>There is no reset.</b> If you forget it, the data cannot be recovered. Keep backups.</li>' +
              '</ul>' +
              KEYCHAIN_USER_FIELD +
              '<input id="lock-new-pass" type="password" autocomplete="new-password" placeholder="Passcode (min ' + MIN_PASSCODE_LENGTH + ' characters)" required />' +
              '<input id="lock-new-pass2" type="password" autocomplete="new-password" placeholder="Repeat passcode" required />' +
              '<div class="lock-hint">Longer is stronger. A short number PIN is quicker to type but easier to guess if someone copies your phone&rsquo;s data.</div>' +
              lockError() +
              '<button type="submit" class="btn-primary">Continue</button>' +
            '</form>'
          );
        } else if (lockUi.mode === 'setup-data') {
          html = (
            '<div class="lock-card">' + lockLogo(lockUi.keepKey ? 'Start fresh' : 'How do you want to start?') +
              (lockUi.restoreEnv
                ? '<form id="lock-restore-form" class="stack-sm" style="width:100%;">' +
                    '<div class="lock-text" style="text-align:left;">Encrypted backup selected. Enter the passcode that was in use when it was made.</div>' +
                    '<input id="lock-restore-pass" type="password" autocomplete="off" placeholder="Backup passcode" required />' +
                    lockError() +
                    '<button type="submit" class="btn-primary"' + (lockUi.busy ? ' disabled' : '') + '>' + (lockUi.busy ? 'Decrypting…' : 'Restore Backup') + '</button>' +
                    '<button type="button" data-action="lock-restore-cancel" class="btn-soft" style="width:100%;">Back</button>' +
                  '</form>'
                : '<form id="lock-start-form" class="stack-sm" style="width:100%;">' +
                    '<div style="font-size:12.5px;font-weight:800;text-align:left;">Track my real accounts</div>' +
                    '<input id="lock-acc-name" type="text" placeholder="Account name (e.g. Sparkasse Giro)" maxlength="40" />' +
                    '<div class="grid-2">' +
                      '<select id="lock-acc-curr"><option value="EUR">EUR (€)</option><option value="USD">USD ($)</option><option value="GBP">GBP (£)</option></select>' +
                      '<input id="lock-acc-bal" type="number" step="0.01" inputmode="decimal" placeholder="Current balance" />' +
                    '</div>' +
                    lockError() +
                    '<button type="submit" class="btn-primary"' + (lockUi.busy ? ' disabled' : '') + '>' + (lockUi.busy ? 'Setting up…' : 'Start With My Accounts') + '</button>' +
                  '</form>' +
                  '<div class="lock-divider">or</div>' +
                  '<button type="button" data-action="lock-restore-pick" class="btn-soft lock-alt">Restore From a Backup File</button>' +
                  (lockUi.hasLegacy && !lockUi.keepKey ? '<button type="button" data-action="lock-start-legacy" class="btn-soft lock-alt">Use Prototype Data Found on This Device</button>' : '') +
                  '<button type="button" data-action="lock-start-demo" class="btn-soft lock-alt">Explore With Demo Data</button>' +
                  (lockUi.keepKey ? '<button type="button" data-action="lock-cancel-fresh" class="btn-soft lock-alt">Cancel</button>' : '')) +
              '<input id="lock-restore-file" type="file" accept=".json,.jiksbank,application/json,text/plain" class="hidden" />' +
            '</div>'
          );
        } else if (lockUi.mode === 'forgot') {
          html = (
            '<div class="lock-card">' + lockLogo('Forgot your passcode?') +
              '<p class="lock-text">Your data is encrypted with the passcode and cannot be recovered without it. ' +
              'You can erase this device&rsquo;s data and start again, then restore an encrypted backup if you remember <i>its</i> passcode.</p>' +
              '<button type="button" data-action="lock-erase" class="btn-soft" style="width:100%;padding:12px;background:#fef2f2;color:var(--danger);border:1px solid #fecaca;">Erase Data on This Device</button>' +
              '<button type="button" data-action="lock-back-unlock" class="btn-soft lock-alt">Back</button>' +
            '</div>'
          );
        } else {
          html = (
            '<form id="lock-unlock-form" class="lock-card" autocomplete="on">' + lockLogo('Locked &bull; Enter your passcode') +
              KEYCHAIN_USER_FIELD +
              '<input id="lock-pass" type="password" autocomplete="current-password" placeholder="Passcode" required ' + (waitSec ? 'disabled' : '') + ' />' +
              (waitSec ? '<div class="lock-error">Too many attempts. Try again in ' + waitSec + 's.</div>' : lockError()) +
              '<button type="submit" class="btn-primary"' + (lockUi.busy || waitSec ? ' disabled' : '') + '>' + (lockUi.busy ? 'Unlocking…' : 'Unlock') + '</button>' +
              '<button type="button" data-action="lock-forgot" class="lock-link">Forgot passcode?</button>' +
            '</form>'
          );
          if (waitSec) setTimeout(function () { if (lockUi.mode === 'unlock' && !state) renderLockScreen(); }, 1000);
        }
        el.innerHTML = html;
        showLockScreen();
        var first = el.querySelector('input:not([type="hidden"]):not(.sr-only):not([disabled]):not(.hidden)');
        if (first && !isTouchDevice()) first.focus();
      }

      function afterUnlock(message) {
        hideLockScreen();
        lastInteraction = Date.now();
        render();
        var statusEl = document.getElementById('init-status-label');
        if (statusEl) statusEl.textContent = state.isDemo ? 'Demo data • ' + state.accounts.length + ' accounts' : 'Personal tracker • ' + state.accounts.length + ' account' + (state.accounts.length === 1 ? '' : 's');
        requestPersistentStorage();
        if (message) showToast(message, 'info');
      }

      function lockApp() {
        closeScanner();
        if (!state) return;
        flushSave();
        state = null;
        vaultKey = null;
        ui.preparedBackup = null;
        ui.backupPreview = null;
        ui.pendingEncryptedBackup = null;
        ui.backupImportDraft = '';
        ui.csv = null;
        closeAllModals();
        var mainEl = document.getElementById('main-scroll');
        if (mainEl) mainEl.innerHTML = '';
        lockUi.mode = 'unlock';
        lockUi.error = '';
        lockUi.busy = false;
        renderLockScreen();
      }

      function finishSetup(newState, message) {
        var keyPromise = lockUi.keepKey && vaultKey
          ? Promise.resolve(vaultKey)
          : window.JBVault.createKey(lockUi.pendingPass);
        return keyPromise.then(function (keyInfo) {
          vaultKey = keyInfo;
          state = newState;
          sortTransactions();
          lockUi.pendingPass = null;
          lockUi.keepKey = false;
          lockUi.restoreEnv = null;
          lockUi.busy = false;
          lockUi.error = '';
          return flushSave();
        }).then(function () {
          wipeLegacyPlaintext();
          setLockout({ count: 0, until: 0 });
          afterUnlock(message);
        });
      }

      function onSetupError(err) {
        lockUi.busy = false;
        lockUi.error = 'Setup failed: ' + (err && err.message ? err.message : 'unknown error');
        renderLockScreen();
      }

      function handleLockSubmit(form) {
        if (form.id === 'lock-setup-form') {
          var p1 = document.getElementById('lock-new-pass').value;
          var p2 = document.getElementById('lock-new-pass2').value;
          if (p1.length < MIN_PASSCODE_LENGTH) {
            lockUi.error = 'Use at least ' + MIN_PASSCODE_LENGTH + ' characters.';
          } else if (p1 !== p2) {
            lockUi.error = 'The two passcodes do not match.';
          } else {
            lockUi.error = '';
            lockUi.pendingPass = p1;
            lockUi.mode = 'setup-data';
          }
          renderLockScreen();
        } else if (form.id === 'lock-start-form') {
          if (lockUi.busy) return;
          var name = document.getElementById('lock-acc-name').value;
          var curr = document.getElementById('lock-acc-curr').value;
          var bal = parseFloat(document.getElementById('lock-acc-bal').value);
          lockUi.busy = true;
          renderLockScreen();
          finishSetup(createEmptyState(name, curr, isFinite(bal) ? bal : 0), 'Ready. Import a bank CSV or add transactions.')
            .catch(function (err) {
              lockUi.busy = false;
              lockUi.error = 'Setup failed: ' + (err && err.message ? err.message : 'unknown error');
              renderLockScreen();
            });
        } else if (form.id === 'lock-restore-form') {
          if (lockUi.busy) return;
          var bp = document.getElementById('lock-restore-pass').value;
          lockUi.busy = true;
          renderLockScreen();
          window.JBVault.open(lockUi.restoreEnv, bp).then(function (res) {
            var payload = unwrapPayload(res.value);
            if (!payload || !Array.isArray(payload.accounts)) throw new Error('Backup contents are invalid.');
            return finishSetup(normalizeState(payload), 'Backup restored.');
          }).catch(function (err) {
            lockUi.busy = false;
            lockUi.error = err && err.message === 'WRONG_PASSCODE' ? 'Wrong passcode for this backup.' : ('Restore failed: ' + (err && err.message ? err.message : 'unknown error'));
            renderLockScreen();
          });
        } else if (form.id === 'lock-unlock-form') {
          if (lockUi.busy) return;
          var pass = document.getElementById('lock-pass').value;
          lockUi.busy = true;
          lockUi.error = '';
          renderLockScreen();
          readVault().then(function (env) {
            if (!env) throw new Error('NO_VAULT');
            return window.JBVault.open(env, pass);
          }).then(function (res) {
            state = normalizeState(res.value);
            vaultKey = res.keyInfo;
            lockUi.busy = false;
            setLockout({ count: 0, until: 0 });
            afterUnlock();
          }).catch(function (err) {
            lockUi.busy = false;
            if (err && err.message === 'WRONG_PASSCODE') {
              var lo = getLockout();
              lo.count += 1;
              if (lo.count >= 5) lo.until = Date.now() + Math.min(3600, 30 * Math.pow(2, lo.count - 5)) * 1000;
              setLockout(lo);
              lockUi.error = 'Wrong passcode.' + (lo.count >= 3 && lo.count < 5 ? ' ' + (5 - lo.count) + ' tries before a wait.' : '');
            } else if (err && err.message === 'NO_VAULT') {
              lockUi.mode = 'setup-pass';
            } else {
              lockUi.error = 'Could not unlock: ' + (err && err.message ? err.message : 'unknown error');
            }
            renderLockScreen();
          });
        }
      }

      function handleLockClick(action) {
        switch (action) {
          case 'lock-forgot':
            lockUi.mode = 'forgot';
            renderLockScreen();
            break;
          case 'lock-back-unlock':
            lockUi.mode = 'unlock';
            lockUi.error = '';
            renderLockScreen();
            break;
          case 'lock-erase':
            if (!window.confirm('Erase all JiksBank data on this device? This cannot be undone.')) return;
            eraseVault().then(function () {
              lockUi.mode = 'setup-pass';
              lockUi.error = '';
              renderLockScreen();
            });
            break;
          case 'lock-start-demo':
            if (lockUi.busy) return;
            lockUi.busy = true;
            finishSetup(createDefaultState(), 'Demo data loaded. Clear it in Settings when you are ready to track your real accounts.').catch(onSetupError);
            break;
          case 'lock-start-legacy': {
            var legacy = readLegacyPlaintext();
            if (!legacy || lockUi.busy) return;
            lockUi.busy = true;
            finishSetup(legacy, 'Prototype data moved into encrypted storage.').catch(onSetupError);
            break;
          }
          case 'lock-restore-pick': {
            var inp = document.getElementById('lock-restore-file');
            if (inp) inp.click();
            break;
          }
          case 'lock-restore-cancel':
            lockUi.restoreEnv = null;
            lockUi.error = '';
            renderLockScreen();
            break;
          case 'lock-cancel-fresh':
            lockUi.keepKey = false;
            lockUi.mode = 'unlock';
            hideLockScreen();
            break;
          default:
            break;
        }
      }

      function handleLockRestoreFile(file) {
        var reader = new FileReader();
        reader.onload = function () {
          try {
            var parsed = JSON.parse(String(reader.result || ''));
            if (window.JBVault.isEnvelope(parsed)) {
              lockUi.restoreEnv = parsed;
              lockUi.error = '';
              renderLockScreen();
              return;
            }
            var payload = unwrapPayload(parsed);
            if (!payload || !Array.isArray(payload.accounts)) throw new Error('not a JiksBank backup');
            lockUi.busy = true;
            finishSetup(normalizeState(payload), 'Backup restored and encrypted.').catch(onSetupError);
          } catch (err) {
            lockUi.error = 'Could not use that file: ' + (err && err.message ? err.message : 'invalid');
            renderLockScreen();
          }
        };
        reader.readAsText(file);
      }

      document.addEventListener('click', function (e) {
        var el = e.target.closest('#lock-screen [data-action]');
        if (el) handleLockClick(el.dataset.action);
      });

      document.addEventListener('submit', function (e) {
        var form = e.target;
        if (!form || !form.closest || !form.closest('#lock-screen')) return;
        e.preventDefault();
        handleLockSubmit(form);
      });

      document.addEventListener('change', function (e) {
        if (e.target && e.target.id === 'lock-restore-file') {
          var f = e.target.files && e.target.files[0];
          if (f) handleLockRestoreFile(f);
          e.target.value = '';
        }
      });

      ['pointerdown', 'keydown', 'touchstart'].forEach(function (evt) {
        document.addEventListener(evt, function () { lastInteraction = Date.now(); }, { passive: true });
      });

      setInterval(function () {
        if (state && Date.now() - lastInteraction > IDLE_LOCK_MS) lockApp();
      }, 15000);

      document.addEventListener('visibilitychange', function () {
        if (document.hidden) {
          hiddenAt = Date.now();
          document.body.classList.add('app-hidden');
          flushSave();
          if (state && state.autoLockMs === 0) lockApp();
        } else {
          document.body.classList.remove('app-hidden');
          if (state && hiddenAt && Date.now() - hiddenAt >= state.autoLockMs) lockApp();
          hiddenAt = 0;
        }
      });

      window.addEventListener('pagehide', function () { flushSave(); });

      // =========================================================================
      // 9e. SERVICE WORKER (offline + update prompt)
      // =========================================================================
      var waitingWorker = null;

      function registerServiceWorker() {
        if (!('serviceWorker' in navigator)) return;
        var host = location.hostname;
        if (location.protocol !== 'https:' && host !== 'localhost' && host !== '127.0.0.1') return;
        navigator.serviceWorker.register('./sw.js').then(function (reg) {
          function offerUpdate(worker) {
            waitingWorker = worker;
            var banner = document.getElementById('update-banner');
            if (banner) banner.classList.remove('hidden');
          }
          if (reg.waiting && navigator.serviceWorker.controller) offerUpdate(reg.waiting);
          reg.addEventListener('updatefound', function () {
            var w = reg.installing;
            if (!w) return;
            w.addEventListener('statechange', function () {
              if (w.state === 'installed' && navigator.serviceWorker.controller) offerUpdate(w);
            });
          });
          document.addEventListener('visibilitychange', function () {
            if (!document.hidden) reg.update().catch(function () {});
          });
        }).catch(function (err) {
          console.warn('Service worker registration failed:', err);
        });

        var reloading = false;
        navigator.serviceWorker.addEventListener('controllerchange', function () {
          if (reloading) return;
          reloading = true;
          flushSave().then(function () { location.reload(); });
        });
      }

      // =========================================================================
      // 10. TRANSFER SYNC, MAIN RENDER & DELEGATED EVENT HANDLERS
      // =========================================================================
      function syncInternalDestOptions() {
        var fromSel = document.getElementById('tr-from-acc');
        var toSel = document.getElementById('tr-to-acc');
        if (!fromSel || !toSel) return;

        var fromId = fromSel.value;
        var prevTo = toSel.value;
        var validTargets = state.accounts.filter(function (a) { return a.id !== fromId; });

        toSel.innerHTML = validTargets.map(function (a) {
          return '<option value="' + escapeHtml(a.id) + '">' + escapeHtml(a.name) + ' (' + escapeHtml(formatMoney(a.balance, a.currency)) + ')</option>';
        }).join('');

        if (validTargets.some(function (a) { return a.id === prevTo; })) {
          toSel.value = prevTo;
        } else if (validTargets.length > 0) {
          toSel.value = validTargets[0].id;
        }
      }

      /** Live "balance after this transfer" line under the amount field. */
      function syncTransferBalancePreview(fromAcc, toSel, amtInput) {
        var box = document.getElementById('tr-bal-preview');
        if (!box) return;
        if (!fromAcc) { box.innerHTML = ''; return; }
        var raw = amtInput ? String(amtInput.value).replace(',', '.') : '';
        var amt = parseFloat(raw);
        var has = isFinite(amt) && amt > 0;
        var hide = state.hideBalances;
        var money = function (v, cur) { return hide ? '&bull;&bull;&bull;&bull;&bull;' : escapeHtml(formatMoney(v, cur)); };
        var after = Math.round((fromAcc.balance - (has ? amt : 0)) * 100) / 100;
        var short = has && amt > fromAcc.balance + 1e-9;
        var cls = 'tr-bal' + (short ? ' is-short' : (has ? ' is-live' : ''));

        var html =
          '<div class="tr-bal-row"><span>' + escapeHtml(fromAcc.name) + '</span>' +
            '<span class="mono">' + (has
              ? money(fromAcc.balance, fromAcc.currency) + ' <span class="tr-bal-arrow">&rarr;</span> <b>' + money(after, fromAcc.currency) + '</b>'
              : '<b>' + money(fromAcc.balance, fromAcc.currency) + '</b> available') +
            '</span></div>';

        var toAcc = toSel && state.transferMode === 'internal'
          ? state.accounts.find(function (a) { return a.id === toSel.value; })
          : null;
        if (toAcc && has && !short) {
          var credited = Math.round(convertCurrency(amt, fromAcc.currency, toAcc.currency) * 100) / 100;
          html += '<div class="tr-bal-row"><span>' + escapeHtml(toAcc.name) + '</span>' +
            '<span class="mono">' + money(toAcc.balance, toAcc.currency) + ' <span class="tr-bal-arrow">&rarr;</span> <b class="tr-bal-up">' +
            money(toAcc.balance + credited, toAcc.currency) + '</b></span></div>';
        }

        if (fromAcc.frozen) {
          html += '<div class="tr-bal-msg">&#10052;&#65039; ' + escapeHtml(fromAcc.name) + ' is frozen &mdash; unfreeze it to send money.</div>';
        } else if (short) {
          html += '<div class="tr-bal-msg">Not enough money &mdash; ' + money(amt - fromAcc.balance, fromAcc.currency) + ' short.</div>';
        } else if (has && fromAcc.balance > 0 && after / fromAcc.balance < 0.1) {
          html += '<div class="tr-bal-msg is-warn">This leaves less than 10% of the balance.</div>';
        }
        box.className = cls + (fromAcc.frozen ? ' is-short' : '');
        box.innerHTML = html;
        var btn = document.querySelector('#transfer-form button[type="submit"]');
        if (btn) btn.disabled = Boolean(short || fromAcc.frozen);
      }

      /** Live "balance after this deposit" line under the deposit amount. */
      function syncDepositBalancePreview() {
        var box = document.getElementById('dep-bal-preview');
        var sel = document.getElementById('dep-acc-select');
        if (!box || !sel) return;
        var acc = state.accounts.find(function (a) { return a.id === sel.value; });
        if (!acc) { box.innerHTML = ''; return; }
        var amtEl = document.getElementById('dep-amount');
        var amt = parseFloat(amtEl ? String(amtEl.value).replace(',', '.') : '');
        var has = isFinite(amt) && amt > 0;
        var hide = state.hideBalances;
        var money = function (v) { return hide ? '&bull;&bull;&bull;&bull;&bull;' : escapeHtml(formatMoney(v, acc.currency)); };
        var after = Math.round((acc.balance + (has ? amt : 0)) * 100) / 100;
        var html = '<div class="tr-bal-row"><span>' + escapeHtml(acc.name) + '</span><span class="mono">' + (has
          ? money(acc.balance) + ' <span class="tr-bal-arrow">&rarr;</span> <b class="tr-bal-up">' + money(after) + '</b>'
          : '<b>' + money(acc.balance) + '</b> now') + '</span></div>';
        if (acc.frozen) html += '<div class="tr-bal-msg">&#10052;&#65039; ' + escapeHtml(acc.name) + ' is frozen &mdash; unfreeze it to receive money.</div>';
        box.className = 'tr-bal' + (acc.frozen ? ' is-short' : '');
        box.innerHTML = html;
        var btn = document.querySelector('#deposit-form button[type="submit"]');
        if (btn) btn.disabled = Boolean(acc.frozen);
      }

      function syncTransferFxPreview() {
        var fromSel = document.getElementById('tr-from-acc');
        var toSel = document.getElementById('tr-to-acc');
        var amtInput = document.getElementById('tr-amount');
        var badge = document.getElementById('tr-curr-badge');
        var fxBox = document.getElementById('tr-fx-box');

        if (!fromSel) return;
        var fromAcc = state.accounts.find(function (a) { return a.id === fromSel.value; });
        if (fromAcc && badge) badge.textContent = fromAcc.currency;
        syncTransferBalancePreview(fromAcc, toSel, amtInput);

        if (!fxBox || !toSel || !fromAcc) return;
        var toAcc = state.accounts.find(function (a) { return a.id === toSel.value; });
        if (!toAcc || fromAcc.currency === toAcc.currency) {
          fxBox.classList.add('hidden');
          return;
        }

        var rate = (FX_TO_USD[fromAcc.currency] || 1) / (FX_TO_USD[toAcc.currency] || 1);
        var amt = parseFloat(amtInput ? amtInput.value : '0');
        fxBox.classList.remove('hidden');
        fxBox.textContent = amt > 0
          ? 'FX Preview: 1 ' + fromAcc.currency + ' ≈ ' + rate.toFixed(4) + ' ' + toAcc.currency + ' • Recipient gets ' + formatMoney(amt * rate, toAcc.currency)
          : 'FX Rate: 1 ' + fromAcc.currency + ' ≈ ' + rate.toFixed(4) + ' ' + toAcc.currency;
      }

      function captureTransferInputs() {
        var fromEl = document.getElementById('tr-from-acc');
        var hEl = document.getElementById('tr-wallet-handle');
        var nEl = document.getElementById('tr-wallet-name');
        var aEl = document.getElementById('tr-amount');
        var mEl = document.getElementById('tr-memo');
        if (fromEl) ui.transferFromId = fromEl.value;
        if (hEl) ui.transferHandle = hEl.value;
        if (nEl) ui.transferRecipientName = nEl.value;
        if (aEl) ui.transferAmount = aEl.value;
        if (mEl) ui.transferMemo = mEl.value;
        var rn = document.getElementById('tr-rec-name');
        var ri = document.getElementById('tr-rec-iban');
        var rc = document.getElementById('tr-rec-cat');
        if (rn) ui.extRecName = rn.value;
        if (ri) ui.extRecIban = ri.value.replace(/\s+/g, '');
        if (rc) ui.extRecCat = rc.value;
      }

      function render() {
        try {
          hideErrorBoundary();
          var mainEl = document.getElementById('main-scroll');
          if (!mainEl) return;

          var navButtons = document.querySelectorAll('#bottom-nav .nav-item');
          navButtons.forEach(function (btn) {
            btn.classList.toggle('active', btn.dataset.tab === state.activeTab);
          });

          if (state.activeTab === 'accounts') {
            mainEl.innerHTML = renderAccounts();
          } else if (state.activeTab === 'transfer') {
            mainEl.innerHTML = renderTransfer();
            syncInternalDestOptions();
            syncTransferFxPreview();
          } else if (state.activeTab === 'activity') {
            mainEl.innerHTML = renderActivity();
          } else {
            mainEl.innerHTML = renderHome();
          }
        } catch (err) {
          console.error('JiksBank render error:', err);
          showErrorBoundary(err);
        }
      }

      function switchTab(tabName) {
        var allowed = ['home', 'accounts', 'transfer', 'activity'];
        if (allowed.indexOf(tabName) < 0) return;
        state.activeTab = tabName;
        saveState();
        render();
        var mainEl = document.getElementById('main-scroll');
        if (mainEl) mainEl.scrollTop = 0;
      }

      // Delegated Clicks
      document.addEventListener('click', function (e) {
        try {
          if (!state) return;
          var el = e.target.closest('[data-action]');
          if (!el || el.closest('#lock-screen')) return;
          var action = el.dataset.action;

          switch (action) {
            case 'switch-tab':
              closeAllModals();
              switchTab(el.dataset.tab);
              break;

            case 'open-settings':
              hideErrorBoundary();
              openSettingsModal();
              break;

            case 'hide-recovery-card':
              hideErrorBoundary();
              break;

            case 'lock-now':
              lockApp();
              break;

            case 'apply-update':
              if (waitingWorker) waitingWorker.postMessage('SKIP_WAITING');
              else location.reload();
              break;

            case 'open-csv-import':
              openCsvImport(el.dataset.id || null);
              break;

            case 'scan-start':
              openScanner();
              break;

            case 'scan-photo': {
              var scanInp = document.getElementById('scan-file-input');
              if (scanInp) scanInp.click();
              break;
            }

            case 'scan-cancel':
              closeScanner();
              break;

            case 'scan-photo-instead': {
              closeScanner();
              var camInp = document.getElementById('scan-camera-input');
              if (camInp) camInp.click();
              break;
            }

            case 'receipt-paste':
              pasteReceiptText();
              break;

            case 'receipt-read': {
              var rt = document.getElementById('receipt-text');
              applyReceiptText(rt ? rt.value : '');
              break;
            }

            case 'receipt-help':
              ui.receiptHelp = !ui.receiptHelp;
              renderSimTxModal();
              break;

            case 'csv-pick-file': {
              var csvInp = document.getElementById('csv-file-input');
              if (csvInp) csvInp.click();
              break;
            }

            case 'csv-apply':
              applyCsvImport();
              break;

            case 'clear-category-rules':
              if (!window.confirm('Forget all ' + state.categoryRules.length + ' learned category rules?')) return;
              state.categoryRules = [];
              saveState();
              openSettingsModal();
              showToast('Category rules cleared.', 'info');
              break;

            case 'start-fresh':
              if (!window.confirm(state.isDemo
                ? 'Remove all demo data and set up your own accounts? Your passcode stays the same.'
                : 'Delete ALL accounts and transactions in the app and start again? Export a backup first if you might need them. Your passcode stays the same.')) return;
              closeAllModals();
              lockUi.keepKey = true;
              lockUi.mode = 'setup-data';
              lockUi.error = '';
              lockUi.busy = false;
              renderLockScreen();
              break;

            case 'erase-device':
              if (!window.confirm('Erase ALL JiksBank data and the passcode from this device? This cannot be undone. Export a backup first if you need one.')) return;
              closeAllModals();
              state = null;
              vaultKey = null;
              eraseVault().then(function () {
                lockUi.mode = 'setup-pass';
                lockUi.error = '';
                lockUi.keepKey = false;
                var mainEl2 = document.getElementById('main-scroll');
                if (mainEl2) mainEl2.innerHTML = '';
                renderLockScreen();
              });
              break;

            case 'open-confirmation':
              openTxConfirmation(el.dataset.txId);
              break;

            case 'print-confirmation': {
              var ctx = state.transactions.find(function (t) { return t.id === el.dataset.txId; });
              if (!ctx) break;
              printStatementView('<div class="conf-print">' + txConfirmationHtml(ctx) + '</div>');
              break;
            }

            case 'delete-tx': {
              var delTx = state.transactions.find(function (t) { return t.id === el.dataset.txId; });
              if (!delTx) return;
              var delAcc = state.accounts.find(function (a) { return a.id === delTx.accountId; });
              var adjust = delAcc && delAcc.currency === delTx.currency;
              if (!window.confirm('Delete "' + delTx.title + '"?' + (adjust ? ' The account balance will change by ' + formatMoney(-delTx.amount, delTx.currency) + '.' : ''))) return;
              if (adjust) delAcc.balance = Math.round((delAcc.balance - delTx.amount) * 100) / 100;
              state.transactions = state.transactions.filter(function (t) { return t.id !== delTx.id; });
              state.selectedTxIds = state.selectedTxIds.filter(function (id) { return id !== delTx.id; });
              saveState();
              closeAllModals();
              render();
              showToast('Transaction deleted.', 'info');
              break;
            }

            case 'export-json-backup':
              exportJsonBackup();
              break;

            case 'trigger-import-file': {
              var fInp = document.getElementById('import-json-file-input');
              if (fInp) fInp.click();
              break;
            }

            case 'preview-pasted-json': {
              var impTa = document.getElementById('backup-import-textarea');
              var rawVal = impTa ? impTa.value : ui.backupImportDraft;
              ui.backupImportDraft = rawVal;
              var check = parseAndPreviewBackup(rawVal);
              refreshBackupPreviewDom();
              if (!check.ok) showToast(check.error, 'error');
              else if (check.encrypted) showToast('Encrypted backup: enter its passcode', 'info');
              else showToast('Backup preview ready to restore', 'info');
              break;
            }

            case 'apply-imported-backup': {
              if (!ui.backupPreview || !ui.backupPreview.normalizedState) {
                showToast('No valid backup to restore.', 'error');
                return;
              }
              if (!window.confirm('Replace everything in the app with this backup?')) return;
              state = ui.backupPreview.normalizedState;
              sortTransactions();
              ui.backupPreview = null;
              ui.backupImportDraft = '';
              saveState();
              closeAllModals();
              render();
              showToast('Restored backup (' + state.accounts.length + ' accounts)', 'success');
              break;
            }

            case 'toggle-tx-check-label':
              e.stopPropagation();
              break;

            case 'toggle-tx-select': {
              e.stopPropagation();
              var txId = el.dataset.txId;
              if (!txId) return;
              var idx = state.selectedTxIds.indexOf(txId);
              if (idx >= 0) state.selectedTxIds.splice(idx, 1);
              else state.selectedTxIds.push(txId);
              saveState();
              render();
              break;
            }

            case 'select-all-visible-tx': {
              var vis = getFilteredActivityTransactions();
              var curSet = {};
              state.selectedTxIds.forEach(function (id) { curSet[id] = true; });
              var allVis = vis.length > 0 && vis.every(function (t) { return Boolean(curSet[t.id]); });
              if (allVis) {
                var visMap = {};
                vis.forEach(function (t) { visMap[t.id] = true; });
                state.selectedTxIds = state.selectedTxIds.filter(function (id) { return !visMap[id]; });
                showToast('Deselected ' + vis.length + ' transactions', 'info');
              } else {
                // Select exactly what the filters show, so "Export Selected" matches the list.
                state.selectedTxIds = vis.map(function (t) { return t.id; });
                showToast('Selected all ' + vis.length + ' filtered transactions', 'info');
              }
              saveState();
              render();
              break;
            }

            case 'clear-selected-tx':
              state.selectedTxIds = [];
              saveState();
              render();
              showToast('Cleared transaction selection', 'info');
              break;

            case 'open-export-tx':
              openExportTxModal({
                accountId: el.dataset.accountId || 'ALL',
                scope: el.dataset.scope || null
              });
              break;

            case 'quick-export-fmt':
              ui.exportFormat = el.dataset.format || 'csv';
              openExportTxModal({
                accountId: 'ALL',
                scope: state.selectedTxIds.length > 0 ? 'selected' : 'all'
              });
              break;

            case 'set-export-scope':
              ui.exportScope = el.dataset.scope || 'all';
              renderExportTxModal();
              break;

            case 'set-export-format':
              ui.exportFormat = el.dataset.format || 'csv';
              renderExportTxModal();
              break;

            case 'download-tx-export': {
              var b = generateExportBundle();
              var contentToSave = b.format === 'pdf' ? b.statementHtml : b.textContent;
              var okDl = triggerDownloadFile(contentToSave, b.filename, b.mimeType);
              if (okDl) {
                showToast('Downloaded ' + b.filename + ' (' + b.resolved.items.length + ' tx)', 'success');
              } else {
                copyToClipboard(b.textContent, b.format.toUpperCase() + ' Export');
              }
              break;
            }

            case 'copy-tx-export': {
              var b2 = generateExportBundle();
              copyToClipboard(b2.textContent, b2.format.toUpperCase() + ' Export');
              break;
            }

            case 'print-tx-statement': {
              var b3 = generateExportBundle();
              printStatementView(buildStatementHtmlDocument(b3.resolved.items, ui.exportIncludeSummary, b3.scopeLabel, { bodyOnly: true }));
              break;
            }

            case 'activity-view':
              ui.activityView = el.dataset.view === 'dashboard' ? 'dashboard' : 'ledger';
              render();
              var scroller = document.getElementById('main-scroll');
              if (scroller) scroller.scrollTop = 0;
              break;

            case 'dash-cat': {
              var pickCat = el.dataset.cat || '';
              if (!pickCat) {
                ui.dashCats = [];
              } else {
                ui.dashCats = (ui.dashCats || []).slice();
                var ci = ui.dashCats.indexOf(pickCat);
                if (ci >= 0) ui.dashCats.splice(ci, 1);
                else ui.dashCats.push(pickCat);
              }
              render();
              break;
            }

            case 'dash-period':
              ui.dashPeriod = el.dataset.period || '6M';
              render();
              break;

            case 'reset-ledger-sort':
              state.filters.sort = 'date_desc';
              saveState();
              render();
              break;

            case 'set-tx-type-filter':
              state.filters.txType = el.dataset.txType || 'ALL';
              saveState();
              render();
              break;

            case 'close-modal':
              closeAllModals();
              break;

            case 'close-modal-backdrop':
              if (e.target.classList.contains('modal-overlay')) {
                closeAllModals();
              }
              break;

            case 'toggle-hide-balances':
              state.hideBalances = !state.hideBalances;
              saveState();
              render();
              break;

            case 'open-sim-tx':
              openSimTxModal(el.dataset.id || null, el.dataset.preset || null);
              break;

            case 'pick-sim-category': {
              var catObj = state.categories.find(function (c) { return c.id === el.dataset.catId; });
              var acc = state.accounts.find(function (a) { return a.id === ui.simAccountId; }) || state.accounts[0];
              if (catObj) {
                ui.simCategory = catObj.label;
                if (el.dataset.forceDir === 'debit' || el.dataset.forceDir === 'credit') {
                  ui.simDirection = el.dataset.forceDir;
                } else if (catObj.type === 'debit' || catObj.type === 'credit') {
                  ui.simDirection = catObj.type;
                }
                ui.simMerchant = catObj.defaultMerchant || (catObj.label + ' • JiksBank');
                var amt = getCategoryAmountForCurrency(catObj, acc ? acc.currency : 'USD');
                ui.simAmount = amt.toFixed(2);
                ui.simNote = '';
              }
              renderSimTxModal();
              break;
            }

            case 'delete-sim-category': {
              var delRes = deleteCategoryFromState(el.dataset.catId);
              if (!delRes.ok) {
                showToast(delRes.error, 'error');
                return;
              }
              saveState();
              render();
              renderSimTxModal();
              var msg = 'Deleted "' + delRes.deletedLabel + '"' +
                (delRes.reassignedCount > 0 ? ' (' + delRes.reassignedCount + ' tx moved to General)' : '');
              showToast(msg, 'info');
              break;
            }

            case 'restore-default-categories':
              restoreDefaultCategoriesInState();
              saveState();
              render();
              renderSimTxModal();
              showToast('Restored default categories', 'info');
              break;

            case 'simulate-realistic-day':
              simulateRealisticDay(el.dataset.accountId || null);
              break;

            case 'open-deposit':
              openDepositModal(el.dataset.id || null);
              break;

            case 'quick-wallet-topup':
              openDepositModal(null, 'wallets', el.dataset.provider);
              break;

            case 'set-dep-method': {
              capturePayerInputs();
              ui.depositMethod = el.dataset.method;
              renderDepositModal();
              break;
            }

            case 'pick-dep-provider': {
              var depAmt2 = document.getElementById('dep-amount');
              if (depAmt2) ui.depositAmount = depAmt2.value;
              ui.depositProviderId = el.dataset.provider;
              ui.depositOneTimeHandle = '';
              renderDepositModal();
              break;
            }

            case 'toggle-check':
              if (el.dataset.side === 'front') ui.checkFront = !ui.checkFront;
              else ui.checkBack = !ui.checkBack;
              renderDepositModal();
              break;

            case 'fill-amount': {
              var inp = document.getElementById(el.dataset.target);
              if (inp) {
                inp.value = el.dataset.amount;
                if (el.dataset.target === 'dep-amount') {
                  ui.depositAmount = el.dataset.amount;
                  syncDepositBalancePreview();
                }
                if (el.dataset.target === 'tr-amount') {
                  ui.transferAmount = el.dataset.amount;
                  syncTransferFxPreview();
                }
              }
              break;
            }

            case 'fake-iban': {
              var ibanTarget = el.dataset.target || 'tr-rec-iban';
              var ibanEl = document.getElementById(ibanTarget);
              if (!ibanEl) break;
              var fake = makeFakeIban();
              if (ibanTarget === 'dep-payer-iban') ui.payerIban = fake; else ui.extRecIban = fake;
              ibanEl.value = formatIban(fake);
              break;
            }

            case 'pick-payer': {
              capturePayerInputs();
              var payer = getLedgerRecipients('in').find(function (r) { return r.key === el.dataset.key; });
              if (!payer) break;
              if (ui.payerKey === payer.key) {
                ui.payerKey = ''; ui.payerName = ''; ui.payerIban = ''; ui.payerCat = '';
                renderDepositModal();
                break;
              }
              ui.payerKey = payer.key;
              ui.payerName = payer.name;
              ui.payerIban = payer.iban || '';
              ui.payerCat = categoryExists(payer.category) ? payer.category : 'Deposit';
              if (state.accounts.some(function (a) { return a.id === payer.accountId; })) ui.depositAccountId = payer.accountId;
              ui.depositAmount = payer.lastAmount.toFixed(2);
              renderDepositModal();
              var depAmtEl = document.getElementById('dep-amount');
              if (depAmtEl) { depAmtEl.focus(); depAmtEl.select(); }
              break;
            }

            case 'pick-recipient': {
              captureTransferInputs();
              var rec = getLedgerRecipients().find(function (r) { return r.key === el.dataset.key; });
              if (!rec) break;
              if (ui.extRecKey === rec.key) {
                // Tapping the picked recipient again clears the choice.
                ui.extRecKey = '';
                ui.extRecName = '';
                ui.extRecIban = '';
                ui.extRecCat = '';
                render();
                break;
              }
              ui.extRecKey = rec.key;
              ui.extRecName = rec.name;
              ui.extRecIban = rec.iban || '';
              ui.extRecCat = categoryExists(rec.category) && rec.category !== 'Transfer' ? rec.category : defaultTransferCategory();
              if (state.accounts.some(function (a) { return a.id === rec.accountId; })) ui.transferFromId = rec.accountId;
              ui.transferAmount = String(rec.lastAmount.toFixed(2));
              render();
              var amtEl = document.getElementById('tr-amount');
              if (amtEl) { amtEl.focus(); amtEl.select(); }
              showToast('Filled in ' + rec.name + ' (last amount ' + formatMoney(rec.lastAmount, rec.currency) + ')', 'info');
              break;
            }

            case 'set-tr-mode':
              if (el.dataset.mode === 'internal' && state.accounts.length < 2) {
                showToast('Open at least 2 accounts for My Accounts transfers.', 'error');
                return;
              }
              captureTransferInputs();
              state.transferMode = el.dataset.mode;
              saveState();
              render();
              break;

            case 'pick-tr-provider':
              captureTransferInputs();
              ui.transferProviderId = el.dataset.provider;
              ui.transferHandle = '';
              ui.transferRecipientName = '';
              render();
              break;

            case 'fill-tr-contact': {
              ui.transferHandle = el.dataset.handle || '';
              ui.transferRecipientName = el.dataset.name || '';
              var hInp = document.getElementById('tr-wallet-handle');
              var nInp = document.getElementById('tr-wallet-name');
              if (hInp) hInp.value = ui.transferHandle;
              if (nInp) nInp.value = ui.transferRecipientName;
              break;
            }

            case 'open-link-wallet':
              openLinkWalletModal(el.dataset.returnTo || 'accounts', el.dataset.provider || null);
              break;

            case 'pick-link-provider':
              ui.linkProviderId = el.dataset.provider;
              renderLinkWalletModal();
              break;

            case 'fill-sample-wallet': {
              var sys = PAYMENT_SYSTEMS[ui.linkProviderId] || PAYMENT_SYSTEMS.wero;
              var hEl = document.getElementById('lw-handle');
              var nEl = document.getElementById('lw-note');
              if (hEl) hEl.value = sys.sampleHandle;
              if (nEl) nEl.value = sys.speed;
              break;
            }

            case 'cancel-link-wallet':
              if (ui.linkReturnTo === 'settings') openSettingsModal();
              else if (ui.linkReturnTo === 'deposit') {
                ui.depositMethod = 'wallets';
                renderDepositModal();
              } else closeAllModals();
              break;

            case 'unlink-wallet': {
              e.stopPropagation();
              var wId = el.dataset.walletId;
              state.connectedWallets = state.connectedWallets.filter(function (w) { return w.id !== wId; });
              saveState();
              render();
              if (el.dataset.returnTo === 'settings') openSettingsModal();
              showToast('Payment app unlinked.', 'info');
              break;
            }

            case 'open-add-card': {
              var dAmt = document.getElementById('dep-amount');
              if (dAmt) ui.depositAmount = dAmt.value;
              openAddCardModal(el.dataset.returnTo || 'deposit');
              break;
            }

            case 'cancel-add-card':
              if (ui.addCardReturnTo === 'settings') openSettingsModal();
              else if (ui.addCardReturnTo === 'accounts') closeAllModals();
              else {
                ui.depositMethod = 'card';
                renderDepositModal();
              }
              break;

            case 'pick-card-color': {
              ui.addCardColor = el.dataset.color;
              var prev = document.getElementById('card-live-preview');
              if (prev) prev.style.background = ui.addCardColor;
              document.querySelectorAll('.card-swatch').forEach(function (sw) {
                var act = sw.dataset.color === ui.addCardColor;
                sw.style.outline = act ? '2px solid var(--ink)' : 'none';
                sw.style.outlineOffset = '2px';
              });
              break;
            }

            case 'fill-sample-card': {
              var hInput = document.getElementById('ac-holder');
              var nInput = document.getElementById('ac-nick');
              var numInput = document.getElementById('ac-number');
              var expInput = document.getElementById('ac-expiry');
              if (hInput) hInput.value = 'Jiks Mercer';
              if (nInput) nInput.value = 'Monzo Debit';
              if (numInput) numInput.value = '0366';
              if (expInput) expInput.value = '09/28';
              syncCardPreview();
              break;
            }

            case 'select-external-card':
              state.selectedExternalCardId = el.dataset.cardId;
              saveState();
              if (el.dataset.returnTo === 'settings') openSettingsModal();
              else if (el.dataset.returnTo === 'accounts') render();
              else renderDepositModal();
              break;

            case 'remove-external-card': {
              e.stopPropagation();
              var remId = el.dataset.cardId;
              state.externalCards = state.externalCards.filter(function (c) { return c.id !== remId; });
              if (state.selectedExternalCardId === remId) {
                state.selectedExternalCardId = state.externalCards[0] ? state.externalCards[0].id : '';
              }
              saveState();
              render();
              if (el.dataset.returnTo === 'settings') openSettingsModal();
              else if (el.dataset.returnTo === 'deposit') renderDepositModal();
              showToast('External card removed.', 'info');
              break;
            }

            case 'open-new-account':
              openNewAccountModal();
              break;

            case 'open-account-detail':
              openAccountDetailModal(el.dataset.id);
              break;

            case 'inspect-tx':
              openTxDetailModal(el.dataset.txId);
              break;

            case 'toggle-acc-freeze': {
              var targetAcc = state.accounts.find(function (a) { return a.id === el.dataset.id; });
              if (targetAcc) {
                targetAcc.frozen = !targetAcc.frozen;
                saveState();
                render();
                openAccountDetailModal(targetAcc.id);
                showToast(targetAcc.name + (targetAcc.frozen ? ' frozen.' : ' unfrozen.'), 'info');
              }
              break;
            }

            case 'close-account': {
              var closeId = el.dataset.id;
              if (state.accounts.length <= 1) {
                showToast('At least one account must remain open.', 'error');
                return;
              }
              var remAcc = state.accounts.find(function (a) { return a.id === closeId; });
              state.accounts = state.accounts.filter(function (a) { return a.id !== closeId; });
              if (state.virtualCard.accountId === closeId && state.accounts[0]) {
                state.virtualCard.accountId = state.accounts[0].id;
              }
              saveState();
              closeAllModals();
              render();
              showToast('Closed ' + (remAcc ? remAcc.name : 'account'), 'info');
              break;
            }

            case 'flip-virtual-card':
              state.virtualCard.flipped = !state.virtualCard.flipped;
              saveState();
              render();
              break;

            case 'toggle-card-freeze':
              state.virtualCard.frozen = !state.virtualCard.frozen;
              saveState();
              render();
              showToast(state.virtualCard.frozen ? 'Virtual card frozen.' : 'Virtual card active.', 'info');
              break;

            case 'copy-val':
              copyToClipboard(el.dataset.val || '', el.dataset.label || 'Copied');
              break;

            default:
              break;
          }
        } catch (err) {
          console.error('JiksBank click error:', err);
          showErrorBoundary(err);
        }
      });

      // Delegated Inputs
      document.addEventListener('input', function (e) {
        try {
          var el = e.target;
          if (!el || !state || el.closest('#lock-screen')) return;

          if (el.id === 'vc-limit-slider') {
            state.virtualCard.dailyLimit = Number(el.value) || 1500;
            saveState();
            render();
          } else if (el.id === 'backup-import-textarea') {
            ui.backupImportDraft = el.value;
          } else if (el.id === 'tr-amount') {
            ui.transferAmount = el.value;
            syncTransferFxPreview();
          } else if (el.id === 'tr-wallet-handle') {
            ui.transferHandle = el.value;
          } else if (el.id === 'tr-wallet-name') {
            ui.transferRecipientName = el.value;
          } else if (el.id === 'tr-memo') {
            ui.transferMemo = el.value;
          } else if (el.id === 'tr-rec-search') {
            ui.recipientSearch = el.value;
            var recList = document.getElementById('tr-rec-list');
            if (recList) recList.innerHTML = renderRecipientList();
          } else if (el.id === 'tr-rec-name') {
            ui.extRecName = el.value;
            // Typing a different name means a new recipient, not the one picked from the list.
            if (ui.extRecKey && recipientKey(el.value) !== ui.extRecKey) {
              ui.extRecKey = '';
              var rl = document.getElementById('tr-rec-list');
              if (rl) rl.innerHTML = renderRecipientList();
            }
          } else if (el.id === 'tr-rec-iban') {
            ui.extRecIban = el.value.replace(/\s+/g, '');
          } else if (el.id === 'dep-amount') {
            ui.depositAmount = el.value;
            syncDepositBalancePreview();
          } else if (el.id === 'conf-holder') {
            state.holderName = el.value.slice(0, 80);
            var confTxBtn = document.querySelector('[data-action="print-confirmation"]');
            var confTx = confTxBtn && state.transactions.find(function (t) { return t.id === confTxBtn.dataset.txId; });
            var confDoc = document.getElementById('conf-doc');
            if (confTx && confDoc) confDoc.innerHTML = txConfirmationHtml(confTx);
            clearTimeout(ui.holderSaveTimer);
            ui.holderSaveTimer = setTimeout(saveState, 600);
          } else if (el.id === 'dep-payer-search') {
            ui.payerSearch = el.value;
            var pl = document.getElementById('dep-payer-list');
            if (pl) pl.innerHTML = renderPayerList();
          } else if (el.id === 'dep-payer-name') {
            ui.payerName = el.value;
            if (ui.payerKey && recipientKey(el.value) !== ui.payerKey) {
              ui.payerKey = '';
              var pl2 = document.getElementById('dep-payer-list');
              if (pl2) pl2.innerHTML = renderPayerList();
            }
          } else if (el.id === 'dep-payer-iban') {
            ui.payerIban = el.value.replace(/\s+/g, '');
          } else if (el.id === 'dep-payer-ref') {
            ui.payerRef = el.value;
          } else if (el.id === 'dep-wallet-handle') {
            ui.depositOneTimeHandle = el.value;
          } else if (el.id === 'sim-merchant') {
            ui.simMerchant = el.value;
          } else if (el.id === 'sim-amount') {
            ui.simAmount = el.value;
          } else if (el.id === 'sim-note') {
            ui.simNote = el.value;
          } else if (el.id === 'sim-date') {
            ui.simDate = el.value;
          } else if (el.id === 'receipt-text') {
            ui.receiptDraft = el.value;
          } else if (el.id === 'new-cat-label') {
            ui.simNewCatLabel = el.value;
          } else if (el.id === 'new-cat-icon') {
            ui.simNewCatIcon = el.value;
          } else if (el.id === 'new-cat-amount') {
            ui.simNewCatAmount = el.value;
          } else if (el.id === 'new-cat-merchant') {
            ui.simNewCatMerchant = el.value;
          } else if (
            el.id === 'ac-holder' ||
            el.id === 'ac-nick' ||
            el.id === 'ac-number' ||
            el.id === 'ac-expiry' ||
            el.id === 'ac-network'
          ) {
            syncCardPreview();
          } else if (el.id === 'act-search') {
            state.filters.search = el.value;
            saveState();
            render();
            var sEl = document.getElementById('act-search');
            if (sEl) {
              sEl.focus();
              sEl.setSelectionRange(sEl.value.length, sEl.value.length);
            }
          }
        } catch (err) {
          console.error('JiksBank input error:', err);
        }
      });

      // Delegated Changes
      document.addEventListener('change', function (e) {
        try {
          var el = e.target;
          if (!el || !state || el.closest('#lock-screen')) return;

          if (el.id === 'scan-file-input' || el.id === 'scan-camera-input') {
            var scanFile = el.files && el.files[0];
            el.value = '';
            if (scanFile) scanFromPhoto(scanFile);
            return;
          }
          if (el.id === 'csv-file-input') {
            var csvFile = el.files && el.files[0];
            if (csvFile) handleCsvFile(csvFile);
            el.value = '';
            return;
          }
          if (el.id === 'csv-acc') {
            ui.csvAccountId = el.value;
            renderCsvImportModal();
            return;
          }
          if (el.dataset && el.dataset.csvField && ui.csv) {
            ui.csv.mapping[el.dataset.csvField] = Number(el.value);
            if (el.dataset.csvField === 'amount' && Number(el.value) >= 0) {
              ui.csv.mapping.debit = -1;
              ui.csv.mapping.credit = -1;
            }
            if (el.dataset.csvField === 'balance') ui.csv.useBalanceCol = Number(el.value) >= 0;
            renderCsvImportModal();
            return;
          }
          if (ui.csv && (el.id === 'csv-mode-keep' || el.id === 'csv-mode-replace')) {
            ui.csv.replaceMode = el.id === 'csv-mode-replace';
            renderCsvImportModal();
            return;
          }
          if (ui.csv && (el.id === 'csv-datefmt' || el.id === 'csv-decimal' || el.id === 'csv-flip' || el.id === 'csv-cents' || el.id === 'csv-usebal' || el.id === 'csv-addbal')) {
            if (el.id === 'csv-datefmt') ui.csv.mapping.dateFormat = el.value;
            if (el.id === 'csv-decimal') ui.csv.mapping.decimal = el.value;
            if (el.id === 'csv-flip') ui.csv.mapping.flipSign = el.checked;
            if (el.id === 'csv-cents') ui.csv.mapping.cents = el.checked;
            if (el.id === 'csv-usebal') ui.csv.useBalanceCol = el.checked;
            if (el.id === 'csv-addbal') ui.csv.addToBalance = el.checked;
            renderCsvImportModal();
            return;
          }
          if (el.id === 'set-theme') {
            if (window.JBTheme) window.JBTheme.set(el.value);
            return;
          }
          if (el.id === 'set-autolock') {
            state.autoLockMs = Number(el.value);
            saveState();
            showToast('Auto-lock updated.', 'info');
            return;
          }
          if (el.id === 'set-base-curr') {
            state.baseCurrency = el.value;
            saveState();
            render();
            showToast('Totals now shown in ' + el.value + '.', 'info');
            return;
          }

          if (el.id === 'import-json-file-input') {
            var file = el.files && el.files[0];
            if (!file) return;
            var reader = new FileReader();
            reader.onload = function () {
              var text = String(reader.result || '');
              var res = parseAndPreviewBackup(text);
              refreshBackupPreviewDom();
              if (!res.ok) showToast(res.error, 'error');
              else if (res.encrypted) showToast('Encrypted backup loaded: enter its passcode', 'info');
              else showToast('Loaded ' + file.name + ' — tap Restore This Backup', 'info');
            };
            reader.onerror = function () {
              showToast('Could not read selected file.', 'error');
            };
            reader.readAsText(file);
            el.value = '';
          } else if (el.id === 'export-acc-select') {
            ui.exportAccountId = el.value;
            renderExportTxModal();
          } else if (el.id === 'export-include-summary') {
            ui.exportIncludeSummary = Boolean(el.checked);
            renderExportTxModal();
          } else if (el.id === 'tr-from-acc') {
            ui.transferFromId = el.value;
            syncInternalDestOptions();
            syncTransferFxPreview();
          } else if (el.id === 'tr-to-acc') {
            syncTransferFxPreview();
          } else if (el.id === 'dep-acc-select') {
            ui.depositAccountId = el.value;
            syncDepositBalancePreview();
            var acc = state.accounts.find(function (a) { return a.id === el.value; });
            if (acc) {
              var cTag = document.getElementById('dep-curr-tag');
              var sTag = document.getElementById('dep-sym-tag');
              if (cTag) cTag.textContent = acc.currency;
              if (sTag) sTag.textContent = CURRENCY_SYMBOL[acc.currency] || '$';
            }
          } else if (el.id === 'dep-bank-select') {
            var customBox = document.getElementById('dep-custom-bank');
            ui.depositCustomBank = el.value === 'CUSTOM';
            if (customBox) {
              customBox.classList.toggle('hidden', !ui.depositCustomBank);
              if (ui.depositCustomBank) customBox.focus();
            }
          } else if (el.id === 'act-acc-filter') {
            state.filters.accountId = el.value;
            saveState();
            render();
          } else if (el.id === 'act-sort') {
            state.filters.sort = LEDGER_SORT_KEYS.indexOf(el.value) >= 0 ? el.value : 'date_desc';
            saveState();
            render();
          } else if (el.id === 'act-cat-filter') {
            state.filters.category = el.value;
            saveState();
            render();
          } else if (el.id === 'sim-acc-select') {
            ui.simAccountId = el.value;
            renderSimTxModal();
          } else if (el.id === 'sim-direction') {
            ui.simDirection = el.value;
            ensureValidSimCategorySelection(ui.simDirection);
            renderSimTxModal();
          } else if (el.id === 'sim-category') {
            ui.simCategory = el.value;
            var matchedCat = state.categories.find(function (c) { return c.label === el.value; });
            var curAcc = state.accounts.find(function (a) { return a.id === ui.simAccountId; }) || state.accounts[0];
            if (matchedCat) {
              ui.simMerchant = matchedCat.defaultMerchant || (matchedCat.label + ' • JiksBank');
              ui.simAmount = getCategoryAmountForCurrency(matchedCat, curAcc ? curAcc.currency : 'USD').toFixed(2);
            }
            renderSimTxModal();
          } else if (el.id === 'new-cat-type') {
            ui.simNewCatType = el.value;
          }
        } catch (err) {
          console.error('JiksBank change error:', err);
        }
      });

      // Delegated Form Submits
      document.addEventListener('submit', function (e) {
        try {
          var form = e.target;
          if (!form || !form.id || form.closest('#lock-screen')) return;
          e.preventDefault();
          if (!state) return;

          if (form.id === 'change-pass-form') {
            var cpCur = document.getElementById('cp-current').value;
            var cpNew = document.getElementById('cp-new').value;
            var cpConf = document.getElementById('cp-confirm').value;
            if (cpNew.length < MIN_PASSCODE_LENGTH) { showToast('New passcode needs at least ' + MIN_PASSCODE_LENGTH + ' characters.', 'error'); return; }
            if (cpNew !== cpConf) { showToast('New passcodes do not match.', 'error'); return; }
            showToast('Checking passcode…', 'info');
            flushSave().then(readVault).then(function (env) {
              return window.JBVault.open(env, cpCur);
            }).then(function () {
              return window.JBVault.createKey(cpNew);
            }).then(function (keyInfo) {
              vaultKey = keyInfo;
              return flushSave();
            }).then(function () {
              form.reset();
              prepareEncryptedBackup().catch(function () {});
              showToast('Passcode changed. Make a new backup: old backups still use the old passcode.', 'success');
            }).catch(function (err) {
              showToast(err && err.message === 'WRONG_PASSCODE' ? 'Current passcode is wrong.' : 'Could not change passcode.', 'error');
            });
            return;
          }

          if (form.id === 'backup-decrypt-form') {
            var bPass = document.getElementById('backup-decrypt-pass').value;
            decryptPendingBackup(bPass).then(function () {
              refreshBackupPreviewDom();
              showToast('Backup decrypted. Check it, then restore.', 'info');
            }).catch(function (err) {
              showToast(err && err.message === 'WRONG_PASSCODE' ? 'Wrong passcode for this backup.' : (err.message || 'Could not decrypt backup.'), 'error');
            });
            return;
          }

          if (form.id === 'tx-category-form') {
            var catTx = state.transactions.find(function (t) { return t.id === form.dataset.txId; });
            var newCat = document.getElementById('tx-cat-select').value;
            var learnEl = document.getElementById('tx-cat-learn');
            if (!catTx) return;
            catTx.category = newCat;
            var changed = 1;
            if (learnEl && learnEl.checked) {
              var key = merchantRuleKey(catTx.title);
              if (key) {
                state.categoryRules = state.categoryRules.filter(function (r) { return r.match !== key; });
                state.categoryRules.unshift({ match: key, category: newCat });
                state.transactions.forEach(function (t) {
                  if (t !== catTx && t.category !== newCat && window.JBCsv.norm(t.title).indexOf(key) >= 0) {
                    t.category = newCat;
                    changed += 1;
                  }
                });
              }
            }
            saveState();
            closeAllModals();
            render();
            showToast(changed > 1 ? 'Updated ' + changed + ' transactions to ' + newCat : 'Category set to ' + newCat, 'success');
            return;
          }

          if (form.id === 'edit-account-form') {
            var eaAcc = state.accounts.find(function (a) { return a.id === form.dataset.id; });
            if (!eaAcc) return;
            var eaName = document.getElementById('ea-name').value.trim();
            var eaBal = parseFloat(document.getElementById('ea-balance').value);
            if (!eaName || !isFinite(eaBal)) { showToast('Enter a name and a valid balance.', 'error'); return; }
            eaAcc.name = eaName;
            eaAcc.balance = Math.round(eaBal * 100) / 100;
            eaAcc.accountNumber = document.getElementById('ea-ref').value.trim();
            saveState();
            render();
            openAccountDetailModal(eaAcc.id);
            showToast('Account updated.', 'success');
            return;
          }

          if (form.id === 'add-category-form') {
            e.preventDefault();
            var lblEl = document.getElementById('new-cat-label');
            var typeEl = document.getElementById('new-cat-type');
            var iconEl = document.getElementById('new-cat-icon');
            var amtEl = document.getElementById('new-cat-amount');
            var merchEl = document.getElementById('new-cat-merchant');

            var catRes = addCategoryToState(
              lblEl ? lblEl.value : ui.simNewCatLabel,
              typeEl ? typeEl.value : ui.simNewCatType,
              iconEl ? iconEl.value : ui.simNewCatIcon,
              merchEl ? merchEl.value : ui.simNewCatMerchant,
              amtEl ? amtEl.value : ui.simNewCatAmount
            );

            if (!catRes.ok) {
              showToast(catRes.error, 'error');
              return;
            }

            var curAcc = state.accounts.find(function (a) { return a.id === ui.simAccountId; }) || state.accounts[0];
            applyCategorySelection(catRes.category, curAcc ? curAcc.currency : 'USD');

            ui.simNewCatLabel = '';
            ui.simNewCatIcon = '🏷️';
            ui.simNewCatMerchant = '';
            ui.simNewCatAmount = '';

            saveState();
            render();
            renderSimTxModal();
            showToast('Added category "' + catRes.category.label + '"');
          }

          else if (form.id === 'sim-tx-form') {
            e.preventDefault();
            var accId = document.getElementById('sim-acc-select').value;
            var dir = document.getElementById('sim-direction').value;
            var cat = document.getElementById('sim-category').value;
            var merch = document.getElementById('sim-merchant').value.trim();
            var amt = parseFloat(document.getElementById('sim-amount').value);
            var note = document.getElementById('sim-note').value.trim();
            var dateEl = document.getElementById('sim-date');
            var dayTs = dateEl ? parseIsoDay(dateEl.value) : null;
            var timeLabel = dayTs && dayTs !== todayTs() ? (ui.simTime || '') : '';

            var res = recordSimulatedTx(accId, dir, cat, merch, amt, note, null, dayTs, timeLabel || (dayTs && dayTs !== todayTs() ? '—' : ''));
            if (!res.ok) {
              showToast(res.error, 'error');
              return;
            }

            ui.simCategory = cat;
            ui.simMerchant = merch;
            ui.simAmount = amt.toFixed(2);
            ui.simNote = note;
            ui.simDate = '';
            ui.simTime = '';
            ui.scanInfo = null;
            sortTransactions();

            saveState();
            closeAllModals();
            render();
            showToast((dir === 'debit' ? 'Recorded debit ' : 'Recorded credit ') + formatMoney(amt, res.account.currency));
          }

          else if (form.id === 'deposit-form') {
            e.preventDefault();
            var depAccId = document.getElementById('dep-acc-select').value;
            var depAmt = parseFloat(document.getElementById('dep-amount').value);
            var depAcc = state.accounts.find(function (a) { return a.id === depAccId; });

            if (!depAcc) return;
            if (depAcc.frozen) {
              showToast(depAcc.name + ' is frozen.', 'error');
              return;
            }
            if (!isFinite(depAmt) || depAmt <= 0) {
              showToast('Enter a valid positive amount.', 'error');
              return;
            }

            var title = 'Deposit';
            var subtitle = 'Account Top-Up';
            var note = 'Simulated deposit';
            var depCategory = 'Deposit';
            var payerName = ui.depositMethod === 'bank' ? (document.getElementById('dep-payer-name').value || '').replace(/\s+/g, ' ').trim() : '';

            if (payerName) {
              var payerIban = (document.getElementById('dep-payer-iban').value || '').replace(/\s+/g, '').toUpperCase();
              if (payerIban && /^[A-Z]{2}\d{2}/.test(payerIban) && (payerIban.length < 15 || payerIban.length > 34)) {
                showToast('That IBAN looks incomplete. Check it or leave it empty.', 'error');
                return;
              }
              var catSel = document.getElementById('dep-payer-cat').value;
              depCategory = categoryExists(catSel) ? catSel : 'Deposit';
              var pBankSel = document.getElementById('dep-bank-select').value;
              var pCustom = (document.getElementById('dep-custom-bank').value || '').trim();
              var pBank = pBankSel === 'CUSTOM' ? pCustom : '';
              title = payerName;
              subtitle = 'Bank credit' + (payerIban ? ' • ' + formatIban(payerIban) : (pBank ? ' • ' + pBank : ''));
              note = (document.getElementById('dep-payer-ref').value || '').trim();
            } else if (ui.depositMethod === 'bank') {
              var bankSel = document.getElementById('dep-bank-select').value;
              var customBank = (document.getElementById('dep-custom-bank').value || '').trim();
              var bankName = bankSel === 'CUSTOM' ? (customBank || 'Custom External Bank') : bankSel;
              var speedRadio = form.querySelector('input[name="dep-speed"]:checked');
              var speed = speedRadio ? speedRadio.value : 'Instant Demo';
              title = 'Deposit • ' + bankName;
              subtitle = speed;
              note = bankName + ' (' + speed + ')';
            } else if (ui.depositMethod === 'check') {
              var chkNum = (document.getElementById('dep-check-num').value || '').trim();
              var chkPayer = (document.getElementById('dep-check-payer').value || '').trim();
              if (!ui.checkFront || !ui.checkBack) {
                showToast('Please capture both front and back check sides first.', 'error');
                return;
              }
              title = 'Mobile Check #' + (chkNum || '0000');
              subtitle = chkPayer || 'Remote Check Deposit';
              note = 'Front & back captured';
            } else if (ui.depositMethod === 'card') {
              if (!state.externalCards.length) {
                showToast('Please add an external debit card first.', 'error');
                return;
              }
              var extCard = state.externalCards.find(function (c) { return c.id === state.selectedExternalCardId; }) || state.externalCards[0];
              title = 'Card Top-Up • ' + extCard.nickname + ' (••' + extCard.last4 + ')';
              subtitle = extCard.network + ' Instant Top-Up';
              note = 'From external card •••• ' + extCard.last4;
            } else {
              var sys = PAYMENT_SYSTEMS[ui.depositProviderId] || PAYMENT_SYSTEMS.wero;
              var linked = state.connectedWallets.find(function (w) { return w.providerId === sys.id; });
              var wInput = document.getElementById('dep-wallet-handle');
              var handle = linked ? linked.handle : (wInput ? wInput.value.trim() : '');
              if (!handle) {
                showToast('Enter or link a ' + sys.name + ' handle first.', 'error');
                return;
              }
              title = sys.name + ' Top-Up (' + handle + ')';
              subtitle = sys.speed;
              note = 'Instant ' + sys.name + ' deposit';
            }

            depAcc.balance = parseFloat((depAcc.balance + depAmt).toFixed(2));
            var now = new Date();
            state.transactions.unshift({
              id: 'tx_' + Date.now(),
              accountId: depAcc.id,
              title: title,
              subtitle: subtitle,
              category: depCategory,
              ts: todayTs(),
              status: 'Completed',
              amount: depAmt,
              currency: depAcc.currency,
              date: now.toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' }),
              time: now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
              note: note
            });

            sortTransactions();
            ui.depositAmount = '';
            ui.payerKey = ''; ui.payerName = ''; ui.payerIban = ''; ui.payerCat = ''; ui.payerRef = ''; ui.payerSearch = '';
            saveState();
            closeAllModals();
            render();
            showToast(payerName
              ? 'Received ' + formatMoney(depAmt, depAcc.currency) + ' from ' + payerName + ' into ' + depAcc.name
              : 'Deposited ' + formatMoney(depAmt, depAcc.currency) + ' into ' + depAcc.name);
          }

          else if (form.id === 'transfer-form') {
            e.preventDefault();
            var mode = state.transferMode;
            if (mode === 'internal' && state.accounts.length < 2) mode = 'wallets';

            var fromId = document.getElementById('tr-from-acc').value;
            var amt = parseFloat(document.getElementById('tr-amount').value);
            var memo = (document.getElementById('tr-memo').value || '').trim();
            var fromAcc = state.accounts.find(function (a) { return a.id === fromId; });

            if (!fromAcc) return;
            if (fromAcc.frozen) {
              showToast(fromAcc.name + ' is frozen.', 'error');
              return;
            }
            if (!isFinite(amt) || amt <= 0) {
              showToast('Enter a valid positive amount.', 'error');
              return;
            }
            if (amt > fromAcc.balance) {
              showToast('Insufficient balance in ' + fromAcc.name + '.', 'error');
              return;
            }

            var now = new Date();
            var dateStr = now.toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' });
            var timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

            if (mode === 'internal') {
              var toId = document.getElementById('tr-to-acc').value;
              if (!toId || toId === fromId) {
                showToast('Select a different destination account.', 'error');
                return;
              }
              var toAcc = state.accounts.find(function (a) { return a.id === toId; });
              if (!toAcc) {
                showToast('Destination account not found.', 'error');
                return;
              }
              if (toAcc.frozen) {
                showToast(toAcc.name + ' is frozen.', 'error');
                return;
              }

              var creditedAmt = parseFloat(convertCurrency(amt, fromAcc.currency, toAcc.currency).toFixed(2));
              fromAcc.balance = parseFloat((fromAcc.balance - amt).toFixed(2));
              toAcc.balance = parseFloat((toAcc.balance + creditedAmt).toFixed(2));

              state.transactions.unshift(
                {
                  id: 'tx_' + Date.now() + '_out',
                  accountId: fromAcc.id,
                  title: 'Transfer to ' + toAcc.name,
                  subtitle: 'Internal Account Transfer',
                  category: 'Transfer',
                  status: 'Completed',
                  amount: -amt,
                  currency: fromAcc.currency,
                  date: dateStr,
                  time: timeStr,
                  note: memo || ('To ' + toAcc.name)
                },
                {
                  id: 'tx_' + Date.now() + '_in',
                  accountId: toAcc.id,
                  title: 'Transfer from ' + fromAcc.name,
                  subtitle: 'Internal Account Transfer',
                  category: 'Transfer',
                  status: 'Completed',
                  amount: creditedAmt,
                  currency: toAcc.currency,
                  date: dateStr,
                  time: timeStr,
                  note: memo || ('From ' + fromAcc.name)
                }
              );

              ui.transferAmount = '';
              ui.transferMemo = '';
              saveState();
              render();
              showToast('Transferred ' + formatMoney(amt, fromAcc.currency) + ' to ' + toAcc.name);
            } else if (mode === 'external') {
              var recName = (document.getElementById('tr-rec-name').value || '').replace(/\s+/g, ' ').trim();
              var recIban = (document.getElementById('tr-rec-iban').value || '').replace(/\s+/g, '').toUpperCase();
              var recCatEl = document.getElementById('tr-rec-cat');
              var recCat = recCatEl && categoryExists(recCatEl.value) ? recCatEl.value : defaultTransferCategory();
              if (!recName) {
                showToast('Enter recipient name.', 'error');
                return;
              }
              if (recIban && /^[A-Z]{2}\d{2}/.test(recIban) && (recIban.length < 15 || recIban.length > 34)) {
                showToast('That IBAN looks incomplete. Check it or leave it empty.', 'error');
                return;
              }

              fromAcc.balance = parseFloat((fromAcc.balance - amt).toFixed(2));
              state.transactions.unshift({
                id: 'tx_' + Date.now(),
                accountId: fromAcc.id,
                title: recName,
                subtitle: recIban ? ('Bank transfer • ' + formatIban(recIban)) : 'Bank transfer',
                category: recCat,
                ts: todayTs(),
                status: 'Completed',
                amount: -amt,
                currency: fromAcc.currency,
                date: dateStr,
                time: timeStr,
                note: memo
              });
              sortTransactions();

              ui.transferAmount = '';
              ui.transferMemo = '';
              ui.extRecKey = '';
              ui.extRecName = '';
              ui.extRecIban = '';
              ui.extRecCat = '';
              ui.recipientSearch = '';
              saveState();
              render();
              showToast('Recorded ' + formatMoney(amt, fromAcc.currency) + ' bank transfer to ' + recName);
            } else {
              var sys = PAYMENT_SYSTEMS[ui.transferProviderId] || PAYMENT_SYSTEMS.wero;
              var handle = (document.getElementById('tr-wallet-handle').value || '').trim();
              var wName = (document.getElementById('tr-wallet-name').value || '').trim();
              if (!handle) {
                showToast('Enter a ' + sys.name + ' recipient handle.', 'error');
                return;
              }

              fromAcc.balance = parseFloat((fromAcc.balance - amt).toFixed(2));
              var labelTarget = wName ? (wName + ' (' + handle + ')') : handle;
              state.transactions.unshift({
                id: 'tx_' + Date.now(),
                accountId: fromAcc.id,
                title: sys.name + ' to ' + labelTarget,
                subtitle: sys.speed,
                category: 'Transfer',
                status: 'Completed',
                amount: -amt,
                currency: fromAcc.currency,
                date: dateStr,
                time: timeStr,
                note: memo || (sys.name + ' transfer to ' + handle)
              });

              ui.transferHandle = '';
              ui.transferRecipientName = '';
              ui.transferAmount = '';
              ui.transferMemo = '';
              saveState();
              render();
              showToast('Sent ' + formatMoney(amt, fromAcc.currency) + ' via ' + sys.name);
            }
          }

          else if (form.id === 'add-card-form') {
            e.preventDefault();
            var holder = (document.getElementById('ac-holder').value || '').trim() || 'Card holder';
            var nickInput = (document.getElementById('ac-nick').value || '').trim();
            var digits = (document.getElementById('ac-number').value || '').replace(/\D/g, '');
            var exp = (document.getElementById('ac-expiry').value || '').trim();
            var netSel = document.getElementById('ac-network');

            if (digits.length !== 4) {
              showToast('Enter only the last 4 digits of the card.', 'error');
              return;
            }
            if (exp && !/^\d{2}\/\d{2}$/.test(exp)) {
              showToast('Enter expiry in MM/YY format, or leave it empty.', 'error');
              return;
            }

            var net = netSel ? netSel.value : 'Card';
            var last4 = digits;
            var newCard = {
              id: 'ext_' + Date.now(),
              holder: holder,
              nickname: nickInput || (net + ' Card'),
              network: net,
              last4: last4,
              expiry: exp || '--/--',
              color: ui.addCardColor || '#1d4ed8'
            };

            state.externalCards.push(newCard);
            state.selectedExternalCardId = newCard.id;
            saveState();
            render();

            if (ui.addCardReturnTo === 'settings') openSettingsModal();
            else if (ui.addCardReturnTo === 'accounts') closeAllModals();
            else {
              ui.depositMethod = 'card';
              renderDepositModal();
            }
            showToast('Saved ' + newCard.nickname + ' (••' + last4 + ')');
          }

          else if (form.id === 'link-wallet-form') {
            e.preventDefault();
            var sys = PAYMENT_SYSTEMS[ui.linkProviderId] || PAYMENT_SYSTEMS.wero;
            var handle = (document.getElementById('lw-handle').value || '').trim();
            var note = (document.getElementById('lw-note').value || '').trim() || sys.speed;
            if (!handle) {
              showToast('Enter a handle or account for ' + sys.name + '.', 'error');
              return;
            }

            var existing = state.connectedWallets.find(function (w) { return w.providerId === sys.id; });
            if (existing) {
              existing.handle = handle;
              existing.note = note;
              existing.connected = true;
            } else {
              state.connectedWallets.push({
                id: 'cw_' + sys.id + '_' + Date.now(),
                providerId: sys.id,
                handle: handle,
                note: note,
                connected: true
              });
            }

            saveState();
            render();

            if (ui.linkReturnTo === 'settings') openSettingsModal();
            else if (ui.linkReturnTo === 'deposit') {
              ui.depositMethod = 'wallets';
              ui.depositProviderId = sys.id;
              renderDepositModal();
            } else closeAllModals();

            showToast('Linked ' + sys.name + ' (' + handle + ')');
          }

          else if (form.id === 'new-account-form') {
            e.preventDefault();
            var type = document.getElementById('na-type').value;
            var name = (document.getElementById('na-name').value || '').trim();
            var curr = document.getElementById('na-curr').value;
            var bal = parseFloat(document.getElementById('na-bal').value);

            if (!name) {
              showToast('Enter an account name.', 'error');
              return;
            }
            var initBal = isFinite(bal) && bal >= 0 ? parseFloat(bal.toFixed(2)) : 0;
            var idx = state.accounts.length;
            var rand4 = String(Math.floor(1000 + Math.random() * 9000));
            var rand8 = String(Math.floor(10000000 + Math.random() * 90000000));

            var newAcc = {
              id: 'acc_' + Date.now(),
              name: name,
              type: type,
              currency: curr,
              balance: initBal,
              apy: type === 'Savings Vault' ? '4.35%' : (curr === 'EUR' ? '2.15% AER' : (curr === 'GBP' ? '3.40% AER' : '0.45% APY')),
              frozen: false,
              theme: ACCOUNT_THEMES[idx % ACCOUNT_THEMES.length]
            };

            if (curr === 'EUR') {
              newAcc.iban = 'DE8950050000' + rand8 + '78';
              newAcc.bic = 'JIKSDEFFXXX';
            } else if (curr === 'GBP') {
              newAcc.iban = 'GB29JIKS0099' + rand8 + '90';
              newAcc.bic = 'JIKSGB2LXXX';
            } else {
              newAcc.accountNumber = 'JB-' + rand4 + '-' + rand4;
              newAcc.routing = '021000021';
            }

            state.accounts.push(newAcc);
            if (initBal > 0) {
              var now = new Date();
              state.transactions.unshift({
                id: 'tx_' + Date.now(),
                accountId: newAcc.id,
                title: 'Opening Deposit • ' + newAcc.name,
                subtitle: 'Initial Account Funding',
                category: 'Deposit',
                status: 'Completed',
                amount: initBal,
                currency: curr,
                date: now.toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' }),
                time: now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                note: 'Initial balance'
              });
            }

            saveState();
            closeAllModals();
            render();
            showToast('Opened ' + newAcc.name + ' (' + curr + ')');
          }
        } catch (err) {
          console.error('JiksBank form submit error:', err);
          showErrorBoundary(err);
        }
      });

      // Global Error Guard
      window.addEventListener('error', function (event) {
        if (event && event.error && state) {
          showErrorBoundary(event.error);
        }
      });

      window.addEventListener('unhandledrejection', function (event) {
        if (event && event.reason && state) {
          showErrorBoundary(event.reason);
        }
      });

      // =========================================================================
      // 11. INITIAL BOOT & INDEXEDDB RECONCILIATION
      // =========================================================================
      function boot() {
        registerServiceWorker();
        if (!window.JBVault || !window.JBVault.isAvailable() || !window.JBCsv) {
          lockUi.mode = 'unsupported';
          renderLockScreen();
          return;
        }
        lockUi.hasLegacy = Boolean(readLegacyPlaintext());
        readVault().then(function (env) {
          lockUi.mode = env ? 'unlock' : 'setup-pass';
          renderLockScreen();
        });
      }

      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
      } else {
        boot();
      }
    })();
