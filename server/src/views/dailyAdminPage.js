export function renderDailyAdminHtml() {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Daily Vasool Book — Access Control Admin</title>
  <style>
    :root {
      --primary: #0369A1;
      --primary-dark: #075985;
      --primary-light: #E0F2FE;
      --bg: #F8FAFC;
      --surface: #FFFFFF;
      --border: #CBD5E1;
      --text: #0F172A;
      --muted: #64748B;
      --danger: #DC2626;
      --danger-bg: #FEE2E2;
      --success: #15803D;
      --success-bg: #DCFCE7;
    }

    * { box-sizing: border-box; }

    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: var(--bg);
      color: var(--text);
      min-height: 100vh;
      display: flex;
      justify-content: center;
      padding: 20px 14px 40px;
    }

    .container {
      width: 100%;
      max-width: 680px;
    }

    .header-card {
      background: linear-gradient(135deg, var(--primary), var(--primary-dark));
      color: #fff;
      border-radius: 14px;
      padding: 18px 20px;
      margin-bottom: 16px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      box-shadow: 0 4px 12px rgba(3, 105, 161, 0.18);
    }

    .header-card h1 {
      margin: 0;
      font-size: 19px;
      font-weight: 800;
    }

    .header-card p {
      margin: 4px 0 0;
      font-size: 12.5px;
      opacity: 0.9;
    }

    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 18px;
      margin-bottom: 16px;
      box-shadow: 0 1px 4px rgba(15, 23, 42, 0.04);
    }

    .card h2 {
      margin: 0 0 12px;
      font-size: 16px;
      font-weight: 700;
    }

    label {
      display: block;
      font-size: 12.5px;
      font-weight: 600;
      color: var(--muted);
      margin-bottom: 6px;
    }

    input[type="password"],
    input[type="text"] {
      width: 100%;
      padding: 10px 12px;
      border: 1px solid var(--border);
      border-radius: 10px;
      font-size: 14px;
      color: var(--text);
      background: #fff;
      margin-bottom: 12px;
      outline: none;
    }

    input:focus {
      border-color: var(--primary);
      box-shadow: 0 0 0 3px rgba(3, 105, 161, 0.12);
    }

    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      border: none;
      border-radius: 10px;
      padding: 10px 16px;
      font-size: 14px;
      font-weight: 700;
      cursor: pointer;
      transition: opacity 0.15s ease;
    }

    .btn:disabled {
      opacity: 0.6;
      cursor: not-allowed;
    }

    .btn-primary {
      background: var(--primary);
      color: #fff;
      width: 100%;
    }

    .btn-outline-light {
      background: rgba(255, 255, 255, 0.16);
      color: #fff;
      border: 1px solid rgba(255, 255, 255, 0.35);
      padding: 7px 12px;
      font-size: 12.5px;
      white-space: nowrap;
    }

    .btn-danger-sm {
      background: var(--danger-bg);
      color: var(--danger);
      border: 1px solid #FCA5A5;
      padding: 6px 10px;
      font-size: 12px;
      border-radius: 8px;
      flex-shrink: 0;
    }

    .btn-secondary-sm {
      background: var(--primary-light);
      color: var(--primary-dark);
      border: 1px solid #BAE6FD;
      padding: 6px 11px;
      font-size: 12px;
      border-radius: 8px;
    }

    .alert {
      padding: 10px 12px;
      border-radius: 10px;
      font-size: 13px;
      font-weight: 600;
      margin-bottom: 12px;
      display: none;
    }

    .alert.show {
      display: block;
    }

    .alert-error {
      background: var(--danger-bg);
      color: var(--danger);
      border: 1px solid #FCA5A5;
    }

    .alert-success {
      background: var(--success-bg);
      color: var(--success);
      border: 1px solid #86EFAC;
    }

    .list-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      margin-bottom: 10px;
      flex-wrap: wrap;
    }

    .pill {
      display: inline-block;
      background: var(--primary-light);
      color: var(--primary-dark);
      font-size: 12px;
      font-weight: 700;
      padding: 3px 10px;
      border-radius: 999px;
    }

    .user-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .user-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 10px 12px;
      border: 1px solid var(--border);
      border-radius: 10px;
      background: #F8FAFC;
    }

    .user-info {
      min-width: 0;
      flex: 1;
    }

    .user-email {
      font-size: 14px;
      font-weight: 700;
      color: var(--text);
      word-break: break-all;
    }

    .user-meta {
      font-size: 12px;
      color: var(--muted);
      margin-top: 2px;
    }

    .empty-state {
      text-align: center;
      color: var(--muted);
      font-size: 13.5px;
      padding: 20px 10px;
      border: 1px dashed var(--border);
      border-radius: 10px;
    }

    .hidden {
      display: none !important;
    }

    .hint {
      font-size: 12px;
      color: var(--muted);
      margin: -6px 0 12px;
    }
  </style>
