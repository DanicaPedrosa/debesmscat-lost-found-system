/* app.js — DEBESMSCAT Lost & Found SPA logic (vanilla JS) */
'use strict';

const state = { user: null, categories: [], view: 'dashboard', notifTimer: null };

/* ---------------- helpers ---------------- */
const $ = (sel, el = document) => el.querySelector(sel);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDate = (d) => d ? d.slice(0, 10) : '';
const fmtDT = (d) => d ? d.replace('T', ' ').slice(0, 16) : '';

async function api(path, opts = {}) {
  const res = await fetch('/api' + path, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
    body: opts.body ? JSON.stringify(opts.body) : undefined
  });
  let data = {};
  try { data = await res.json(); } catch { /* non-JSON */ }
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

function toast(msg, isError = false) {
  const t = document.createElement('div');
  t.className = 'toast' + (isError ? ' err' : '');
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3200);
}

function modal(html) {
  const root = $('#modal-root');
  root.innerHTML = `<div class="modal-back"><div class="modal">${html}</div></div>`;
  $('.modal-back', root).addEventListener('click', e => { if (e.target === e.currentTarget) closeModal(); });
  return root;
}
function closeModal() { $('#modal-root').innerHTML = ''; }

const statusPill = (s) => `<span class="status s-${esc(s)}">${esc(s)}</span>`;
function flowDiagram(current) {
  const steps = ['reported', 'matched', 'claimed', 'verified', 'released'];
  const done = steps.indexOf(current);
  const cells = steps.map((s, i) => `<b class="${i < done ? 'done' : i === done ? 'current' : ''}">${s}</b>`)
    .concat(current === 'unclaimed' || current === 'disposed' ? [`<b class="current">${current}</b>`] : []);
  return `<div class="flow">${cells.join('<span>&rsaquo;</span>')}</div>`;
}

/* ---------------- nav / shell ---------------- */
const NAV = [
  { id: 'dashboard', label: 'Dashboard', icon: '\u25C9', roles: ['admin', 'staff', 'student'] },
  { sep: 'Transactions' },
  { id: 'lost-items', label: 'Lost Items', icon: '\u2753', roles: ['admin', 'staff', 'student'] },
  { id: 'found-items', label: 'Found Items', icon: '\u2705', roles: ['admin', 'staff', 'student'] },
  { id: 'matching', label: 'Matching', icon: '\u2694', roles: ['admin', 'staff'] },
  { id: 'claims', label: 'Claims', icon: '\u270B', roles: ['admin', 'staff', 'student'] },
  { sep: 'Reports & Admin' },
  { id: 'reports', label: 'Reports', icon: '\u{1F4C8}', roles: ['admin', 'staff'] },
  { id: 'activity', label: 'Activity Log', icon: '\u{1F4DC}', roles: ['admin', 'staff'] },
  { id: 'users', label: 'User Management', icon: '\u{1F465}', roles: ['admin'] },
];

function renderSidebar() {
  const sb = $('#sidebar');
  sb.innerHTML = NAV.map(n => n.sep
    ? `<div class="nav-sep">${n.sep}</div>`
    : `<button class="nav-item ${state.view === n.id ? 'active' : ''}" data-view="${n.id}">${n.icon} ${n.label}</button>`
  ).join('');
  sb.querySelectorAll('.nav-item').forEach(b => b.addEventListener('click', () => go(b.dataset.view)));
}

function go(view) {
  state.view = view;
  renderSidebar();
  const views = {
    dashboard: viewDashboard, 'lost-items': viewLost, 'found-items': viewFound,
    matching: viewMatching, claims: viewClaims, reports: viewReports,
    activity: viewActivity, users: viewUsers,
  };
  (views[view] || viewDashboard)();
}

/* ---------------- notifications ---------------- */
async function refreshNotifs() {
  try {
    const { notifications, unread } = await api('/notifications');
    const badge = $('#notif-badge');
    badge.textContent = unread > 99 ? '99+' : unread;
    badge.classList.toggle('hidden', unread === 0);
    renderNotifPanel(notifications);
  } catch { /* ignore */ }
}

function renderNotifPanel(items) {
  const p = $('#notif-panel');
  p.innerHTML = `
    <div class="notif-head"><b>Notifications</b>
      <button class="btn small ghost" id="read-all">Mark all read</button></div>
    ${items.length === 0 ? '<div class="notif-item muted">No notifications yet.</div>' :
      items.map(n => `
      <div class="notif-item ${n.is_read ? '' : 'unread'}" data-id="${n.id}" data-view="${esc(n.link_view || '')}">
        <div class="n-title"><span class="notif-tag ${esc(n.type)}">${esc(n.type)}</span>${esc(n.title)}</div>
        <div class="n-msg">${esc(n.message)}</div>
        <div class="n-time">${esc(fmtDT(n.created_at))}</div>
      </div>`).join('')}`;
  $('#read-all', p).addEventListener('click', async () => {
    await api('/notifications/read-all', { method: 'POST' }); refreshNotifs();
  });
  p.querySelectorAll('.notif-item[data-id]').forEach(el => el.addEventListener('click', async () => {
    await api(`/notifications/${el.dataset.id}/read`, { method: 'POST' });
    el.classList.remove('unread');
    refreshNotifs();
    if (el.dataset.view) { go(el.dataset.view); p.classList.add('hidden'); }
  }));
}