</head>
<body>
  <div class="container">
    <div class="header-card">
      <div>
        <h1>Daily Vasool Book</h1>
        <p>Allowed Google Accounts Manager</p>
      </div>
      <button id="logoutBtn" class="btn btn-outline-light hidden" type="button">Logout</button>
    </div>

    <div id="loginCard" class="card">
      <h2>Master Password Login</h2>
      <div id="loginError" class="alert alert-error"></div>
      <form id="loginForm">
        <label for="masterPasswordInput">Master Password</label>
        <input
          id="masterPasswordInput"
          type="password"
          autocomplete="current-password"
          placeholder="Enter server master password (ADMIN_API_KEY)"
          required
        />
        <button id="loginBtn" class="btn btn-primary" type="submit">Login</button>
      </form>
    </div>

    <div id="dashboardView" class="hidden">
      <div class="card">
        <h2>Allow New Google Email(s)</h2>
        <div id="actionError" class="alert alert-error"></div>
        <div id="actionSuccess" class="alert alert-success"></div>
        <form id="addEmailForm">
          <label for="emailsInput">Google Email Address(es)</label>
          <input
            id="emailsInput"
            type="text"
            placeholder="e.g. staff1@gmail.com or user1@gmail.com, user2@gmail.com"
            required
          />
          <div class="hint">Tip: You can enter one email or multiple comma-separated emails.</div>
          <label for="noteInput">Label / Note (Optional)</label>
          <input
            id="noteInput"
            type="text"
            placeholder="e.g. Owner phone / Collection staff"
          />
          <button id="addBtn" class="btn btn-primary" type="submit">Allow Email(s)</button>
        </form>
      </div>

      <div class="card">
        <div class="list-header">
          <div style="display:flex;align-items:center;gap:8px;">
            <h2 style="margin:0;">Allowed Users</h2>
            <span id="userCountPill" class="pill">0</span>
          </div>
          <button id="refreshBtn" class="btn btn-secondary-sm" type="button">Refresh</button>
        </div>
        <input
          id="searchInput"
          type="text"
          placeholder="Search allowed emails or notes..."
        />
        <div id="usersContainer" class="user-list"></div>
      </div>
    </div>
  </div>

  <script>
    (function () {
      const STORAGE_KEY = 'dvb_admin_master_key';
      let masterKey = '';
      let cachedUsers = [];

      const loginCard = document.getElementById('loginCard');
      const dashboardView = document.getElementById('dashboardView');
      const logoutBtn = document.getElementById('logoutBtn');
      const loginForm = document.getElementById('loginForm');
      const loginBtn = document.getElementById('loginBtn');
      const masterPasswordInput = document.getElementById('masterPasswordInput');
      const loginError = document.getElementById('loginError');

      const addEmailForm = document.getElementById('addEmailForm');
      const emailsInput = document.getElementById('emailsInput');
      const noteInput = document.getElementById('noteInput');
      const addBtn = document.getElementById('addBtn');
      const actionError = document.getElementById('actionError');
      const actionSuccess = document.getElementById('actionSuccess');

      const searchInput = document.getElementById('searchInput');
      const refreshBtn = document.getElementById('refreshBtn');
      const userCountPill = document.getElementById('userCountPill');
      const usersContainer = document.getElementById('usersContainer');

      function showAlert(el, msg) {
        if (!msg) {
          el.textContent = '';
          el.classList.remove('show');
          return;
        }
        el.textContent = msg;
        el.classList.add('show');
      }

      async function apiRequest(path, options) {
        const headers = Object.assign(
          { 'Content-Type': 'application/json', 'x-admin-key': masterKey },
          (options && options.headers) || {}
        );
        const res = await fetch(path, Object.assign({}, options || {}, { headers }));
        const json = await res.json().catch(function () { return {}; });
        if (!res.ok) {
          const err = new Error(json.error || ('Request failed (' + res.status + ')'));
          err.status = res.status;
          throw err;
        }
        return json;
      }

      function renderUsers() {
        const q = (searchInput.value || '').trim().toLowerCase();
        const filtered = cachedUsers.filter(function (u) {
          if (!q) return true;
          return (u.email || '').toLowerCase().includes(q) ||
            (u.note || '').toLowerCase().includes(q);
        });

        userCountPill.textContent = String(cachedUsers.length);
        usersContainer.textContent = '';

        if (filtered.length === 0) {
          const empty = document.createElement('div');
          empty.className = 'empty-state';
          empty.textContent = cachedUsers.length === 0
            ? 'No emails allowed yet. Add an email above to grant access to Daily Vasool Book.'
            : 'No matching emails found.';
          usersContainer.appendChild(empty);
          return;
        }

        filtered.forEach(function (user) {
          const row = document.createElement('div');
          row.className = 'user-row';

          const info = document.createElement('div');
          info.className = 'user-info';

          const emailEl = document.createElement('div');
          emailEl.className = 'user-email';
          emailEl.textContent = user.email;
          info.appendChild(emailEl);

          const metaParts = [];
          if (user.note) metaParts.push(user.note);
          if (user.createdAt) {
            const dt = new Date(user.createdAt);
            if (!Number.isNaN(dt.getTime())) {
              metaParts.push('Added ' + dt.toLocaleDateString());
            }
          }
          if (metaParts.length > 0) {
            const metaEl = document.createElement('div');
            metaEl.className = 'user-meta';
            metaEl.textContent = metaParts.join(' · ');
            info.appendChild(metaEl);
          }

          const delBtn = document.createElement('button');
          delBtn.type = 'button';
          delBtn.className = 'btn btn-danger-sm';
          delBtn.textContent = 'Remove';
          delBtn.addEventListener('click', function () {
            handleRemoveEmail(user.email, delBtn);
          });

          row.appendChild(info);
          row.appendChild(delBtn);
          usersContainer.appendChild(row);
        });
      }

      async function loadAllowedUsers() {
        const data = await apiRequest('/api/daily-users', { method: 'GET' });
        cachedUsers = Array.isArray(data.users) ? data.users : [];
        renderUsers();
      }

      function enterDashboard() {
        loginCard.classList.add('hidden');
        dashboardView.classList.remove('hidden');
        logoutBtn.classList.remove('hidden');
      }

      function exitToLogin(message) {
        masterKey = '';
        cachedUsers = [];
        try { sessionStorage.removeItem(STORAGE_KEY); } catch (_) {}
        dashboardView.classList.add('hidden');
        logoutBtn.classList.add('hidden');
        loginCard.classList.remove('hidden');
        masterPasswordInput.value = '';
        showAlert(actionError, '');
        showAlert(actionSuccess, '');
        showAlert(loginError, message || '');
      }

      async function handleRemoveEmail(email, btnEl) {
        if (!window.confirm('Remove "' + email + '" from Daily Vasool Book allowed users?')) {
          return;
        }
        showAlert(actionError, '');
        showAlert(actionSuccess, '');
        btnEl.disabled = true;
        try {
          await apiRequest('/api/daily-users/' + encodeURIComponent(email), {
            method: 'DELETE',
          });
          showAlert(actionSuccess, 'Removed access for ' + email);
          await loadAllowedUsers();
        } catch (err) {
          if (err && err.status === 401) {
            exitToLogin('Session expired. Please login again.');
            return;
          }
          showAlert(actionError, err.message || 'Failed to remove email.');
          btnEl.disabled = false;
        }
      }

      loginForm.addEventListener('submit', async function (e) {
        e.preventDefault();
        showAlert(loginError, '');
        const candidate = (masterPasswordInput.value || '').trim();
        if (!candidate) return;

        loginBtn.disabled = true;
        loginBtn.textContent = 'Checking...';
        masterKey = candidate;
        try {
          await loadAllowedUsers();
          try { sessionStorage.setItem(STORAGE_KEY, masterKey); } catch (_) {}
          enterDashboard();
        } catch (err) {
          masterKey = '';
          showAlert(loginError, err.message || 'Invalid master password.');
        } finally {
          loginBtn.disabled = false;
          loginBtn.textContent = 'Login';
        }
      });

      addEmailForm.addEventListener('submit', async function (e) {
        e.preventDefault();
        showAlert(actionError, '');
        showAlert(actionSuccess, '');

        const raw = (emailsInput.value || '').trim();
        const emails = raw.split(',').map(function (s) { return s.trim(); }).filter(Boolean);
        if (emails.length === 0) {
          showAlert(actionError, 'Enter at least one valid email address.');
          return;
        }

        addBtn.disabled = true;
        addBtn.textContent = 'Saving...';
        try {
          const payload = emails.length === 1
            ? { email: emails[0], note: (noteInput.value || '').trim() }
            : { emails: emails, note: (noteInput.value || '').trim() };
          const res = await apiRequest('/api/daily-users', {
            method: 'POST',
            body: JSON.stringify(payload),
          });
          emailsInput.value = '';
          noteInput.value = '';
          showAlert(actionSuccess, res.message || 'Allowed email(s) saved.');
          await loadAllowedUsers();
        } catch (err) {
          if (err && err.status === 401) {
            exitToLogin('Session expired. Please login again.');
            return;
          }
          showAlert(actionError, err.message || 'Failed to add email(s).');
        } finally {
          addBtn.disabled = false;
          addBtn.textContent = 'Allow Email(s)';
        }
      });

      refreshBtn.addEventListener('click', async function () {
        showAlert(actionError, '');
        refreshBtn.disabled = true;
        try {
          await loadAllowedUsers();
        } catch (err) {
          if (err && err.status === 401) {
            exitToLogin('Session expired. Please login again.');
            return;
          }
          showAlert(actionError, err.message || 'Failed to refresh list.');
        } finally {
          refreshBtn.disabled = false;
        }
      });

      searchInput.addEventListener('input', renderUsers);
      logoutBtn.addEventListener('click', function () { exitToLogin(''); });

      // Resume tab session if master key is stored in sessionStorage
      try {
        const saved = sessionStorage.getItem(STORAGE_KEY) || '';
        if (saved) {
          masterKey = saved;
          loadAllowedUsers()
            .then(enterDashboard)
            .catch(function () { exitToLogin(''); });
        }
      } catch (_) {}
    })();
  </script>
</body>
</html>`;
}