/* ---------------- dashboard ---------------- */
async function viewDashboard() {
  $('#main').innerHTML = '<p class="muted">Loading dashboard...</p>';
  const d = await api('/dashboard');
  const s = d.statusCounts, t = d.totals;
  const cards = [
    ['Lost reports filed', t.lostReports, 'blue'],
    ['Found items recorded', t.foundItems, 'green'],
    ['Items in custody', t.inCustody, 'amber'],
    ['Items released', t.released, 'green'],
    ['Open lost reports', t.openLost, 'red'],
    ['Pending claims', t.pendingClaims, 'amber'],
    ['Unclaimed / disposed', (s.unclaimed || 0) + (s.disposed || 0), 'red'],
    ['Registered users', t.users, 'blue'],
  ];
  const studentView = state.user.role === 'student';
  $('#main').innerHTML = `
    <div class="view-head"><div>
      <h2>Welcome, ${esc(state.user.fullName)}</h2>
      <p class="muted">Overview of lost &amp; found activity across the college</p>
    </div>
    ${studentView ? '<button class="btn primary" id="quick-report">+ Report a lost item</button>'
                  : '<button class="btn primary" id="quick-found">+ Record found item</button>'}
    </div>
    <div class="grid cols4">
      ${cards.map(([l, v, c]) => `<div class="card stat ${c}"><div class="num">${v}</div><div class="lbl">${l}</div></div>`).join('')}
    </div>
    ${studentView ? '' : `
    <div class="charts-grid">
      <div class="card"><h3>Items by category</h3><canvas class="chart" id="chart-cat"></canvas></div>
      <div class="card"><h3>Found items by status</h3><canvas class="chart" id="chart-status"></canvas></div>
    </div>
    <div class="card"><h3>Monthly trend (last 6 months)</h3><canvas class="chart" id="chart-month"></canvas>
      <p class="muted" style="margin-top:.4rem">Average days from found to released: <b>${d.avgResolutionDays ?? 'n/a'}</b></p>
    </div>`}
    <div class="grid cols2">
      <div class="card"><h3>Recent items</h3>
        <table><thead><tr><th>Item</th><th>Type</th><th>Status</th><th>Date</th></tr></thead><tbody>
        ${d.recentItems.length === 0 ? '<tr><td colspan="4" class="muted">No items yet.</td></tr>' :
          d.recentItems.map(i => `<tr><td>${esc(i.item_name)}</td><td class="muted">${i.kind === 'found' ? 'Found' : 'Lost'}</td>
          <td>${statusPill(i.status)}</td><td>${esc(fmtDate(i.date))}</td></tr>`).join('')}
        </tbody></table></div>
      <div class="card"><h3>Recent activity</h3>
        <table><thead><tr><th>Who</th><th>Action</th><th>When</th></tr></thead><tbody>
        ${d.recentActivity.map(a => `<tr><td>${esc(a.full_name || a.username || 'system')}</td>
          <td>${esc(a.details || a.action)}</td><td class="muted">${esc(fmtDT(a.created_at))}</td></tr>`).join('')}
        </tbody></table></div>
    </div>`;

  if (!studentView) {
    Chart.bar($('#chart-cat'), {
      labels: d.categories.map(c => c.category),
      values: [d.categories.map(c => c.found), d.categories.map(c => c.lost)],
      series: ['Found', 'Lost']
    });
    const order = ['reported', 'matched', 'claimed', 'verified', 'released', 'unclaimed', 'disposed'];
    const labels = order.filter(k => s[k]);
    Chart.donut($('#chart-status'), { labels, values: labels.map(k => s[k]) });
    const months = d.monthly.length ? d.monthly : [];
    Chart.line($('#chart-month'), {
      labels: months.map(m => m.month),
      series: [
        { name: 'Found', values: months.map(m => m.found) },
        { name: 'Lost', values: months.map(m => m.lost) },
        { name: 'Released', values: months.map(m => m.released) },
      ]
    });
    $('#quick-found').addEventListener('click', () => foundItemForm());
  } else {
    $('#quick-report').addEventListener('click', () => lostReportForm());
  }
}

/* ---------------- forms ---------------- */
function categoryOptions(sel) {
  return state.categories.map(c => `<option value="${esc(c)}" ${c === sel ? 'selected' : ''}>${esc(c)}</option>`).join('');
}

function lostReportForm() {
  modal(`
    <h3>Report a lost item</h3>
    <form id="lost-form">
      <div class="field"><label>Item name</label><input name="itemName" required maxlength="80" placeholder="e.g. Samsung Galaxy A14"></div>
      <div class="field"><label>Category</label><select name="category" required>${categoryOptions()}</select></div>
      <div class="field"><label>Description</label><textarea name="description" required placeholder="Color, brand, markings, contents..."></textarea></div>
      <div class="field"><label>Last seen location</label><input name="location" required maxlength="100" placeholder="e.g. Library reading area"></div>
      <div class="field"><label>Date lost</label><input name="dateLost" type="date" required value="${new Date().toISOString().slice(0, 10)}"></div>
      <div class="field"><label>Additional notes (optional)</label><input name="notes" maxlength="200"></div>
      <button class="btn primary" type="submit">Submit report</button>
      <div class="form-err hidden"></div>
    </form>`);
  $('#lost-form').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, err = $('.form-err', f);
    try {
      const body = Object.fromEntries(new FormData(f).entries());
      await api('/lost', { method: 'POST', body });
      closeModal(); toast('Lost item reported.'); go('lost-items');
    } catch (ex) { err.textContent = ex.message; err.classList.remove('hidden'); }
  });
}

function foundItemForm() {
  modal(`
    <h3>Record a found item</h3>
    <form id="found-form">
      <div class="field"><label>Item name</label><input name="itemName" required maxlength="80" placeholder="e.g. Silver Casio wristwatch"></div>
      <div class="field"><label>Category</label><select name="category" required>${categoryOptions()}</select></div>
      <div class="field"><label>Description</label><textarea name="description" required placeholder="Distinctive marks, condition, contents..."></textarea></div>
      <div class="field"><label>Location found</label><input name="location" required maxlength="100" placeholder="e.g. Canteen table near window"></div>
      <div class="field"><label>Date found</label><input name="dateFound" type="date" required value="${new Date().toISOString().slice(0, 10)}"></div>
      <div class="field"><label>Storage note (optional)</label><input name="storageNote" maxlength="100" placeholder="e.g. Shelf A, bin 3"></div>
      <button class="btn primary" type="submit">Record item</button>
      <div class="form-err hidden"></div>
    </form>`);
  $('#found-form').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, err = $('.form-err', f);
    try {
      const raw = Object.fromEntries(new FormData(f).entries());
      await api('/found', { method: 'POST', body: { ...raw, location: raw.location } });
      closeModal(); toast('Found item recorded.'); go('found-items');
    } catch (ex) { err.textContent = ex.message; err.classList.remove('hidden'); }
  });
}

/* ---------------- lost items view ---------------- */
async function viewLost() {
  const mine = state.user.role === 'student' ? '1' : ($('#lost-mine')?.checked ? '1' : '0');
  $('#main').innerHTML = `
    <div class="view-head"><div><h2>Lost Items</h2>
      <p class="muted">${state.user.role === 'student' ? 'Your lost item reports' : 'All lost item reports (open reports can be matched or closed)'}</p></div>
      <button class="btn primary" id="new-lost">+ Report lost item</button></div>
    ${state.user.role !== 'student' ? '<div class="card"><label style="font-weight:500"><input type="checkbox" id="lost-mine" style="width:auto"> Show only mine</label></div>' : ''}
    <div class="card table-scroll" id="lost-table"><p class="muted">Loading...</p></div>`;
  $('#new-lost').addEventListener('click', lostReportForm);
  const { items } = await api('/lost?mine=' + mine);
  $('#lost-table').innerHTML = `
    <table><thead><tr><th>#</th><th>Item</th><th>Category</th><th>Location lost</th><th>Date lost</th>
      <th>Reported by</th><th>Status</th><th>Actions</th></tr></thead><tbody>
    ${items.length === 0 ? `<tr><td colspan="8" class="muted">No lost reports${mine === '1' ? " yet. Use \"+ Report lost item\"." : "."}</td></tr>` :
      items.map(i => `<tr>
        <td>${i.id}</td><td><b>${esc(i.item_name)}</b><br><span class="muted">${esc(i.description.slice(0, 60))}${i.description.length > 60 ? '...' : ''}</span></td>
        <td>${esc(i.category)}</td><td>${esc(i.location)}</td><td>${esc(fmtDate(i.date_lost))}</td>
        <td>${esc(i.reporter_name)}</td><td>${statusPill(i.status)}</td>
        <td class="actions-cell">
          <button class="btn small ghost" data-act="view" data-id="${i.id}">View</button>
          ${state.user.role !== 'student' && i.status === 'open' ? `<button class="btn small ghost" data-act="close" data-id="${i.id}">Close</button>` : ''}
        </td></tr>`).join('')}
    </tbody></table>`;
  if (state.user.role !== 'student') $('#lost-mine').addEventListener('change', viewLost);
  $('#lost-table').querySelectorAll('button[data-act]').forEach(b => b.addEventListener('click', async () => {
    if (b.dataset.act === 'view') return lostDetail(b.dataset.id);
    if (confirm('Close this lost report? Use this when the item was found privately or the report is no longer needed.')) {
      await api(`/lost/${b.dataset.id}/close`, { method: 'POST', body: { remarks: 'Closed by ' + state.user.username } });
      toast('Lost report closed.'); viewLost();
    }
  }));
}

async function lostDetail(id) {
  const { item, match } = await api('/lost/' + id);
  modal(`
    <h3>Lost report #${item.id}</h3>
    <dl class="kv">
      <dt>Item</dt><dd><b>${esc(item.item_name)}</b></dd>
      <dt>Category</dt><dd>${esc(item.category)}</dd>
      <dt>Description</dt><dd>${esc(item.description)}</dd>
      <dt>Location lost</dt><dd>${esc(item.location)}</dd>
      <dt>Date lost</dt><dd>${esc(fmtDate(item.date_lost))}</dd>
      <dt>Reported by</dt><dd>${esc(item.reporter_name)} (${esc(item.reporter_username)})</dd>
      <dt>Status</dt><dd>${statusPill(item.status)}</dd>
      ${item.notes ? `<dt>Notes</dt><dd>${esc(item.notes)}</dd>` : ''}
      ${match ? `<dt>Matched with</dt><dd>Found item #${match.id}: <b>${esc(match.item_name)}</b> (found at ${esc(match.location_found)}, ${esc(fmtDate(match.date_found))}, status ${statusPill(match.status)})</dd>` : ''}
    </dl>
    <button class="btn ghost" onclick="closeModal()">Close</button>`);
}

/* ---------------- found items view ---------------- */
async function viewFound() {
  const status = $('#found-status')?.value || '';
  $('#main').innerHTML = `
    <div class="view-head"><div><h2>Found Items</h2>
      <p class="muted">${['admin', 'staff'].includes(state.user.role)
        ? 'Items in custody and their workflow status: reported &rsaquo; matched &rsaquo; claimed &rsaquo; verified &rsaquo; released (or unclaimed &rsaquo; disposed)'
        : 'Browse items turned in to the Lost & Found office; claim yours if you see it'}</p></div>
      ${['admin', 'staff'].includes(state.user.role) ? '<button class="btn primary" id="new-found">+ Record found item</button>' : ''}</div>
    <div class="card" style="display:flex;gap:.6rem;align-items:center;flex-wrap:wrap">
      <label style="font-weight:600;font-size:.84rem">Filter status:</label>
      <select id="found-status" style="width:auto;padding:.35rem">
        <option value="">All</option>
        ${['reported', 'matched', 'claimed', 'verified', 'released', 'unclaimed', 'disposed'].map(s => `<option ${s === status ? 'selected' : ''}>${s}</option>`).join('')}
      </select></div>
    <div class="card table-scroll" id="found-table"><p class="muted">Loading...</p></div>`;
  if (['admin', 'staff'].includes(state.user.role)) $('#new-found').addEventListener('click', foundItemForm);
  $('#found-status').addEventListener('change', viewFound);
  const { items } = await api('/found' + (status ? '?status=' + status : ''));
  $('#found-table').innerHTML = `
    <table><thead><tr><th>#</th><th>Item</th><th>Category</th><th>Found at</th><th>Date found</th><th>Status</th><th>Actions</th></tr></thead><tbody>
    ${items.length === 0 ? '<tr><td colspan="7" class="muted">No found items.</td></tr>' :
      items.map(i => `<tr>
        <td>${i.id}</td><td><b>${esc(i.item_name)}</b><br><span class="muted">${esc(i.description.slice(0, 55))}${i.description.length > 55 ? '...' : ''}</span></td>
        <td>${esc(i.category)}</td><td>${esc(i.location_found)}</td><td>${esc(fmtDate(i.date_found))}</td>
        <td>${statusPill(i.status)}</td>
        <td class="actions-cell">
          <button class="btn small ghost" data-act="view" data-id="${i.id}">View</button>
          ${state.user.role === 'student' && ['reported', 'matched'].includes(i.status)
            ? `<button class="btn small primary" data-act="claim" data-id="${i.id}" data-name="${esc(i.item_name)}">This is mine</button>` : ''}
          ${['admin', 'staff'].includes(state.user.role) && i.status === 'reported'
            ? `<button class="btn small primary" data-act="match" data-id="${i.id}">Match</button>` : ''}
        </td></tr>`).join('')}
    </tbody></table>`;
  $('#found-table').querySelectorAll('button[data-act]').forEach(b => b.addEventListener('click', () => {
    const id = b.dataset.id;
    if (b.dataset.act === 'view') foundDetail(id);
    else if (b.dataset.act === 'claim') claimForm(id, b.dataset.name);
    else if (b.dataset.act === 'match') matchPicker(id);
  }));
}

async function foundDetail(id) {
  const { item, match, claims } = await api('/found/' + id);
  const staff = ['admin', 'staff'].includes(state.user.role);
  modal(`
    <h3>Found item #${item.id}</h3>
    ${flowDiagram(item.status)}
    <dl class="kv" style="margin-top:.7rem">
      <dt>Item</dt><dd><b>${esc(item.item_name)}</b></dd>
      <dt>Category</dt><dd>${esc(item.category)}</dd>
      <dt>Description</dt><dd>${esc(item.description)}</dd>
      <dt>Location found</dt><dd>${esc(item.location_found)}</dd>
      <dt>Date found</dt><dd>${esc(fmtDate(item.date_found))}</dd>
      <dt>Recorded by</dt><dd>${esc(item.recorder_name)}</dd>
      ${item.storage_note ? `<dt>Storage</dt><dd>${esc(item.storage_note)}</dd>` : ''}
      <dt>Status</dt><dd>${statusPill(item.status)}</dd>
      ${match ? `<dt>Matched lost report</dt><dd>#${match.id} "${esc(match.item_name)}" by ${esc(match.reporter_name)}</dd>` : ''}
    </dl>
    ${staff ? `<h3 style="margin:.6rem 0 .4rem">Workflow actions</h3>
      <div class="actions-cell" id="wf-actions">
        ${item.status === 'reported' ? '<button class="btn small primary" data-s="matched-help">Match to a lost report</button>' : ''}
        ${item.status === 'matched' ? '<button class="btn small ghost" data-s="claimed">Await claim</button>' : ''}
        ${item.status === 'claimed' ? '<button class="btn small primary" data-s="verified">Verify ownership</button>' : ''}
        ${item.status === 'verified' ? '<button class="btn small primary" data-s="released">Release item</button>' : ''}
        ${['reported', 'matched', 'claimed'].includes(item.status) ? '<button class="btn small danger" data-s="unclaimed">Mark unclaimed</button>' : ''}
        ${item.status === 'unclaimed' ? '<button class="btn small danger" data-s="disposed">Dispose</button>' : ''}
      </div><div class="muted" style="margin-top:.35rem">Unclaimed / Disposed are handled here for items that are never matched or claimed.</div>` : ''}
    ${claims.length ? `<h3 style="margin:.8rem 0 .4rem">Claims (${claims.length})</h3>
      <table><thead><tr><th>Claimant</th><th>Proof</th><th>Status</th><th>Filed</th></tr></thead><tbody>
      ${claims.map(c => `<tr><td>${esc(c.claimant_name)}</td><td>${esc(c.proof_details.slice(0, 70))}</td><td>${statusPill(c.status)}</td><td>${esc(fmtDT(c.claimed_at))}</td></tr>`).join('')}
      </tbody></table>` : ''}
    <div style="margin-top:.9rem"><button class="btn ghost" onclick="closeModal()">Close</button></div>`);

  $('#wf-actions')?.querySelectorAll('button[data-s]').forEach(b => b.addEventListener('click', async () => {
    const s = b.dataset.s;
    if (s === 'matched-help') { closeModal(); return matchPicker(item.id); }
    if (s === 'claimed') { toast('Item stays "matched" until a claim is filed.'); return; }
    if (s === 'released') {
      const name = prompt('Release item to (full name / claimant):', match ? match.reporter_name : '');
      if (name === null) return;
      await api(`/found/${item.id}/status`, { method: 'POST', body: { status: 'released', releasedTo: name } });
    } else {
      const remarks = prompt(`Remarks for moving to "${s}":`, '') || '';
      await api(`/found/${item.id}/status`, { method: 'POST', body: { status: s, remarks } });
    }
    closeModal(); toast(`Status updated to ${s}.`); viewFound(); refreshNotifs();
  }));
}

/* ---------------- matching ---------------- */
async function matchPicker(foundId) {
  const { found, candidates } = await api('/matches/candidates/' + foundId);
  modal(`
    <h3>Match found item #${found.id}: ${esc(found.item_name)}</h3>
    <p class="muted" style="margin-bottom:.6rem">Found at ${esc(found.location_found)} on ${esc(fmtDate(found.date_found))} — category <b>${esc(found.category)}</b>.
    Candidate open lost reports below share the same category.</p>
    ${candidates.length === 0 ? '<p class="muted">No open lost reports in this category. Record the report first or close this item as unclaimed later.</p>' : `
    <table><thead><tr><th>#</th><th>Reported by</th><th>Item</th><th>Lost at / on</th><th></th></tr></thead><tbody>
    ${candidates.map(c => `<tr><td>${c.id}</td><td>${esc(c.reporter_name)}${c.student_no ? '<br><span class="muted">' + esc(c.student_no) + '</span>' : ''}</td>
      <td><b>${esc(c.item_name)}</b><br><span class="muted">${esc(c.description.slice(0, 60))}</span></td>
      <td>${esc(c.location)}<br><span class="muted">${esc(fmtDate(c.date_lost))}</span></td>
      <td><button class="btn small primary" data-lr="${c.id}" data-conf="exact">Match</button></td></tr>`).join('')}
    </tbody></table>`}
    <div style="margin-top:.9rem"><button class="btn ghost" onclick="closeModal()">Cancel</button></div>`);
  modal().querySelectorAll('button[data-lr]').forEach(b => b.addEventListener('click', async () => {
    try {
      await api('/matches', { method: 'POST', body: { lostReportId: Number(b.dataset.lr), foundItemId: Number(foundId), confidence: b.dataset.conf } });
      closeModal(); toast('Items matched. The reporter has been notified.'); viewFound(); refreshNotifs();
    } catch (ex) { toast(ex.message, true); }
  }));
}

async function viewMatching() {
  $('#main').innerHTML = `
    <div class="view-head"><div><h2>Matching</h2>
      <p class="muted">Pair open lost reports with reported found items. Reporters are notified on every match.</p></div></div>
    <div class="card table-scroll"><p class="muted">Loading...</p></div>`;
  const { matches } = await api('/matches');
  $('#main .card').innerHTML = `
    <table><thead><tr><th>#</th><th>Found item</th><th>Lost report</th><th>Reporter</th><th>Matched by</th><th>Matched at</th><th>Current status</th></tr></thead><tbody>
    ${matches.length === 0 ? '<tr><td colspan="7" class="muted">No matches yet. Match items from the Found Items view.</td></tr>' :
      matches.map(m => `<tr><td>${m.id}</td>
        <td>#${m.found_item_id} <b>${esc(m.found_name)}</b><br><span class="muted">found at ${esc(m.location_found)} ${esc(fmtDate(m.date_found))}</span></td>
        <td>#${m.lost_report_id} <b>${esc(m.lost_name)}</b><br><span class="muted">lost ${esc(fmtDate(m.date_lost))}</span></td>
        <td>${esc(m.reporter_name)}</td><td>${esc(m.matched_by_name)}</td><td>${esc(fmtDT(m.matched_at))}</td>
        <td>${statusPill(m.found_status)}</td></tr>`).join('')}
    </tbody></table>`;
}

/* ---------------- claims ---------------- */
function claimForm(foundId, name) {
  modal(`
    <h3>Claim "${esc(name)}" (Found #${foundId})</h3>
    <form id="claim-form">
      <div class="field"><label>Proof of ownership (describe details only you would know)</label>
        <textarea name="proofDetails" required placeholder="e.g. Sticker on the back, engraved initials, screen wallpaper, contents..."></textarea></div>
      <div class="field"><label>Contact info</label><input name="contactInfo" placeholder="Email / mobile no."></div>
      <button class="btn primary" type="submit">Submit claim</button>
      <div class="form-err hidden"></div>
    </form>`);
  $('#claim-form').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, err = $('.form-err', f);
    try {
      await api('/claims', { method: 'POST', body: { foundItemId: Number(foundId), ...Object.fromEntries(new FormData(f).entries()) } });
      closeModal(); toast('Claim submitted. Staff will review and verify your ownership.'); go('claims'); refreshNotifs();
    } catch (ex) { err.textContent = ex.message; err.classList.remove('hidden'); }
  });
}

async function viewClaims() {
  const staff = ['admin', 'staff'].includes(state.user.role);
  $('#main').innerHTML = `
    <div class="view-head"><div><h2>Claims</h2>
      <p class="muted">${staff ? 'Review, verify (approve) or reject ownership claims' : 'Your submitted claims and their status'}</p></div></div>
    <div class="card table-scroll"><p class="muted">Loading...</p></div>`;
  const { claims } = await api('/claims');
  $('#main .card').innerHTML = `
    <table><thead><tr><th>#</th><th>Found item</th><th>Claimant</th><th>Proof of ownership</th><th>Filed</th><th>Claim status</th><th>Item status</th>${staff ? '<th>Actions</th>' : ''}</tr></thead><tbody>
    ${claims.length === 0 ? `<tr><td colspan="8" class="muted">No claims${staff ? '' : ' yet. Claim items from the Found Items view'}.</td></tr>` :
      claims.map(c => `<tr><td>${c.id}</td>
        <td>#${c.found_item_id} <b>${esc(c.item_name)}</b><br><span class="muted">${esc(c.category)}, found ${esc(fmtDate(c.date_found))}</span></td>
        <td>${esc(c.claimant_name)}${c.student_no ? '<br><span class="muted">' + esc(c.student_no) + '</span>' : ''}</td>
        <td>${esc(c.proof_details.slice(0, 80))}${c.proof_details.length > 80 ? '...' : ''}</td>
        <td>${esc(fmtDT(c.claimed_at))}</td><td>${statusPill(c.status)}</td><td>${statusPill(c.item_status)}</td>
        ${staff ? `<td class="actions-cell">${c.status === 'pending' ? `
          <button class="btn small primary" data-act="approve" data-id="${c.id}">Verify</button>
          <button class="btn small danger" data-act="reject" data-id="${c.id}">Reject</button>` :
          `<span class="muted">decided</span>`}</td>` : ''}</tr>`).join('')}
    </tbody></table>`;
  $('#main').querySelectorAll('button[data-act]').forEach(b => b.addEventListener('click', async () => {
    const remarks = prompt(`Remarks for ${b.dataset.act === 'approve' ? 'verifying (approving)' : 'rejecting'} this claim:`, '') || '';
    try {
      await api(`/claims/${b.dataset.id}/decision`, { method: 'POST', body: { decision: b.dataset.act === 'approve' ? 'approved' : 'rejected', remarks } });
      toast(`Claim ${b.dataset.act === 'approve' ? 'approved and item verified' : 'rejected'}. The claimant has been notified.`);
      viewClaims(); refreshNotifs();
    } catch (ex) { toast(ex.message, true); }
  }));
}

/* ---------------- reports ---------------- */
async function viewReports() {
  $('#main').innerHTML = `
    <div class="view-head"><div><h2>Reports</h2><p class="muted">Operational summary and downloadable register</p></div>
      <a class="btn primary" href="/api/reports/found-csv" download>Export found items (CSV)</a></div>
    <p class="muted">Loading...</p>`;
  const d = await api('/dashboard');
  const rows = [['Found items recorded', d.totals.foundItems], ['Lost reports filed', d.totals.lostReports],
    ['Items currently in custody', d.totals.inCustody], ['Items released to owners', d.totals.released],
    ['Open lost reports', d.totals.openLost], ['Pending claims', d.totals.pendingClaims],
    ['Avg days found-to-released', d.avgResolutionDays ?? 'n/a']];
  $('#main').innerHTML = `
    <div class="view-head"><div><h2>Reports</h2><p class="muted">Operational summary and downloadable register</p></div>
      <a class="btn primary" href="/api/reports/found-csv" download>Export found items (CSV)</a></div>
    <div class="grid cols2">
      <div class="card"><h3>Summary</h3>
        <table><tbody>${rows.map(([k, v]) => `<tr><td>${k}</td><td style="text-align:right"><b>${v}</b></td></tr>`).join('')}</tbody></table></div>
      <div class="card"><h3>Status distribution (found items)</h3>
        <table><tbody>
        ${['reported', 'matched', 'claimed', 'verified', 'released', 'unclaimed', 'disposed'].map(s =>
          `<tr><td>${statusPill(s)}</td><td style="text-align:right"><b>${d.statusCounts[s] || 0}</b></td></tr>`).join('')}
        </tbody></table></div>
    </div>
    <div class="card"><h3>Monthly report (last 6 months)</h3>
      <table><thead><tr><th>Month</th><th>Found recorded</th><th>Lost reported</th><th>Released</th></tr></thead><tbody>
      ${d.monthly.length === 0 ? '<tr><td colspan="4" class="muted">No data.</td></tr>' :
        d.monthly.map(m => `<tr><td>${esc(m.month)}</td><td>${m.found}</td><td>${m.lost}</td><td>${m.released}</td></tr>`).join('')}
      </tbody></table></div>
    <div class="card"><h3>Category breakdown</h3>
      <table><thead><tr><th>Category</th><th>Found</th><th>Lost</th></tr></thead><tbody>
      ${d.categories.map(c => `<tr><td>${esc(c.category)}</td><td>${c.found}</td><td>${c.lost}</td></tr>`).join('')}
      </tbody></table></div>`;
}

/* ---------------- activity log ---------------- */
async function viewActivity() {
  $('#main').innerHTML = `
    <div class="view-head"><div><h2>Activity Log / Audit Trail</h2>
      <p class="muted">Every login, transaction, status change and administrative action, newest first (last 500 entries)</p></div></div>
    <div class="card" style="display:flex;gap:.6rem;align-items:center;flex-wrap:wrap">
      <input id="act-user" placeholder="Filter by username" style="width:180px;padding:.4rem">
      <input id="act-action" placeholder="Filter by action (e.g. MATCH)" style="width:220px;padding:.4rem">
      <button class="btn ghost" id="act-filter">Apply filter</button>
      <button class="btn ghost" id="act-clear">Clear</button></div>
    <div class="card table-scroll"><p class="muted">Loading...</p></div>`;
  const load = async () => {
    const u = $('#act-user').value.trim(), a = $('#act-action').value.trim();
    const q = [];
    if (u) q.push('user=' + encodeURIComponent(u));
    if (a) q.push('action=' + encodeURIComponent(a));
    const { entries } = await api('/activity' + (q.length ? '?' + q.join('&') : ''));
    $('#main .card.table-scroll').innerHTML = `
      <table><thead><tr><th>#</th><th>When</th><th>User</th><th>Role</th><th>Action</th><th>Entity</th><th>Details</th></tr></thead><tbody>
      ${entries.length === 0 ? '<tr><td colspan="7" class="muted">No matching activity.</td></tr>' :
        entries.map(e => `<tr><td>${e.id}</td><td>${esc(fmtDT(e.created_at))}</td>
          <td>${esc(e.username || 'system')}</td><td>${esc(e.role || '-')}</td>
          <td><b>${esc(e.action)}</b></td><td>${esc(e.entity_type || '')}${e.entity_id ? ' #' + e.entity_id : ''}</td>
          <td>${esc(e.details || '')}</td></tr>`).join('')}
      </tbody></table>`;
  };
  $('#act-filter').addEventListener('click', load);
  $('#act-clear').addEventListener('click', () => { $('#act-user').value = ''; $('#act-action').value = ''; load(); });
  load();
}

/* ---------------- user management ---------------- */
async function viewUsers() {
  $('#main').innerHTML = `
    <div class="view-head"><div><h2>User Management</h2><p class="muted">Create accounts, reset passwords, activate or deactivate users</p></div>
      <button class="btn primary" id="new-user">+ Add user</button></div>
    <div class="card table-scroll"><p class="muted">Loading...</p></div>`;
  $('#new-user').addEventListener('click', () => {
    modal(`
      <h3>Add user</h3>
      <form id="user-form">
        <div class="field"><label>Username</label><input name="username" required pattern="[a-zA-Z0-9._-]{3,30}"></div>
        <div class="field"><label>Password (min 6 chars)</label><input name="password" type="password" required minlength="6"></div>
        <div class="field"><label>Role</label><select name="role"><option value="student">Student</option><option value="staff">Staff</option><option value="admin">Admin</option></select></div>
        <div class="field"><label>Full name</label><input name="fullName" required></div>
        <div class="field"><label>Email (optional)</label><input name="email" type="email"></div>
        <div class="field"><label>Student no. (students, optional)</label><input name="studentNo"></div>
        <div class="field"><label>Department (optional)</label><input name="department"></div>
        <button class="btn primary" type="submit">Create account</button>
        <div class="form-err hidden"></div>
      </form>`);
    $('#user-form').addEventListener('submit', async e => {
      e.preventDefault();
      const f = e.target, err = $('.form-err', f);
      try {
        await api('/users', { method: 'POST', body: Object.fromEntries(new FormData(f).entries()) });
        closeModal(); toast('User created.'); viewUsers();
      } catch (ex) { err.textContent = ex.message; err.classList.remove('hidden'); }
    });
  });
  const { users } = await api('/users');
  $('#main .card').innerHTML = `
    <table><thead><tr><th>ID</th><th>Username</th><th>Name</th><th>Role</th><th>Department</th><th>Status</th><th>Actions</th></tr></thead><tbody>
    ${users.map(u => `<tr><td>${u.id}</td><td><b>${esc(u.username)}</b></td><td>${esc(u.full_name)}</td>
      <td><span class="role-pill" style="background:#eef2f5;color:#1c2b36">${esc(u.role)}</span></td>
      <td>${esc(u.department || '-')}</td><td>${u.active ? '<span class="status s-released">active</span>' : '<span class="status s-disposed">inactive</span>'}</td>
      <td class="actions-cell">
        <button class="btn small ghost" data-act="pw" data-id="${u.id}" data-u="${esc(u.username)}">Reset password</button>
        ${u.id !== state.user.id ? `<button class="btn small ${u.active ? 'danger' : 'ghost'}" data-act="toggle" data-id="${u.id}">${u.active ? 'Deactivate' : 'Activate'}</button>` : ''}
      </td></tr>`).join('')}
    </tbody></table>`;
  $('#main').querySelectorAll('button[data-act]').forEach(b => b.addEventListener('click', async () => {
    if (b.dataset.act === 'pw') {
      const pw = prompt(`New password for "${b.dataset.u}" (min 6 chars):`);
      if (!pw) return;
      await api(`/users/${b.dataset.id}/password`, { method: 'POST', body: { password: pw } });
      toast('Password reset. Their sessions were signed out.');
    } else {
      await api(`/users/${b.dataset.id}/toggle`, { method: 'POST' });
      toast('Account updated.');
    }
    viewUsers();
  }));
}

/* ---------------- boot ---------------- */
document.addEventListener('DOMContentLoaded', async () => {
  try {
    const me = await api('/auth/me');
    state.user = me.user;
  } catch { location.href = '/'; return; }

  $('#user-name').textContent = state.user.fullName;
  $('#user-role').textContent = state.user.role;
  $('#avatar').textContent = state.user.fullName.split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase();
  const meta = await api('/meta');
  state.categories = meta.categories;

  renderSidebar();
  go('dashboard');
  refreshNotifs();
  state.notifTimer = setInterval(refreshNotifs, 15000);

  $('#bell-btn').addEventListener('click', () => $('#notif-panel').classList.toggle('hidden'));
  document.addEventListener('click', e => {
    if (!$('#notif-panel').contains(e.target) && !$('#bell-btn').contains(e.target)) {
      $('#notif-panel').classList.add('hidden');
    }
  });
  $('#logout-btn').addEventListener('click', async () => {
    await api('/auth/logout', { method: 'POST' });
    clearInterval(state.notifTimer);
    location.href = '/';
  });
});