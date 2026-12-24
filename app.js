'use strict';
const $ = s => document.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
// Local date (not toISOString) so Dhaka mornings never show yesterday's date.
const today = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
const thisMonth = () => today().slice(0, 7);
const bn = n => String(n).replace(/\d/g, d => '০১২৩৪৫৬৭৮৯'[d]);
const enDigits = s => String(s == null ? '' : s).replace(/[০-৯]/g, d => '0123456789'['০১২৩৪৫৬৭৮৯'.indexOf(d)]);
const taka = n => '৳' + bn(Number(n).toLocaleString('en-US'));
const uid = () => (window.crypto && crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

function waLink(phone, text) {
  if (!phone) return null;
  let p = String(phone).replace(/\D/g, '');
  if (!p) return null;
  if (p.startsWith('0')) p = '88' + p;
  else if (p.length === 10 && !p.startsWith('88')) p = '880' + p;
  return 'https://wa.me/' + p + '?text=' + encodeURIComponent(text);
}

const WEEKDAYS = [
  { i: 6, s: 'শনি' },
  { i: 0, s: 'রবি' },
  { i: 1, s: 'সোম' },
  { i: 2, s: 'মঙ্গল' },
  { i: 3, s: 'বুধ' },
  { i: 4, s: 'বৃহঃ' },
  { i: 5, s: 'শুক্র' }
];
const dayLabel = i => (WEEKDAYS.find(d => d.i === i) || {}).s || '';
const daysLabel = arr => (Array.isArray(arr) && arr.length) ? WEEKDAYS.filter(d => arr.includes(d.i)).map(d => d.s).join('-') : '';
const weekdayOf = dateStr => { const [y, m, d] = dateStr.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); };

let db, S = [], A = [], P = [], E = [], X = [];
let tab = 'dash', editId = null, ledgerId = null, receiptId = null;
let attDate = today(), attBatch = 'all', attRoutineOnly = false, attSummaryOpen = false;
let payMonth = thisMonth(), repMonth = thisMonth();
let stuSearch = '', paySearch = '', stuFilter = 'all', stuFormOpen = false, examFormOpen = false, expFormOpen = false, noteFormOpen = false;
let payShowInactive = false, payOverviewOpen = false, repOpen = false, dataOpen = false;
let pinInput = '', pinErr = false, pinIntroDone = false, pinOffOpen = false, bakAlertDismissed = false;
let batchExamOpen = false, batchExamBatch = 'all';

function getTutorName() {
  try { return (localStorage.getItem('tutorName') || '').trim(); } catch (e) { return ''; }
}
function setTutorName(name) {
  try {
    const v = String(name || '').trim();
    if (v) localStorage.setItem('tutorName', v);
    else localStorage.removeItem('tutorName');
  } catch (e) { /* storage blocked */ }
}

function hashPin(pin) {
  let h = 2166136261;
  const s = 'tuition:' + String(pin);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return 'p1:' + (h >>> 0).toString(36);
}
function getStoredPin() {
  try { return localStorage.getItem('tuitionPin') || ''; } catch (e) { return ''; }
}
function setStoredPin(hash) {
  try {
    if (hash) localStorage.setItem('tuitionPin', hash);
    else localStorage.removeItem('tuitionPin');
  } catch (e) { /* storage blocked */ }
}
let appLocked = Boolean(getStoredPin());

const toast = m => { const t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => { t.hidden = true; }, 2400); };
const safe = fn => async (...a) => { try { await fn(...a); } catch (err) { console.error(err); toast('সমস্যা হয়েছে: ' + ((err && err.message) || err)); } };

/* ---------- storage ---------- */
function openDb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('tuition-db', 3);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains('students')) d.createObjectStore('students', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('attendance')) d.createObjectStore('attendance', { keyPath: 'key' });
      if (!d.objectStoreNames.contains('payments')) d.createObjectStore('payments', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('exams')) d.createObjectStore('exams', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('expenses')) d.createObjectStore('expenses', { keyPath: 'id' });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
function tx(store, mode, fn) {
  return new Promise((res, rej) => {
    const t = db.transaction(store, mode);
    const q = fn(t.objectStore(store));
    let out;
    if (q) q.onsuccess = () => { out = q.result; };
    t.oncomplete = () => res(out);
    t.onerror = t.onabort = () => rej(t.error);
  });
}
const getAll = s => tx(s, 'readonly', o => o.getAll());
const put = (s, v) => tx(s, 'readwrite', o => o.put(v));
const del = (s, k) => tx(s, 'readwrite', o => o.delete(k));

function multi(fn) {
  return new Promise((res, rej) => {
    const t = db.transaction(['students', 'attendance', 'payments', 'exams', 'expenses'], 'readwrite');
    fn(t.objectStore('students'), t.objectStore('attendance'), t.objectStore('payments'), t.objectStore('exams'), t.objectStore('expenses'));
    t.oncomplete = () => res();
    t.onerror = t.onabort = () => rej(t.error);
  });
}
function removeStudent(id) {
  return multi((s, a, p, e) => {
    s.delete(id);
    A.filter(x => x.studentId === id).forEach(x => a.delete(x.key));
    P.filter(x => x.studentId === id).forEach(x => p.delete(x.id));
    E.filter(x => x.studentId === id).forEach(x => e.delete(x.id));
  });
}
function importAll(d) {
  const okS = x => x && typeof x.id === 'string' && typeof x.name === 'string' && Number.isInteger(x.fee) && x.fee >= 0;
  const okA = x => x && typeof x.key === 'string' && typeof x.studentId === 'string' && typeof x.date === 'string' && (x.status === 'p' || x.status === 'a');
  const okP = x => x && typeof x.id === 'string' && typeof x.studentId === 'string' && /^\d{4}-\d{2}$/.test(x.month) && Number.isInteger(x.amount) && x.amount > 0 && typeof x.paidAt === 'string';
  const okE = x => x && typeof x.id === 'string' && typeof x.studentId === 'string' && typeof x.title === 'string' && typeof x.date === 'string' && typeof x.marks === 'number' && typeof x.total === 'number' && x.total > 0 && x.marks >= 0;
  const okX = x => x && typeof x.id === 'string' && typeof x.title === 'string' && /^\d{4}-\d{2}$/.test(x.month) && Number.isInteger(x.amount) && x.amount > 0 && typeof x.date === 'string';
  if (!d || d.app !== 'tuition' || !Array.isArray(d.students) || !Array.isArray(d.attendance) || !Array.isArray(d.payments)) throw new Error('এটি সঠিক ব্যাকআপ ফাইল নয়');
  if (!d.students.every(okS) || !d.attendance.every(okA) || !d.payments.every(okP)) throw new Error('ব্যাকআপ ফাইলের ডেটা ত্রুটিপূর্ণ');
  if (d.exams !== undefined && (!Array.isArray(d.exams) || !d.exams.every(okE))) throw new Error('ব্যাকআপ ফাইলের পরীক্ষার ডেটা ত্রুটিপূর্ণ');
  if (d.expenses !== undefined && (!Array.isArray(d.expenses) || !d.expenses.every(okX))) throw new Error('ব্যাকআপ ফাইলের খরচের ডেটা ত্রুটিপূর্ণ');
  const stu = d.students.map(x => ({
    id: x.id,
    name: x.name,
    joinDate: x.joinDate || (x.createdAt ? localDateStr(x.createdAt) : today()),
    cls: String(x.cls || ''),
    subject: String(x.subject || ''),
    batch: String(x.batch || ''),
    time: String(x.time || ''),
    days: Array.isArray(x.days) ? x.days.filter(n => Number.isInteger(n) && n >= 0 && n <= 6) : [],
    targetClasses: Number.isInteger(x.targetClasses) && x.targetClasses > 0 ? x.targetClasses : 0,
    note: String(x.note || ''),
    noteDate: String(x.noteDate || ''),
    notes: Array.isArray(x.notes) ? x.notes.filter(n => n && typeof n.text === 'string').map(n => ({ text: n.text, date: String(n.date || '') })) : (x.note ? [{ text: String(x.note), date: String(x.noteDate || '') }] : []),
    phone: String(x.phone || ''),
    gphone: String(x.gphone || ''),
    fee: x.fee,
    active: x.active !== false,
    createdAt: x.createdAt || Date.now()
  }));
  const ids = new Set(stu.map(x => x.id));
  const exams = Array.isArray(d.exams) ? d.exams : [];
  const expenses = Array.isArray(d.expenses) ? d.expenses : [];
  return multi((s, a, p, e, ex) => {
    s.clear(); a.clear(); p.clear(); e.clear(); ex.clear();
    stu.forEach(x => s.put(x));
    d.attendance.filter(x => ids.has(x.studentId)).forEach(x => a.put({ key: x.key, studentId: x.studentId, date: x.date, status: x.status }));
    d.payments.filter(x => ids.has(x.studentId)).forEach(x => p.put({
      id: x.id,
      studentId: x.studentId,
      month: x.month,
      amount: x.amount,
      method: String(x.method || 'ক্যাশ'),
      paidAt: x.paidAt
    }));
    exams.filter(x => ids.has(x.studentId)).forEach(x => e.put({
      id: x.id,
      studentId: x.studentId,
      title: x.title,
      marks: x.marks,
      total: x.total,
      date: x.date
    }));
    expenses.forEach(x => ex.put({
      id: x.id,
      title: x.title,
      amount: x.amount,
      month: x.month,
      date: x.date
    }));
  });
}

async function load() {
  [S, A, P, E, X] = await Promise.all([getAll('students'), getAll('attendance'), getAll('payments'), getAll('exams'), getAll('expenses')]);
  S.sort((a, b) => a.name.localeCompare(b.name, 'bn'));
  render();
}

/* ---------- helpers ---------- */
const paidOf = (id, m) => P.filter(p => p.studentId === id && p.month === m).reduce((a, p) => a + p.amount, 0);
const sname = id => (S.find(s => s.id === id) || {}).name || '?';
const attOf = (id, d) => A.find(a => a.key === id + '|' + d);
const empty = t => '<p class="mu" style="margin:8px 0">' + t + '</p>';

// ---------- export helpers ----------
function downloadCSV(filename, rows) {
  if (!rows || !rows.length) return toast('রপ্তানি করতে ডেটা নেই');
  const cols = Object.keys(rows[0]);
  const escCsv = v => {
    const s = String(v == null ? '' : v);
    if (/[",\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  };
  const lines = [cols.join(',')];
  rows.forEach(r => lines.push(cols.map(c => escCsv(r[c])).join(',')));
  const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' }); // BOM for Excel
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename + '.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast(filename + '.csv রপ্তানি করা হয়েছে');
}

function printSection(title, html) {
  const tName = getTutorName();
  const hdr = (tName ? '<div style="font-size:13px;color:#555;font-weight:700">' + esc(tName) + '</div>' : '') +
    '<h1>' + esc(title) + '</h1><small>তারিখ: ' + bn(today()) + '</small>';
  const isStandalone = window.matchMedia && window.matchMedia('(display-mode: standalone)').matches;
  const win = !isStandalone ? window.open('', '', 'width=800,height=800') : null;
  if (win && win.document) {
    win.document.write('<!doctype html><html lang="bn"><head><meta charset="utf-8"><title>' + esc(title) + '</title>' +
      '<style>body{font:14px/1.6 system-ui,sans-serif;padding:16px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #999;padding:5px 7px;text-align:left;font-size:12px}th{background:#eee}h1{font-size:18px;margin:2px 0 6px}h2{font-size:15px;margin:14px 0 6px}small{color:#666}</style></head><body>' +
      hdr + html + '</body></html>');
    win.document.close();
    win.focus();
    setTimeout(() => { win.print(); }, 350);
    return;
  }
  const pa = $('#print-area');
  if (!pa) return window.print();
  pa.innerHTML = hdr + html;
  document.body.classList.add('printing-section');
  const cleanup = () => {
    document.body.classList.remove('printing-section');
    pa.innerHTML = '';
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);
  setTimeout(() => {
    window.print();
    setTimeout(cleanup, 1000);
  }, 100);
}

function shiftDateStr(dateStr, deltaDays) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.getUTCFullYear() + '-' + pad(dt.getUTCMonth() + 1) + '-' + pad(dt.getUTCDate());
}

function localDateStr(ts) {
  const d = new Date(ts);
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}

function daysBetween(startDate, endDate) {
  if (!startDate || !endDate) return null;
  const [y, m, d] = startDate.split('-').map(Number);
  const [ty, tm, td] = endDate.split('-').map(Number);
  const start = Date.UTC(y, m - 1, d);
  const end = Date.UTC(ty, tm - 1, td);
  if (isNaN(start) || isNaN(end) || start > end) return null;
  return Math.floor((end - start) / 86400000);
}

function daysStudying(joinDate, createdAt) {
  const jd = joinDate || (createdAt ? localDateStr(createdAt) : '');
  const diff = daysBetween(jd, today());
  return diff === null ? 0 : diff + 1;
}

function joinMonthOf(s) {
  if (s.joinDate && /^\d{4}-\d{2}/.test(s.joinDate)) return s.joinDate.slice(0, 7);
  if (s.createdAt) return localDateStr(s.createdAt).slice(0, 7);
  return '';
}

function isEnrolledInMonth(s, m) {
  const jm = joinMonthOf(s);
  return !jm || jm <= m;
}

function prevMonthStr(ym) {
  let [y, m] = ym.split('-').map(Number);
  m -= 1;
  if (m < 1) { m = 12; y -= 1; }
  return y + '-' + pad(m);
}

function nextMonthStr(ym) {
  let [y, m] = ym.split('-').map(Number);
  m += 1;
  if (m > 12) { m = 1; y += 1; }
  return y + '-' + pad(m);
}

function prevDuesList() {
  const curM = thisMonth();
  const lastM = prevMonthStr(curM);
  const out = [];

  S.forEach(s => {
    if (s.fee <= 0) return;
    const jm = joinMonthOf(s);
    const createdM = s.createdAt ? localDateStr(s.createdAt).slice(0, 7) : curM;
    const actMonths = [
      createdM,
      ...P.filter(p => p.studentId === s.id).map(p => p.month),
      ...A.filter(a => a.studentId === s.id).map(a => a.date.slice(0, 7))
    ].filter(m => /^\d{4}-\d{2}$/.test(m));

    let startM = actMonths.sort()[0] || curM;
    if (jm && jm > startM) startM = jm;
    if (startM > lastM) return;

    let m = startM, guard = 0;
    while (m <= lastM && guard++ < 36) {
      const pd = paidOf(s.id, m);
      const due = s.fee - pd;
      if (due > 0 && (s.active || pd > 0)) {
        out.push({ s, month: m, due });
      }
      m = nextMonthStr(m);
    }
  });

  return out.sort((a, b) => b.month.localeCompare(a.month) || a.s.name.localeCompare(b.s.name, 'bn'));
}

function classCycleProgress(s) {
  if (!s || !s.targetClasses || s.targetClasses <= 0) return null;
  const pays = P.filter(p => p.studentId === s.id).sort((a, b) => b.paidAt.localeCompare(a.paidAt));
  const lastPaidAt = pays.length ? pays[0].paidAt : '';
  const done = A.filter(a => a.studentId === s.id && a.status === 'p' && (!lastPaidAt || a.date > lastPaidAt)).length;
  return { done, target: s.targetClasses, ready: done >= s.targetClasses };
}

function attFilteredStudents() {
  let list = S.filter(s => s.active);
  if (attBatch !== 'all') list = list.filter(s => (s.batch || '') === attBatch);
  if (attRoutineOnly) {
    const w = weekdayOf(attDate);
    list = list.filter(s => Array.isArray(s.days) && s.days.includes(w));
  }
  return list;
}

/* ---------- views ---------- */
function vDash() {
  const m = thisMonth(), d = today(), act = S.filter(s => s.active);
  const wday = weekdayOf(d);
  const billable = S.filter(s => (s.active && isEnrolledInMonth(s, m)) || paidOf(s.id, m) > 0);
  const exp = billable.reduce((a, s) => a + s.fee, 0);
  const coll = P.filter(p => p.month === m).reduce((a, p) => a + p.amount, 0);
  const spent = X.filter(x => x.month === m).reduce((a, x) => a + x.amount, 0);
  const dues = billable.map(s => ({ s, due: s.fee - paidOf(s.id, m) })).filter(x => x.due > 0);
  const dueT = dues.reduce((a, x) => a + x.due, 0);
  const prevDues = prevDuesList();
  const prevDueT = prevDues.reduce((a, x) => a + x.due, 0);
  const pr = act.filter(s => (attOf(s.id, d) || {}).status === 'p').length;
  const ab = act.filter(s => (attOf(s.id, d) || {}).status === 'a').length;
  const un = act.length - pr - ab;

  const hasAnyRoutine = act.some(s => Array.isArray(s.days) && s.days.length > 0);
  const todayRoutine = act.filter(s => Array.isArray(s.days) && s.days.includes(wday))
    .sort((a, b) => (a.time || '').localeCompare(b.time || '') || a.name.localeCompare(b.name, 'bn'));
  const targetReady = act.map(s => ({ s, cyc: classCycleProgress(s) })).filter(x => x.cyc && x.cyc.ready);

  let backupAlert = '';
  if (!bakAlertDismissed && (S.length > 0 || P.length > 0)) {
    let lastBak = '';
    try { lastBak = localStorage.getItem('lastBackup') || ''; } catch (e) { /* ignore */ }
    const bakDays = lastBak ? daysBetween(lastBak, d) : null;
    if (!lastBak || bakDays === null || bakDays >= 7) {
      const msg = !lastBak
        ? 'এখনো কোনো ব্যাকআপ নেওয়া হয়নি। ডেটা সুরক্ষিত রাখতে সেভ করুন।'
        : 'শেষ ব্যাকআপ ' + bn(bakDays) + ' দিন আগে নেওয়া হয়েছিল।';
      backupAlert = '<div class="alert-banner">' +
        '<div class="alert-ico">💾</div>' +
        '<div class="alert-body"><b>ব্যাকআপ রিমাইন্ডার</b><small>' + msg + '</small></div>' +
        '<div class="alert-acts">' +
          '<button class="btn sm primary" data-act="exp">ব্যাকআপ নিন</button>' +
          '<button class="btn sm ghost" data-act="dismiss-bak" aria-label="পরে" title="আপাতত লুকান">✕</button>' +
        '</div>' +
      '</div>';
    }
  }

  return '<div class="hero-card">' +
      '<div class="hero-main">' +
        '<small>এ মাসে মোট বকেয়া</small>' +
        '<b class="' + (dueT > 0 ? 'no' : 'ok') + '">' + taka(dueT) + '</b>' +
        (prevDueT > 0 ? '<small style="margin-top:6px;margin-bottom:0;color:var(--no)">+ বিগত মাসের বকেয়া: ' + taka(prevDueT) + '</small>' : '') +
        (spent > 0 ? '<small style="margin-top:4px;margin-bottom:0">খরচ: ' + taka(spent) + ' • নিট আয়: <b style="display:inline;font-size:inherit" class="' + (coll - spent >= 0 ? 'ok' : 'no') + '">' + taka(coll - spent) + '</b></small>' : '') +
      '</div>' +
      '<div>' + (dueT > 0 ? '<span class="pill no">' + bn(dues.length) + ' জনের বাকি</span>' : '<span class="pill ok">সব পরিশোধিত ✨</span>') + '</div>' +
    '</div>' +
    '<div class="stats">' +
      '<div class="stat"><small>সক্রিয় স্টুডেন্ট</small><b>' + bn(act.length) + ' জন</b></div>' +
      '<div class="stat"><small>এ মাসে প্রাপ্য</small><b>' + taka(exp) + '</b></div>' +
      '<div class="stat"><small>এ মাসে আদায়</small><b class="ok">' + taka(coll) + '</b></div>' +
    '</div>' +
    backupAlert +
    '<section class="blk">' +
      '<h2>আজকের হাজিরা (' + bn(act.length) + ' জন)</h2>' +
      '<div class="acts" style="gap:6px">' +
        '<span class="pill ok">উপস্থিত ' + bn(pr) + '</span>' +
        '<span class="pill no">অনুপস্থিত ' + bn(ab) + '</span>' +
        (un > 0 ? '<span class="pill neutral">বাকি ' + bn(un) + '</span>' : '') +
      '</div>' +
    '</section>' +
    (hasAnyRoutine ? '<section class="blk">' +
      '<h2>আজকের রুটিন (' + dayLabel(wday) + 'বার)</h2>' +
      (todayRoutine.length ? todayRoutine.map(s => {
        const st = (attOf(s.id, d) || {}).status;
        const badge = st === 'p' ? '<span class="pill ok">উপস্থিত</span>' : st === 'a' ? '<span class="pill no">অনুপস্থিত</span>' : '<span class="pill neutral">বাকি</span>';
        return '<div class="line"><span><b style="cursor:pointer" data-act="ledger" data-id="' + esc(s.id) + '">' + esc(s.name) + '</b>' +
          '<small>' + esc([s.batch, s.time, s.cls].filter(Boolean).join(' • ') || 'সময় উল্লেখ নেই') + '</small></span>' +
          '<span class="acts">' + badge +
          (!st ? '<button class="btn sm okb" data-act="att-today-p" data-id="' + esc(s.id) + '">উপস্থিত</button>' +
            '<button class="btn sm nob" data-act="att-today-a" data-id="' + esc(s.id) + '">অনুপস্থিত</button>' : '') +
          '</span></div>';
      }).join('') : empty('আজ রুটিন অনুযায়ী কোনো ক্লাস নেই।')) +
    '</section>' : '') +
    (targetReady.length ? '<section class="blk" style="border-color:var(--hl)">' +
      '<h2 style="color:var(--warn)">🎯 টার্গেট ক্লাস পূর্ণ (' + bn(targetReady.length) + ')</h2>' +
      targetReady.map(x => {
        const phone = x.s.gphone || x.s.phone;
        const wa = phone ? waLink(phone, 'আসসালামু আলাইকুম। ' + x.s.name + '-এর ' + bn(x.cyc.done) + 'টি ক্লাস পূর্ণ হয়েছে। অনুগ্রহ করে টিউশন ফি (' + taka(x.s.fee) + ') পরিশোধের অনুরোধ রইল।') : null;
        return '<div class="line"><span><b style="cursor:pointer" data-act="ledger" data-id="' + esc(x.s.id) + '">' + esc(x.s.name) + '</b>' +
          '<small>ক্লাস: ' + bn(x.cyc.done) + '/' + bn(x.cyc.target) + ' দিন • ফি ' + taka(x.s.fee) + '</small></span>' +
          '<span class="acts">' +
          (wa ? '<a class="btn sm wa" target="_blank" href="' + wa + '">তাগিদ</a>' : '') +
          '<button class="btn sm primary" data-act="goto-pay" data-month="' + esc(m) + '">জমা নিন</button></span></div>';
      }).join('') +
    '</section>' : '') +
    (prevDues.length ? '<section class="blk" style="border-color:var(--no)">' +
      '<h2 class="no">বিগত মাসের বকেয়া (' + bn(prevDues.length) + ')</h2>' +
      prevDues.map(x => {
        const phone = x.s.gphone || x.s.phone;
        const wa = phone ? waLink(phone, 'আসসালামু আলাইকুম। ' + x.s.name + '-এর ' + bn(x.month) + ' মাসের বকেয়া টিউশন ফি ' + taka(x.due) + ' বাকি রয়েছে। অনুগ্রহ করে পরিশোধের অনুরোধ রইল।') : null;
        return '<div class="line"><span><b style="cursor:pointer" data-act="ledger" data-id="' + esc(x.s.id) + '">' + esc(x.s.name) + '</b>' +
          '<small>' + esc(bn(x.month)) + (x.s.cls ? ' • ' + esc(x.s.cls) : '') + '</small></span>' +
          '<span class="acts"><b class="no" style="font-size:15px">' + taka(x.due) + '</b>' +
          (wa ? '<a class="btn sm wa" target="_blank" href="' + wa + '">তাগিদ</a>' : '') +
          '<button class="btn sm primary" data-act="goto-pay" data-month="' + esc(x.month) + '">জমা নিন</button></span></div>';
      }).join('') +
    '</section>' : '') +
    '<section class="blk">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px">' +
        '<h2 style="margin:0">এ মাসের বকেয়ার তালিকা (' + bn(dues.length) + ')</h2>' +
        (dues.length ? '<button class="btn sm ghost" data-act="copy-dues">লিস্ট কপি</button>' : '') +
      '</div>' + (dues.length ? dues.map(x => {
      const phone = x.s.gphone || x.s.phone;
      const wa = phone ? waLink(phone, 'আসসালামু আলাইকুম। ' + x.s.name + '-এর ' + bn(m) + ' মাসের টিউশন ফি ' + taka(x.due) + ' বাকি রয়েছে। অনুগ্রহ করে সুবিধাজনক সময়ে পরিশোধের অনুরোধ রইল।') : null;
      return '<div class="line"><span><b style="cursor:pointer" data-act="ledger" data-id="' + esc(x.s.id) + '">' + esc(x.s.name) + '</b><small>' + esc(x.s.cls || 'ক্লাস উল্লেখ নেই') + '</small></span>' +
        '<span class="acts"><b class="no" style="font-size:15px">' + taka(x.due) + '</b>' +
        (wa ? '<a class="btn sm wa" target="_blank" href="' + wa + '">তাগিদ</a>' : '') +
        '<button class="btn sm ghost" data-act="ledger" data-id="' + esc(x.s.id) + '">খাতা</button></span></div>';
    }).join('') : empty('এ মাসে কারও বাকি নেই।')) + '</section>';
}

function avatarGrad(name) {
  const c = String(name || '?').trim().codePointAt(0) || 63;
  return 'grad-' + ((Math.abs(c) % 8) + 1);
}

function stuListHtml() {
  const q = stuSearch.trim().toLowerCase();
  let list = S;
  if (stuFilter === 'active') list = list.filter(s => s.active);
  else if (stuFilter === 'inactive') list = list.filter(s => !s.active);

  if (q) {
    list = list.filter(s =>
      (s.name || '').toLowerCase().includes(q) ||
      (s.cls || '').toLowerCase().includes(q) ||
      (s.subject || '').toLowerCase().includes(q) ||
      (s.batch || '').toLowerCase().includes(q) ||
      (s.phone || '').includes(q) ||
      (s.gphone || '').includes(q)
    );
  }

  if (!list.length) {
    return '<div class="empty-state">' +
      (q ? '<b>কোনো স্টুডেন্ট পাওয়া যায়নি।</b><p style="margin:4px 0 0;font-size:13px">অন্য কিওয়ার্ড চেষ্টা করুন অথবা ফিল্টার বদলুন।</p>' :
        '<b>এই ক্যাটাগরিতে কোনো স্টুডেন্ট নেই।</b><p style="margin:4px 0 0;font-size:13px">নতুন স্টুডেন্ট যোগ করার জন্য “নতুন স্টুডেন্ট যোগ করুন” বাটনে চাপুন।</p>') +
      '</div>';
  }

  const curM = thisMonth();
  return '<div class="stu-grid">' + list.map(s => {
    const grad = avatarGrad(s.name);
    const initial = (s.name || '?').trim().charAt(0).toUpperCase();
    const sched = [daysLabel(s.days), s.time].filter(Boolean).join(' • ');
    const cyc = s.active ? classCycleProgress(s) : null;
    const days = daysStudying(s.joinDate, s.createdAt);
    const due = s.fee - paidOf(s.id, curM);
    const pending = due > 0 ? '<span><span style="color:var(--no)">●</span> বাকি ' + taka(due) + '</span>' : '';
    const pCnt = A.filter(a => a.studentId === s.id && a.status === 'p').length;
    const aCnt = A.filter(a => a.studentId === s.id && a.status === 'a').length;
    const tot = pCnt + aCnt;
    const attRate = tot ? bn(Math.round((pCnt / tot) * 100)) + '%' : '—';
    const phone = s.gphone || s.phone;
    const wa = phone ? waLink(phone, 'আসসালামু আলাইকুম, ' + s.name + '-এর বিষয়ে যোগাযোগ করছি।') : null;

    return '<div class="stu-card">' +
      '<div class="stu-card-header">' +
        '<div class="stu-avatar ' + grad + '">' + esc(initial) + '</div>' +
        '<div style="flex:1;min-width:0">' +
          '<div class="stu-name-row">' +
            '<h3 class="stu-name" data-act="ledger" data-id="' + esc(s.id) + '">' + esc(s.name) + '</h3>' +
            '<span class="stu-status ' + (s.active ? 'active' : 'inactive') + '">' + (s.active ? 'নিয়মিত' : 'পড়া বন্ধ') + '</span>' +
          '</div>' +
          '<div class="stu-meta-row">' +
            (s.cls ? '<span>' + esc(s.cls) + '</span>' : '') +
            (s.subject ? '<span class="dot">•</span><span>' + esc(s.subject) + '</span>' : '') +
            (s.batch ? '<span class="dot">•</span><span>ব্যাচ: ' + esc(s.batch) + '</span>' : '') +
          '</div>' +
          (sched ? '<div class="stu-schedule">📅 ' + esc(sched) + '</div>' : '') +
          '<div class="stu-fee">ফি: ' + taka(s.fee) + (s.fee <= 0 ? ' (বিনামূল্যে)' : '') + '</div>' +
        '</div>' +
      '</div>' +
      '<div class="stu-card-body">' +
        ((s.phone || s.gphone) ? '<div class="acts" style="gap:6px">' +
          (s.phone ? '<a class="tel-link" href="tel:' + esc(s.phone) + '">📞 ছাত্র: ' + esc(s.phone) + '</a>' : '') +
          (s.gphone ? '<a class="tel-link" href="tel:' + esc(s.gphone) + '">📞 অভিভাবক: ' + esc(s.gphone) + '</a>' : '') +
        '</div>' : '') +
        '<div class="stu-quick">' +
          '<span>হাজিরা: <b>' + attRate + '</b></span>' +
          (days > 0 ? '<span>' + (s.active ? 'পড়ছে ' : 'পড়েছিল ') + bn(days) + ' দিন</span>' : '') +
          (cyc ? '<span>ক্লাস: ' + bn(cyc.done) + '/' + bn(cyc.target) + '</span>' : '') +
          pending +
        '</div>' +
      '</div>' +
      '<div class="stu-card-footer">' +
        (wa ? '<a class="stu-btn wa" target="_blank" href="' + wa + '">WhatsApp</a>' : '') +
        '<button class="stu-btn ghost" data-act="ledger" data-id="' + esc(s.id) + '">খাতা</button>' +
        '<button class="stu-btn ghost" data-act="edit" data-id="' + esc(s.id) + '">সম্পাদনা</button>' +
        '<button class="stu-btn danger" data-act="delstu" data-id="' + esc(s.id) + '">মুছুন</button>' +
      '</div>' +
    '</div>';
  }).join('') + '</div>';
}

function vStu() {
  const isFormVisible = stuFormOpen || editId !== null;
  const e = S.find(s => s.id === editId) || { name: '', cls: '', subject: '', batch: '', time: '', days: [], targetClasses: '', phone: '', gphone: '', fee: '', active: true, joinDate: today() };
  const actCount = S.filter(s => s.active).length;
  const inactCount = S.length - actCount;
  const existingBatches = [...new Set(S.map(s => s.batch).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'bn'));
  const eDays = Array.isArray(e.days) ? e.days : [];

  return '<section class="blk">' +
    '<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px">' +
      '<div>' +
        '<h2 style="margin:0;font-size:18px">স্টুডেন্ট তালিকা (' + bn(S.length) + ' জন)</h2>' +
        '<small class="mu">সক্রিয়: ' + bn(actCount) + ' জন | পড়া বন্ধ: ' + bn(inactCount) + ' জন</small>' +
      '</div>' +
      '<button class="btn sm ' + (isFormVisible ? 'ghost' : 'primary') + '" data-act="toggle-stu-form">' +
        (isFormVisible ? '✕ ফর্ম লুকান' : '+ নতুন স্টুডেন্ট যোগ করুন') +
      '</button>' +
    '</div>' +
    (S.length ? '<div class="acts" style="margin-top:10px;gap:6px">' +
      '<button class="btn sm ghost" data-act="open-batch-exam">📝 পরীক্ষা নিন</button>' +
      '<button class="btn sm ghost" data-act="exp-csv-stu">স্টুডেন্ট CSV</button>' +
      '<button class="btn sm ghost" data-act="print-stu">স্টুডেন্ট প্রিন্ট</button>' +
    '</div>' : '') +
    '</section>' +
    (isFormVisible ?
      '<section class="blk" style="border-color:var(--ac);box-shadow:0 0 0 1px var(--ac)">' +
        '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">' +
          '<h2 style="margin:0;color:var(--ac)">' + (editId ? '✏️ স্টুডেন্টের তথ্য বদলান' : '➕ নতুন স্টুডেন্ট যোগ করুন') + '</h2>' +
          '<button class="btn sm ghost" data-act="cancel">বাতিল</button>' +
        '</div>' +
        '<form id="sf" autocomplete="off">' +
          '<label>নাম<input name="name" required maxlength="80" placeholder="যেমন: ফারহান আহমেদ" value="' + esc(e.name) + '"></label>' +
          '<label>পড়ানো শুরু করার তারিখ<input name="joinDate" type="date" max="' + today() + '" required value="' + esc(e.joinDate || (e.createdAt ? localDateStr(e.createdAt) : today())) + '"></label>' +
          '<div class="two"><label>ক্লাস<input name="cls" maxlength="30" placeholder="যেমন: ৯ম শ্রেণি" value="' + esc(e.cls) + '"></label>' +
          '<label>বিষয়<input name="subject" maxlength="60" placeholder="যেমন: গণিত ও পদার্থ" value="' + esc(e.subject) + '"></label></div>' +
          '<div class="two"><label>ব্যাচ (ঐচ্ছিক)<input name="batch" list="batch-list" maxlength="40" placeholder="যেমন: সকাল ৭টা" value="' + esc(e.batch || '') + '"></label>' +
          '<label>সময় (ঐচ্ছিক)<input name="time" maxlength="30" placeholder="যেমন: বিকাল ৪:০০" value="' + esc(e.time || '') + '"></label></div>' +
          '<datalist id="batch-list">' + existingBatches.map(b => '<option value="' + esc(b) + '">').join('') + '</datalist>' +
          '<label>পড়ানোর বার (রুটিন — ঐচ্ছিক)<div class="day-picks">' +
            WEEKDAYS.map(d => '<label class="day-pill"><input type="checkbox" name="days" value="' + d.i + '"' + (eDays.includes(d.i) ? ' checked' : '') + '><span>' + d.s + '</span></label>').join('') +
          '</div></label>' +
          '<div class="two"><label>স্টুডেন্টের ফোন<input name="phone" type="tel" placeholder="017XXXXXXXX" value="' + esc(e.phone) + '"></label>' +
          '<label>অভিভাবকের ফোন<input name="gphone" type="tel" placeholder="018XXXXXXXX" value="' + esc(e.gphone) + '"></label></div>' +
          '<div class="two"><label>মাসিক ফি (টাকা)<input name="fee" type="number" min="0" step="1" inputmode="numeric" placeholder="যেমন: ২০০০" required value="' + esc(e.fee) + '"></label>' +
          '<label>টার্গেট ক্লাস (ঐচ্ছিক)<input name="targetClasses" type="number" min="0" step="1" inputmode="numeric" placeholder="যেমন: ১২ (মাসিক হলে খালি)" value="' + esc(e.targetClasses || '') + '"></label></div>' +
          '<label class="chk" style="margin:14px 0"><input name="active" type="checkbox"' + (e.active ? ' checked' : '') + '> এখনো নিয়মিত পড়ছে</label>' +
          '<div class="acts"><button class="btn primary" type="submit">সেভ করুন</button>' +
          '<button class="btn ghost" type="button" data-act="cancel">বাতিল</button></div>' +
        '</form>' +
      '</section>'
    : '') +
    '<section class="blk">' +
      '<div class="filter-tabs">' +
        '<button class="filter-btn ' + (stuFilter === 'all' ? 'on' : '') + '" data-act="stu-filter" data-filter="all">সবাই (' + bn(S.length) + ')</button>' +
        '<button class="filter-btn ' + (stuFilter === 'active' ? 'on' : '') + '" data-act="stu-filter" data-filter="active">নিয়মিত (' + bn(actCount) + ')</button>' +
        '<button class="filter-btn ' + (stuFilter === 'inactive' ? 'on' : '') + '" data-act="stu-filter" data-filter="inactive">পড়া বন্ধ (' + bn(inactCount) + ')</button>' +
      '</div>' +
      '<label style="margin-bottom:14px"><input type="search" id="stusearch" placeholder="নাম, ব্যাচ, ক্লাস, বিষয় বা ফোন দিয়ে খুঁজুন..." value="' + esc(stuSearch) + '"></label>' +
      '<div id="stu-list">' + stuListHtml() + '</div>' +
    '</section>';
}

function vAtt() {
  const actAll = S.filter(s => s.active);
  const batches = [...new Set(actAll.map(s => s.batch).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'bn'));
  if (attBatch !== 'all' && !batches.includes(attBatch)) attBatch = 'all';
  const hasRoutine = actAll.some(s => Array.isArray(s.days) && s.days.length > 0);
  const attWday = weekdayOf(attDate);
  const act = attFilteredStudents();
  const pr = act.filter(s => (attOf(s.id, attDate) || {}).status === 'p').length;
  const ab = act.filter(s => (attOf(s.id, attDate) || {}).status === 'a').length;
  const un = act.length - pr - ab;

  return '<section class="blk"><h2>হাজিরা</h2>' +
    '<label>তারিখ' +
      '<div class="month-nav" style="margin-top:5px">' +
        '<button class="btn sm ghost" type="button" data-act="att-prev-d" aria-label="আগের দিন">‹</button>' +
        '<input type="date" id="attd" max="' + today() + '" value="' + esc(attDate) + '">' +
        '<button class="btn sm ghost" type="button" data-act="att-next-d" aria-label="পরের দিন"' + (attDate >= today() ? ' disabled style="opacity:0.45"' : '') + '>›</button>' +
      '</div>' +
    '</label>' +
    ((batches.length || hasRoutine) ? '<div class="filter-tabs" style="margin-top:10px;margin-bottom:4px">' +
      (batches.length ? '<button class="filter-btn ' + (attBatch === 'all' ? 'on' : '') + '" data-act="att-batch" data-batch="all">সব ব্যাচ</button>' +
        batches.map(b => '<button class="filter-btn ' + (attBatch === b ? 'on' : '') + '" data-act="att-batch" data-batch="' + esc(b) + '">' + esc(b) + '</button>').join('') : '') +
      (hasRoutine ? '<button class="filter-btn ' + (attRoutineOnly ? 'on' : '') + '" data-act="att-routine">📅 ' + dayLabel(attWday) + 'বারের রুটিন</button>' : '') +
    '</div>' : '') +
    (act.length ? '<div class="acts" style="margin-top:12px">' +
      '<button class="btn sm okb" data-act="att-all-p">সবাই উপস্থিত</button>' +
      '<button class="btn sm ghost danger" data-act="att-clear">হাজিরা মুছুন</button>' +
      '<button class="btn sm ghost" data-act="open-batch-exam">📝 পরীক্ষা নিন</button>' +
      '<button class="btn sm ghost" data-act="att-summary">' + (attSummaryOpen ? 'সারসংক্ষেপ লুকান' : 'মাসিক সারসংক্ষেপ') + '</button>' +
    '</div>' +
    '<div class="acts" style="margin-top:12px;gap:6px">' +
      '<span class="pill ok">উপস্থিত ' + bn(pr) + '</span>' +
      '<span class="pill no">অনুপস্থিত ' + bn(ab) + '</span>' +
      (un > 0 ? '<span class="pill neutral">বাকি ' + bn(un) + '</span>' : '') +
    '</div>' : '') +
    '</section>' +
    (attSummaryOpen && act.length ? (() => {
      const m = attDate.slice(0, 7);
      return '<section class="blk">' +
        '<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px">' +
          '<h2 style="margin:0">এ মাসের উপস্থিতি (' + bn(m) + ')</h2>' +
          '<span class="acts" style="gap:6px">' +
            '<button class="btn sm ghost" data-act="exp-csv-att">CSV শীট</button>' +
            '<button class="btn sm ghost" data-act="print-att">পূর্ণ শীট প্রিন্ট</button>' +
          '</span>' +
        '</div>' +
        act.map(s => {
          const pCnt = A.filter(a => a.studentId === s.id && a.date.slice(0, 7) === m && a.status === 'p').length;
          const aCnt = A.filter(a => a.studentId === s.id && a.date.slice(0, 7) === m && a.status === 'a').length;
          const tot = pCnt + aCnt;
          const pct = tot ? Math.round((pCnt / tot) * 100) : 0;
          return '<div class="line"><span><b>' + esc(s.name) + '</b><small>' + esc(s.batch || s.cls || '') + '</small></span>' +
            '<span class="acts" style="gap:6px"><span class="pill ok">উপস্থিত ' + bn(pCnt) + '</span>' +
            '<span class="pill no">অনুপস্থিত ' + bn(aCnt) + '</span>' +
            (tot ? '<span class="pill neutral">' + bn(pct) + '%</span>' : '') + '</span></div>';
        }).join('') +
      '</section>';
    })() : '') +
    '<section class="blk">' + (act.length ? act.map(s => {
      const st = (attOf(s.id, attDate) || {}).status;
      const phone = s.gphone || s.phone;
      const waAbsent = (st === 'a' && phone) ? waLink(phone, 'আসসালামু আলাইকুম। আপনার সন্তান ' + s.name + ' আজ ' + bn(attDate) + ' তারিখে টিউশনে উপস্থিত ছিল না।') : null;
      const cyc = classCycleProgress(s);

      return '<div class="line att-line"><span><b style="cursor:pointer;font-size:15px" data-act="ledger" data-id="' + esc(s.id) + '">' + esc(s.name) + '</b>' +
        (cyc ? ' <span class="pill ' + (cyc.ready ? 'warn' : 'neutral') + '" style="font-size:11px">' + bn(cyc.done) + '/' + bn(cyc.target) + '</span>' : '') +
        '<small>' + esc([s.batch, s.time, s.cls].filter(Boolean).join(' • ') || 'ক্লাস উল্লেখ নেই') + '</small></span>' +
        '<span class="acts">' +
        '<button class="btn sm ' + (st === 'p' ? 'okb' : 'ghost') + '" data-act="att" data-st="p" data-id="' + esc(s.id) + '">উপস্থিত</button>' +
        '<button class="btn sm ' + (st === 'a' ? 'nob' : 'ghost') + '" data-act="att" data-st="a" data-id="' + esc(s.id) + '">অনুপস্থিত</button>' +
        (waAbsent ? '<a class="btn sm wa" target="_blank" href="' + waAbsent + '">নোটিশ</a>' : '') +
        '</span></div>';
    }).join('') : empty(actAll.length ? 'এই ফিল্টারে কোনো স্টুডেন্ট নেই।' : 'আগে স্টুডেন্ট যোগ করুন।')) + '</section>';
}

function payListHtml() {
  const baseList = payShowInactive
    ? S.filter(s => isEnrolledInMonth(s, payMonth) || paidOf(s.id, payMonth) > 0)
    : S.filter(s => (s.active && isEnrolledInMonth(s, payMonth)) || paidOf(s.id, payMonth) > 0);
  const q = paySearch.trim().toLowerCase();
  const targetList = q
    ? baseList.filter(s =>
        (s.name || '').toLowerCase().includes(q) ||
        (s.batch || '').toLowerCase().includes(q) ||
        (s.cls || '').toLowerCase().includes(q))
    : baseList;

  if (!targetList.length) {
    return '<div class="empty-state">' +
      (q ? '<b>এই নামে কোনো স্টুডেন্ট পাওয়া যায়নি।</b><p style="margin:4px 0 0;font-size:13px">অন্য কিওয়ার্ড চেষ্টা করুন অথবা ফিল্টার বদলুন।</p>' :
        '<b>এই মাসে কোনো স্টুডেন্ট নেই।</b><p style="margin:4px 0 0;font-size:13px">নতুন স্টুডেন্ট যোগ করুন অথবা মাস পরিবর্তন করুন।</p>') +
      '</div>';
  }

  return targetList.map(s => {
    const pd = paidOf(s.id, payMonth), due = s.fee - pd;
    const phone = s.gphone || s.phone;
    const waDue = (due > 0 && phone) ? waLink(phone, 'আসসালামু আলাইকুম। ' + s.name + '-এর ' + bn(payMonth) + ' মাসের টিউশন ফি ' + taka(due) + ' বাকি রয়েছে। অনুগ্রহ করে সুবিধাজনক সময়ে পরিশোধ করবেন। ধন্যবাদ।') : null;
    const statusCls = due > 0 ? 'no' : due < 0 ? 'warn' : 'ok';
    const statusTxt = due > 0 ? 'বাকি ' + taka(due) : due < 0 ? 'বেশি ' + taka(-due) : 'পরিশোধিত ✓';

    return '<div class="pay-card" data-id="' + esc(s.id) + '">' +
      '<div class="pay-card-head">' +
        '<div>' +
          '<div style="display:flex;align-items:center;gap:8px">' +
            '<b style="cursor:pointer;font-size:16px" data-act="ledger" data-id="' + esc(s.id) + '">' + esc(s.name) + '</b>' +
            (s.active ? '' : '<span class="pill neutral" style="font-size:10px;padding:2px 8px">নিষ্ক্রিয়</span>') +
          '</div>' +
          '<div class="pay-meta">' +
            '<span>' + esc(s.cls || 'ক্লাস নেই') + '</span>' +
            (s.batch ? '<span class="dot">•</span><span>ব্যাচ ' + esc(s.batch) + '</span>' : '') +
          '</div>' +
          '<div class="pay-fee">ফি ' + taka(s.fee) + ' • দিয়েছে ' + taka(pd) + '</div>' +
        '</div>' +
        '<div class="pay-status">' +
          '<span class="pill ' + statusCls + '">' + statusTxt + '</span>' +
          (waDue ? '<a class="btn sm wa" target="_blank" href="' + waDue + '">WhatsApp</a>' : '') +
        '</div>' +
      '</div>' +
      (due > 0 ? '<div class="pay-card-body">' +
        '<div class="pay-input-row">' +
          '<input type="number" min="1" step="1" inputmode="numeric" placeholder="টাকা" value="' + due + '">' +
          '<select class="pay-method"><option value="ক্যাশ">ক্যাশ</option><option value="বিকাশ">বিকাশ</option><option value="নগদ">নগদ</option><option value="রকেট">রকেট</option><option value="ব্যাংক">ব্যাংক</option></select>' +
          '<input type="date" class="pay-date" max="' + today() + '" value="' + today() + '">' +
          '<button class="btn primary btn-pay" data-act="pay">জমা নিন</button>' +
        '</div>' +
      '</div>' : '') +
    '</div>';
  }).join('');
}

function vPay() {
  const targetList = payShowInactive
    ? S.filter(s => isEnrolledInMonth(s, payMonth) || paidOf(s.id, payMonth) > 0)
    : S.filter(s => (s.active && isEnrolledInMonth(s, payMonth)) || paidOf(s.id, payMonth) > 0);
  const list = P.filter(p => p.month === payMonth).sort((a, b) => b.paidAt.localeCompare(a.paidAt));
  const expList = X.filter(x => x.month === payMonth).sort((a, b) => b.date.localeCompare(a.date));
  const totalExp = targetList.reduce((a, s) => a + s.fee, 0);
  const totalColl = list.reduce((a, p) => a + p.amount, 0);
  const totalDue = targetList.reduce((a, s) => a + Math.max(0, s.fee - paidOf(s.id, payMonth)), 0);
  const totalSpent = expList.reduce((a, x) => a + x.amount, 0);
  const netIncome = totalColl - totalSpent;

  const pct = totalExp > 0 ? Math.round((totalColl / totalExp) * 100) : 0;

  return '<section class="blk pay-summary"><h2 style="margin:0 0 12px">বেতন ও খরচ</h2>' +
    '<div class="month-row" style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:16px">' +
      '<label style="margin:0;font-size:14px;font-weight:600">মাস</label>' +
      '<div class="month-nav" style="margin-top:0">' +
        '<button class="btn sm ghost" type="button" data-act="pay-prev-m" aria-label="আগের মাস">‹</button>' +
        '<input type="month" id="paym" value="' + esc(payMonth) + '">' +
        '<button class="btn sm ghost" type="button" data-act="pay-next-m" aria-label="পরের মাস">›</button>' +
      '</div>' +
      '<label class="chk" style="margin:0;font-size:13px;cursor:pointer"><input type="checkbox" id="payinact"' + (payShowInactive ? ' checked' : '') + '> নিষ্ক্রিয়ও দেখান</label>' +
    '</div>' +
    '<div class="pay-overview">' +
      '<button class="pay-overview-toggle" type="button" data-act="toggle-pay-overview" aria-expanded="' + payOverviewOpen + '">' +
        '<span>মাসের হিসাব</span><span class="pay-overview-arrow" aria-hidden="true">' + (payOverviewOpen ? '⌃' : '⌄') + '</span>' +
      '</button>' +
      (payOverviewOpen ? '<div class="pay-banner" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-bottom:0">' +
      '<div class="pay-stat-card due"><div class="pay-card-label">মোট প্রাপ্য</div><div class="pay-card-value">' + taka(totalExp) + '</div></div>' +
      '<div class="pay-stat-card coll"><div class="pay-card-label">মোট আদায়</div><div class="pay-card-value">' + taka(totalColl) + '</div></div>' +
      '<div class="pay-stat-card ' + (totalDue > 0 ? 'warn' : 'ok') + '"><div class="pay-card-label">মোট বাকি</div><div class="pay-card-value">' + taka(totalDue) + '</div></div>' +
      '<div class="pay-stat-card exp"><div class="pay-card-label">খরচ</div><div class="pay-card-value">' + taka(totalSpent) + '</div></div>' +
      '<div class="pay-stat-card net ' + (netIncome >= 0 ? 'ok' : 'no') + '"><div class="pay-card-label">নিট আয়</div><div class="pay-card-value">' + taka(netIncome) + '</div></div></div>' : '') +
    '</div>' +
    '<div class="pay-progress" style="margin-bottom:16px">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">' +
        '<span style="font-size:13px;font-weight:600;color:var(--tx)">আদায়ের অগ্রগতি</span>' +
        '<span style="font-size:13px;font-weight:800;color:var(--ac)">' + bn(pct) + '%</span>' +
      '</div>' +
      '<div class="progress-track" style="height:8px;background:var(--bd);border-radius:999px;overflow:hidden">' +
        '<div class="progress-fill" style="width:' + pct + '%;background:linear-gradient(90deg,var(--ok),var(--hl));height:100%;border-radius:999px;transition:width 0.5s ease"></div>' +
      '</div>' +
    '</div>' +
    '<div class="acts" style="margin-bottom:16px;gap:8px;display:flex;flex-wrap:wrap">' +
      '<button class="btn sm ghost" data-act="exp-csv-pay">পেমেন্ট CSV</button>' +
      '<button class="btn sm ghost" data-act="exp-csv-exp">খরচ CSV</button>' +
      '<button class="btn sm ghost" data-act="print-pay">প্রিন্ট রিপোর্ট</button>' +
    '</div>' +


      '<section class="blk pay-students">' +
    '<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:12px;flex-wrap:wrap">' +
      '<h2 style="margin:0">স্টুডেন্ট পেমেন্ট</h2>' +
      '<label style="margin:0"><input type="search" id="paysearch" placeholder="নাম, ব্যাচ বা ক্লাস দিয়ে খুঁজুন..." value="' + esc(paySearch) + '"></label>' +
    '</div>' +
    '<div id="pay-list">' + payListHtml() + '</div>' +
  '</section>' +
  '<section class="blk pay-history">' +
    '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">' +
      '<h2 style="margin:0">এ মাসের জমার হিসাব</h2>' +
    '</div>' +
    (list.length ? list.map(p =>
      '<div class="pay-hist-item">' +
        '<div class="pay-hist-left">' +
          '<b style="cursor:pointer" data-act="ledger" data-id="' + esc(p.studentId) + '">' + esc(sname(p.studentId)) + '</b>' +
          '<small>' + esc(bn(p.paidAt)) + ' • ' + esc(p.method || 'ক্যাশ') + '</small>' +
        '</div>' +
        '<div class="pay-hist-right">' +
          '<b style="font-size:15px">' + taka(p.amount) + '</b>' +
          '<div class="pay-hist-acts" style="display:flex;gap:6px">' +
            '<button class="btn sm ghost" data-act="receipt" data-id="' + esc(p.id) + '">রসিদ</button>' +
            '<button class="btn sm danger" data-act="delpay" data-id="' + esc(p.id) + '">মুছুন</button>' +
          '</div>' +
        '</div>' +
      '</div>'
    ).join('') : empty('এ মাসে এখনো কোনো জমা নেই।')) +
  '</section>' +

      '<section class="blk pay-expenses">' +
    '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">' +
      '<h2 style="margin:0">এ মাসের টিউশন খরচ</h2>' +
      '<button class="btn sm ' + (expFormOpen ? 'ghost' : 'primary') + '" data-act="toggle-exp-form">' + (expFormOpen ? 'বাতিল' : '+ খরচ যোগ') + '</button>' +
    '</div>' +
    (expFormOpen ? '<form id="xf" autocomplete="off" style="background:var(--bg);border:1px solid var(--bd);border-radius:var(--radius);padding:14px;margin-top:10px">' +
      '<div class="two">' +
        '<label style="margin-bottom:0">খরচের বিবরণ<input name="title" required maxlength="60" placeholder="যেমন: যাতায়াত / শিট ফটোকপি"></label>' +
        '<label style="margin-bottom:0">টাকা<input name="amount" type="number" min="1" step="1" inputmode="numeric" required placeholder="যেমন: ১০০"></label>' +
      '</div>' +
      '<div style="margin-top:10px;display:flex;gap:8px;align-items:center">' +
        '<label style="margin-bottom:0;flex:1">তারিখ<input name="date" type="date" max="' + today() + '" required value="' + (payMonth >= thisMonth() ? today() : payMonth + '-01') + '"></label>' +
        '<button class="btn sm primary" type="submit">সেভ করুন</button>' +
      '</div>' +
    '</form>' : '') +
    (expList.length ? '<div class="expense-list">' + expList.map(x =>
      '<div class="expense-item">' +
        '<div class="expense-left">' +
          '<b>' + esc(x.title) + '</b>' +
          '<small>' + esc(bn(x.date)) + '</small>' +
        '</div>' +
        '<div class="expense-right">' +
          '<b class="no" style="font-size:15px">' + taka(x.amount) + '</b>' +
          '<button class="btn sm danger" data-act="delexp" data-id="' + esc(x.id) + '">মুছুন</button>' +
        '</div>' +
      '</div>'
    ).join('') + '</div>' : empty('এ মাসে কোনো খরচ লেখা হয়নি।')) +
  '</section>';
}

function report(m = repMonth) {
  const rel = S.filter(s => (s.active && isEnrolledInMonth(s, m)) || paidOf(s.id, m) > 0 || A.some(a => a.studentId === s.id && a.date.slice(0, 7) === m));
  const col = P.filter(p => p.month === m).reduce((x, p) => x + p.amount, 0);
  const spent = X.filter(x => x.month === m).reduce((a, x) => a + x.amount, 0);
  const tName = getTutorName();
  let out = 'টিউশন রিপোর্ট' + (tName ? ' — ' + tName : '') + ', ' + bn(m) + '\n\n', due = 0;
  if (!rel.length && spent === 0) return out + 'এই মাসের কোনো তথ্য নেই।';
  rel.forEach(s => {
    const pd = paidOf(s.id, m), d = Math.max(0, s.fee - pd); due += d;
    const cnt = st => A.filter(a => a.studentId === s.id && a.date.slice(0, 7) === m && a.status === st).length;
    out += s.name + (s.cls ? ' (' + s.cls + ')' : '') + (s.active ? '' : ' [পড়া বন্ধ]') + '\n  ফি ' + taka(s.fee) + ', জমা ' + taka(pd) + ', বাকি ' + taka(d) +
      '\n  উপস্থিত ' + bn(cnt('p')) + ' দিন, অনুপস্থিত ' + bn(cnt('a')) + ' দিন\n';
  });
  return out + '\nমোট আদায়: ' + taka(col) + '\nমোট বাকি: ' + taka(due) + (spent > 0 ? '\nমোট খরচ: ' + taka(spent) + '\nনিট আয়: ' + taka(col - spent) : '');
}
const markBackup = () => { try { localStorage.setItem('lastBackup', today()); } catch (e) { /* ignore */ } };

function tablesHtml() {
  const cnt = (id, st) => A.filter(a => a.studentId === id && a.status === st).length;
  const stu = S.map(x => '<tr><td>' + esc(x.name) + '</td><td>' + esc(x.cls) + '</td><td>' + esc(x.subject) + '</td><td>' + esc(x.batch || '') + '</td><td>' + esc([daysLabel(x.days), x.time].filter(Boolean).join(' • ')) + '</td><td>' + (x.targetClasses ? bn(x.targetClasses) : 'মাসিক') + '</td><td>' + esc(x.joinDate || '') + '</td><td>' + esc(x.phone || '') + '</td><td>' + esc(x.gphone || '') + '</td><td>' + taka(x.fee) + '</td><td>' + (x.active ? 'পড়ছে' : 'পড়ছে না') + '</td></tr>').join('');
  const att = S.map(x => '<tr><td>' + esc(x.name) + '</td><td>' + bn(cnt(x.id, 'p')) + '</td><td>' + bn(cnt(x.id, 'a')) + '</td></tr>').join('');
  const pay = [...P].sort((a, b) => b.paidAt.localeCompare(a.paidAt)).map(x => '<tr><td>' + esc(bn(x.paidAt)) + '</td><td>' + esc(sname(x.studentId)) + '</td><td>' + esc(bn(x.month)) + '</td><td>' + esc(x.method || 'ক্যাশ') + '</td><td>' + taka(x.amount) + '</td></tr>').join('');
  const exm = [...E].sort((a, b) => b.date.localeCompare(a.date)).map(x => '<tr><td>' + esc(bn(x.date)) + '</td><td>' + esc(sname(x.studentId)) + '</td><td>' + esc(x.title) + '</td><td>' + bn(x.marks) + ' / ' + bn(x.total) + '</td></tr>').join('');
  const exp = [...X].sort((a, b) => b.date.localeCompare(a.date)).map(x => '<tr><td>' + esc(bn(x.date)) + '</td><td>' + esc(bn(x.month)) + '</td><td>' + esc(x.title) + '</td><td>' + taka(x.amount) + '</td></tr>').join('');
  return '<h2>স্টুডেন্ট</h2><table><tr><th>নাম</th><th>ক্লাস</th><th>বিষয়</th><th>ব্যাচ</th><th>রুটিন ও সময়</th><th>টার্গেট ক্লাস</th><th>শুরুর তারিখ</th><th>ফোন</th><th>অভিভাবকের ফোন</th><th>ফি</th><th>অবস্থা</th></tr>' + stu + '</table>' +
    '<h2>হাজিরা (মোট দিন)</h2><table><tr><th>নাম</th><th>উপস্থিত</th><th>অনুপস্থিত</th></tr>' + att + '</table>' +
    '<h2>বেতন জমা</h2><table><tr><th>তারিখ</th><th>নাম</th><th>মাস</th><th>মেথড</th><th>টাকা</th></tr>' + pay + '</table>' +
    (E.length ? '<h2>পরীক্ষা ও রেজাল্ট</h2><table><tr><th>তারিখ</th><th>নাম</th><th>পরীক্ষা</th><th>নম্বর</th></tr>' + exm + '</table>' : '') +
    (X.length ? '<h2>টিউশন খরচ</h2><table><tr><th>তারিখ</th><th>মাস</th><th>বিবরণ</th><th>টাকা</th></tr>' + exp + '</table>' : '');
}

function backupHtml() {
  const data = { app: 'tuition', version: 3, exported: new Date().toISOString(), students: S, attendance: A, payments: P, exams: E, expenses: X };
  const json = JSON.stringify(data).replace(/</g, '\\u003c');
  return '<!doctype html><html lang="bn"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark">' +
    '<title>টিউশন ব্যাকআপ ' + today() + '</title><style>body{font:15px/1.6 system-ui,sans-serif;max-width:720px;margin:auto;padding:16px}h1{font-size:20px}h2{font-size:17px;margin-top:24px}' +
    'table{border-collapse:collapse;width:100%}th,td{border:1px solid #8886;padding:8px;text-align:left;font-size:14px}th{background:#8882}.n{border:1px solid #e3b52c;border-radius:8px;padding:12px;background:#e3b52c15}</style></head><body>' +
    '<h1>টিউশন ব্যাকআপ, ' + esc(bn(today())) + '</h1><p class="n">এই ফাইলে আপনার সব ডেটা আছে। অ্যাপের ব্যাকআপ ট্যাবে "ফাইল বেছে নিন" চেপে এই ফাইলটি দিলে ডেটা ফিরে আসবে। ফাইলটি বদলাবেন না।</p>' +
    tablesHtml() +
    '<script type="application/json" id="tuition-data">' + json + '</script></body></html>';
}
async function readBackup(file) {
  const txt = await file.text();
  if (/^\s*</.test(txt)) {
    const el = new DOMParser().parseFromString(txt, 'text/html').getElementById('tuition-data');
    if (!el) throw new Error('এই ফাইলে ব্যাকআপের ডেটা পাওয়া যায়নি');
    return JSON.parse(el.textContent);
  }
  return JSON.parse(txt);
}

function dataSection() {
  return '<section class="blk"><h2>সব তথ্য দেখুন</h2><p class="mu">স্টুডেন্ট, হাজিরা ও বেতনের সব হিসাব এক পেজে।</p>' +
    '<div class="acts"><button class="btn ghost" data-act="data">' + (dataOpen ? 'লুকান' : 'দেখুন') + '</button></div>' +
    (dataOpen ? '<style>.dt table{border-collapse:collapse;width:100%}.dt th,.dt td{border:1px solid var(--bd);padding:8px 10px;text-align:left;font-size:14px}.dt th{background:var(--bg)}.dt h2{font-size:16px;margin:16px 0 8px}</style><div class="dt" style="overflow-x:auto">' + tablesHtml() + '</div>' : '') + '</section>';
}

function chartSection() {
  if (!P.length && !X.length) return '';
  const months = [];
  let m = thisMonth();
  for (let i = 0; i < 6; i++) { months.unshift(m); m = prevMonthStr(m); }
  const rows = months.map(ym => {
    const inc = P.filter(p => p.month === ym).reduce((a, p) => a + p.amount, 0);
    const exp = X.filter(x => x.month === ym).reduce((a, x) => a + x.amount, 0);
    return { ym, inc, exp, net: inc - exp };
  });
  const maxVal = Math.max(1, ...rows.map(r => Math.max(r.inc, r.exp)));
  return '<section class="blk"><h2>৬ মাসের আয় বনাম খরচ</h2>' +
    '<div class="acts" style="gap:10px;font-size:12px;margin-bottom:6px">' +
      '<span><span style="display:inline-block;width:10px;height:10px;border-radius:99px;background:var(--ok);margin-right:4px"></span>আদায়</span>' +
      '<span><span style="display:inline-block;width:10px;height:10px;border-radius:99px;background:var(--no);margin-right:4px"></span>খরচ</span>' +
    '</div>' +
    '<div class="chart-bars">' + rows.map(r =>
      '<div class="chart-row">' +
        '<span class="mu">' + esc(bn(r.ym)) + '</span>' +
        '<div class="chart-track">' +
          '<div class="chart-bar inc" style="width:' + Math.round((r.inc / maxVal) * 100) + '%"></div>' +
          (r.exp > 0 ? '<div class="chart-bar exp" style="width:' + Math.round((r.exp / maxVal) * 100) + '%"></div>' : '') +
        '</div>' +
        '<b class="' + (r.net >= 0 ? 'ok' : 'no') + '" style="font-size:12px;white-space:nowrap">' + taka(r.net) + '</b>' +
      '</div>'
    ).join('') + '</div></section>';
}

function pinSection() {
  const hasPin = Boolean(getStoredPin());
  return '<section class="blk"><h2>অ্যাপ নিরাপত্তা (পিন লক)</h2>' +
    (hasPin
      ? '<p class="mu">৪-ডিজিট পিন লক চালু আছে ✅</p>' +
        '<div class="acts" style="gap:8px">' +
          '<button class="btn sm primary" data-act="lock-now">🔒 এখনই লক করুন</button>' +
          '<button class="btn sm danger" data-act="toggle-pin-off">' + (pinOffOpen ? 'বাতিল' : 'পিন বন্ধ করুন') + '</button>' +
        '</div>' +
        (pinOffOpen ? '<form id="pof" autocomplete="off" style="margin-top:12px;background:var(--bg);border:1px solid var(--bd);border-radius:var(--radius);padding:12px">' +
          '<label>বন্ধ করতে বর্তমান ৪-ডিজিট পিন দিন<input name="pin" type="password" inputmode="numeric" maxlength="4" required placeholder="****"></label>' +
          '<button class="btn sm danger" type="submit">পিন বন্ধ করুন</button>' +
        '</form>' : '')
      : '<p class="mu">অ্যাপে আপনার হিসাব ও নম্বর সুরক্ষিত রাখতে ৪-ডিজিট পিন লক চালু করতে পারেন। <small style="display:block;margin-top:4px;color:var(--warn)">সতর্কতা: পিন ভুলে গেলে ব্রাউজার ডেটা রিসেট করা ছাড়া খোলা যাবে না।</small></p>' +
        '<form id="pf" autocomplete="off">' +
          '<label>নতুন ৪-ডিজিট পিন<input name="pin" type="password" inputmode="numeric" maxlength="4" required placeholder="যেমন: 1234 বা ১২৩৪"></label>' +
          '<button class="btn sm primary" type="submit">পিন চালু করুন</button>' +
        '</form>') +
    '</section>';
}

function profileSection() {
  const tName = getTutorName();
  return '<section class="blk"><h2>টিউটর / কোচিং প্রোফাইল</h2>' +
    '<p class="mu">আপনার নাম বা কোচিংয়ের নাম দিলে মানি রসিদ ও রিপোর্টে সেটি দেখাবে।</p>' +
    '<form id="tf" autocomplete="off">' +
      '<label>আপনার নাম / কোচিংয়ের নাম<input name="tutorName" maxlength="60" placeholder="যেমন: ফারহান স্যার / মডেল একাডেমি" value="' + esc(tName) + '"></label>' +
      '<button class="btn sm primary" type="submit">নাম সেভ করুন</button>' +
    '</form></section>';
}

function vBak() {
  let last = 'এখনো নেওয়া হয়নি';
  try { const v = localStorage.getItem('lastBackup'); if (v) last = v; } catch (e) { /* storage blocked */ }
  return chartSection() + dataSection() + '<section class="blk"><h2>ব্যাকআপ নিন</h2><p class="mu">সব ডেটা শুধু এই ডিভাইসের ব্রাউজারে থাকে। বাটন চাপলে ফাইল ডাউনলোড বা শেয়ার হবে, সেখান থেকে Google Drive, WhatsApp বা Files-এ সেভ করে রাখুন।</p>' +
    '<p>শেষ ব্যাকআপ: ' + esc(bn(last)) + '</p><div class="acts" style="gap:8px"><button class="btn primary" data-act="exp">ব্যাকআপ সেভ করুন</button><button class="btn sm wa" data-act="share-bak-wa">হোয়াটসঅ্যাপে ব্যাকআপ</button></div></section>' +
    '<section class="blk"><h2>ডেটা ফিরিয়ে আনুন</h2><p class="mu">আগে সেভ করা ব্যাকআপ ফাইলটি বেছে নিন।</p>' +
    '<label class="btn ghost" style="margin:0">ফাইল বেছে নিন<input type="file" id="imp" hidden></label></section>' +
    '<section class="blk"><h2>মাসিক রিপোর্ট (' + bn(repMonth) + ')</h2><p class="mu">পড়ার মতো সহজ লেখা, WhatsApp-এ পাঠানো যায়।</p>' +
    '<label>রিপোর্টের মাস' +
      '<div class="month-nav" style="margin-top:5px">' +
        '<button class="btn sm ghost" type="button" data-act="rep-prev-m" aria-label="আগের মাস">‹</button>' +
        '<input type="month" id="repm" value="' + esc(repMonth) + '">' +
        '<button class="btn sm ghost" type="button" data-act="rep-next-m" aria-label="পরের মাস">›</button>' +
      '</div>' +
    '</label>' +
    '<div class="acts" style="margin-top:12px;gap:6px"><button class="btn ghost" data-act="rep">' + (repOpen ? 'লুকান' : 'রিপোর্ট দেখুন') + '</button>' +
    (repOpen ? '<button class="btn primary" data-act="rshare">শেয়ার করুন</button><button class="btn sm wa" data-act="share-report-wa">হোয়াটসঅ্যাপে রিপোর্ট</button><button class="btn ghost" data-act="rcopy">কপি</button>' : '') + '</div>' +
    (repOpen ? '<pre class="rep">' + esc(report(repMonth)) + '</pre>' : '') + '</section>' +
    profileSection() +
    pinSection();
}

function vLedger(id) {
  const s = S.find(x => x.id === id);
  if (!s) return '';
  const atts = A.filter(a => a.studentId === id).sort((a, b) => b.date.localeCompare(a.date));
  const pays = P.filter(p => p.studentId === id).sort((a, b) => b.paidAt.localeCompare(a.paidAt));
  const exams = E.filter(e => e.studentId === id).sort((a, b) => b.date.localeCompare(a.date));
  const pCount = atts.filter(a => a.status === 'p').length;
  const aCount = atts.filter(a => a.status === 'a').length;
  const totalClasses = pCount + aCount;
  const attRate = totalClasses ? Math.round((pCount / totalClasses) * 100) : 0;
  const totalPaid = pays.reduce((sum, p) => sum + p.amount, 0);
  const days = daysStudying(s.joinDate, s.createdAt);
  const cyc = classCycleProgress(s);
  const sched = [daysLabel(s.days), s.time].filter(Boolean).join(' • ');

  const curM = thisMonth();
  const curPaid = paidOf(s.id, curM);
  const curDue = s.fee - curPaid;
  const phone = s.gphone || s.phone;
  const wa = phone ? waLink(phone, 'আসসালামু আলাইকুম, ' + s.name + '-এর বিষয়ে যোগাযোগ করছি।') : null;

  return '<div class="modal-overlay no-print" data-act="close-ledger">' +
    '<div class="modal">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;border-bottom:1px solid var(--bd);padding-bottom:10px">' +
        '<h2 style="margin:0;font-size:18px">' + esc(s.name) + ' এর খাতা</h2>' +
        '<button class="btn sm ghost" data-act="close-ledger">✕ বন্ধ</button>' +
      '</div>' +
      '<div class="two" style="margin-bottom:12px">' +
        '<div><small class="mu">ক্লাস ও বিষয়</small><div><b>' + esc([s.cls, s.subject].filter(Boolean).join(', ') || 'সাধারণ') + '</b></div></div>' +
        '<div><small class="mu">মাসিক ফি</small><div><b>' + taka(s.fee) + '</b></div></div>' +
      '</div>' +
      ((s.batch || sched) ? '<div class="two" style="margin-bottom:12px">' +
        '<div><small class="mu">ব্যাচ</small><div>' + esc(s.batch || 'উল্লেখ নেই') + '</div></div>' +
        '<div><small class="mu">রুটিন ও সময়</small><div>' + esc(sched || 'উল্লেখ নেই') + '</div></div>' +
      '</div>' : '') +
      '<div class="two" style="margin-bottom:12px">' +
        '<div><small class="mu">শুরুর তারিখ</small><div>' + esc(bn(s.joinDate || '')) + ' (' + bn(days) + ' দিন)</div></div>' +
        '<div><small class="mu">বর্তমান অবস্থা</small><div>' + (s.active ? '<span class="pill ok">পড়ছে</span>' : '<span class="pill neutral">পড়া বন্ধ</span>') +
        (cyc ? ' <span class="pill ' + (cyc.ready ? 'warn' : 'neutral') + '">ক্লাস ' + bn(cyc.done) + '/' + bn(cyc.target) + '</span>' : '') + '</div></div>' +
      '</div>' +
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;padding:8px 10px;background:var(--bg);border:1px solid var(--bd);border-radius:var(--radius);margin-bottom:14px">' +
        '<span style="font-size:13.5px"><b>এ মাসের বেতন (' + bn(curM) + '):</b> ' +
          (curDue > 0 ? '<span class="pill no">বাকি ' + taka(curDue) + '</span>' : '<span class="pill ok">পরিশোধিত ✓</span>') +
        '</span>' +
        (curDue > 0 ? '<button class="btn sm primary" data-act="goto-pay" data-month="' + esc(curM) + '">জমা নিন</button>' : '') +
      '</div>' +
      '<div style="margin-bottom:16px;display:flex;gap:8px;align-items:center;flex-wrap:wrap">' +
        (s.phone ? '<a class="tel-link" href="tel:' + esc(s.phone) + '">📞 ছাত্র: ' + esc(s.phone) + '</a>' : '') +
        (s.gphone ? '<a class="tel-link" href="tel:' + esc(s.gphone) + '">📞 অভিভাবক: ' + esc(s.gphone) + '</a>' : '') +
        (wa ? '<a class="btn sm wa" target="_blank" href="' + wa + '">WhatsApp</a>' : '') +
      '</div>' +
      '<div class="stats" style="margin-bottom:16px">' +
        '<div class="stat"><small>মোট হাজিরা</small><b>' + bn(pCount) + ' দিন</b><span style="font-size:12px;color:var(--mu)">অনুপস্থিত ' + bn(aCount) + ' (' + bn(attRate) + '%)</span></div>' +
        '<div class="stat"><small>মোট পরিশোধ</small><b class="ok">' + taka(totalPaid) + '</b><span style="font-size:12px;color:var(--mu)">' + bn(pays.length) + ' বার জমা</span></div>' +
        '<div class="stat"><small>মোট পরীক্ষা</small><b>' + bn(exams.length) + ' টি</b><span style="font-size:12px;color:var(--mu)">' + (exams.length ? 'সর্বশেষ ' + bn(Math.round((exams[0].marks / exams[0].total) * 100)) + '%' : 'তথ্য নেই') + '</span></div>' +
      '</div>' +
      '<div style="display:flex;justify-content:space-between;align-items:center;margin:16px 0 8px">' +
        '<h2 style="font-size:15px;margin:0">পড়ার নোট ও হোমওয়ার্ক</h2>' +
        '<span class="acts" style="gap:6px">' +
          (s.note && phone ? '<a class="btn sm wa" target="_blank" href="' + waLink(phone, 'আসসালামু আলাইকুম। ' + s.name + '-এর পড়া ও হোমওয়ার্ক' + (s.noteDate ? ' (' + bn(s.noteDate) + ')' : '') + ':\n' + s.note) + '">পাঠান</a>' : '') +
          '<button class="btn sm ' + (noteFormOpen ? 'ghost' : 'primary') + '" data-act="toggle-note-form">' + (noteFormOpen ? 'বাতিল' : (s.note ? 'বদলান' : '+ নোট লিখুন')) + '</button>' +
        '</span>' +
      '</div>' +
      (noteFormOpen ? '<form id="nf" data-id="' + esc(s.id) + '" autocomplete="off" style="background:var(--bg);border:1px solid var(--bd);border-radius:var(--radius);padding:12px;margin-bottom:12px">' +
        '<label>আজকের পড়া / হোমওয়ার্ক<textarea name="note" rows="3" maxlength="400" placeholder="যেমন: অনুশীলনী ৩.২ এর ১-১০ নং অংক করা">' + esc(s.note || '') + '</textarea></label>' +
        '<button class="btn sm primary" type="submit">নোট সেভ করুন</button>' +
      '</form>' : '') +
      '<div style="border:1px solid var(--bd);border-radius:var(--radius);padding:8px 10px;margin-bottom:14px;background:var(--bg);font-size:14px">' +
        (s.note ? '<div style="white-space:pre-wrap">' + esc(s.note) + '</div>' + (s.noteDate ? '<small class="mu" style="display:block;margin-top:4px">আপডেট: ' + esc(bn(s.noteDate)) + '</small>' : '') : empty('কোনো পড়ার নোট বা হোমওয়ার্ক লেখা হয়নি।')) +
        ((Array.isArray(s.notes) && s.notes.length > 1) ? '<details style="margin-top:8px;border-top:1px solid var(--bd);padding-top:6px"><summary class="mu" style="cursor:pointer;font-size:12.5px">আগের নোটসমূহ (' + bn(s.notes.length - 1) + ')</summary>' +
          s.notes.slice(1).map(n => '<div style="margin-top:6px;font-size:13px;border-left:2px solid var(--bd);padding-left:8px"><div>' + esc(n.text) + '</div>' + (n.date ? '<small class="mu">' + esc(bn(n.date)) + '</small>' : '') + '</div>').join('') +
        '</details>' : '') +
      '</div>' +
      '<div style="display:flex;justify-content:space-between;align-items:center;margin:16px 0 8px">' +
        '<h2 style="font-size:15px;margin:0">পরীক্ষা ও রেজাল্ট</h2>' +
        '<button class="btn sm ' + (examFormOpen ? 'ghost' : 'primary') + '" data-act="toggle-exam-form">' + (examFormOpen ? 'বাতিল' : '+ নম্বর যোগ') + '</button>' +
      '</div>' +
      (examFormOpen ? '<form id="ef" data-id="' + esc(s.id) + '" autocomplete="off" style="background:var(--bg);border:1px solid var(--bd);border-radius:var(--radius);padding:12px;margin-bottom:12px">' +
        '<label>পরীক্ষার নাম / বিষয়<input name="title" required maxlength="60" placeholder="যেমন: অধ্যায় ৩ টেস্ট"></label>' +
        '<div class="two">' +
          '<label>প্রাপ্ত নম্বর<input name="marks" type="number" min="0" step="any" inputmode="decimal" required placeholder="যেমন: ১৮"></label>' +
          '<label>মোট নম্বর<input name="total" type="number" min="1" step="any" inputmode="decimal" required placeholder="যেমন: ২০"></label>' +
        '</div>' +
        '<label>তারিখ<input name="date" type="date" max="' + today() + '" required value="' + today() + '"></label>' +
        '<button class="btn sm primary" type="submit">নম্বর সেভ করুন</button>' +
      '</form>' : '') +
      '<div style="max-height:160px;overflow-y:auto;border:1px solid var(--bd);border-radius:var(--radius);padding:4px 10px;margin-bottom:14px">' +
        (exams.length ? exams.map(ex => {
          const pct = Math.round((ex.marks / ex.total) * 100);
          const waRes = phone ? waLink(phone, 'আসসালামু আলাইকুম। ' + s.name + ' গত ' + bn(ex.date) + ' তারিখের "' + ex.title + '" পরীক্ষায় ' + bn(ex.total) + '-এর মধ্যে ' + bn(ex.marks) + ' (' + bn(pct) + '%) নম্বর পেয়েছে।') : null;
          return '<div class="line" style="padding:8px 0"><span><b>' + esc(ex.title) + '</b><small>' + esc(bn(ex.date)) + ' • ' + bn(ex.marks) + '/' + bn(ex.total) + ' (' + bn(pct) + '%)</small></span>' +
            '<span class="acts">' +
            (waRes ? '<a class="btn sm wa" target="_blank" href="' + waRes + '">পাঠান</a>' : '') +
            '<button class="btn sm danger" data-act="delexam" data-id="' + esc(ex.id) + '">মুছুন</button></span></div>';
        }).join('') : empty('এখনো কোনো পরীক্ষার নম্বর যোগ করা হয়নি।')) +
      '</div>' +
      '<h2 style="font-size:15px;margin:16px 0 8px">পেমেন্টের ইতিহাস</h2>' +
      '<div style="max-height:160px;overflow-y:auto;border:1px solid var(--bd);border-radius:var(--radius);padding:4px 10px;margin-bottom:14px">' +
        (pays.length ? pays.map(p => '<div class="line" style="padding:8px 0"><span>' + esc(bn(p.paidAt)) + ' (' + esc(bn(p.month)) + ')<small>' + esc(p.method || 'ক্যাশ') + '</small></span>' +
          '<span class="acts"><b>' + taka(p.amount) + '</b><button class="btn sm ghost" data-act="receipt" data-id="' + esc(p.id) + '">রসিদ</button></span></div>').join('') : empty('এখনো কোনো পেমেন্ট রেকর্ড নেই।')) +
      '</div>' +
      '<h2 style="font-size:15px;margin:16px 0 8px">সাম্প্রতিক হাজিরা</h2>' +
      '<div style="max-height:140px;overflow-y:auto;border:1px solid var(--bd);border-radius:var(--radius);padding:4px 10px">' +
        (atts.length ? atts.slice(0, 15).map(a => '<div class="line" style="padding:6px 0"><span>' + esc(bn(a.date)) + '</span>' +
          '<span class="pill ' + (a.status === 'p' ? 'ok' : 'no') + '">' + (a.status === 'p' ? 'উপস্থিত' : 'অনুপস্থিত') + '</span></div>').join('') : empty('কোনো হাজিরার রেকর্ড নেই।')) +
      '</div>' +
    '</div></div>';
}

function vReceipt(id) {
  const p = P.find(x => x.id === id);
  if (!p) return '';
  const s = S.find(x => x.id === p.studentId);
  const sName = s ? s.name : 'স্টুডেন্ট';
  const tName = getTutorName() || 'টিউশন শিক্ষক';
  const phone = s ? (s.gphone || s.phone) : '';
  const text = 'মানি রসিদ\n------------------------\nশিক্ষার্থী: ' + sName +
    (s && s.cls ? '\nক্লাস: ' + s.cls : '') +
    '\nমাস: ' + bn(p.month) +
    '\nজমার তারিখ: ' + bn(p.paidAt) +
    '\nপেমেন্ট মেথড: ' + (p.method || 'ক্যাশ') +
    '\nগৃহীত টাকা: ' + taka(p.amount) +
    '\nঅবস্থা: পরিশোধিত ✅\n------------------------\nধন্যবাদ, ' + tName + '।';

  const wa = phone ? waLink(phone, text) : null;

  return '<div class="modal-overlay receipt-overlay" data-act="close-receipt">' +
    '<div class="modal" style="max-width:400px">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;border-bottom:1px solid var(--bd);padding-bottom:10px">' +
        '<h2 style="margin:0;font-size:17px">মানি রসিদ</h2>' +
        '<button class="btn sm ghost no-print" data-act="close-receipt">✕ বন্ধ</button>' +
      '</div>' +
      '<div class="receipt-box" style="background:var(--bg);border:1px dashed var(--bd);border-radius:var(--radius);padding:14px;font-family:monospace;font-size:14px;line-height:1.7;margin-bottom:14px">' +
        '<div style="font-weight:700;margin-bottom:6px;color:var(--ac)">' + esc(tName) + '</div>' +
        '<div><b>শিক্ষার্থী:</b> ' + esc(sName) + '</div>' +
        (s && s.cls ? '<div><b>ক্লাস:</b> ' + esc(s.cls) + '</div>' : '') +
        '<div><b>মাস:</b> ' + esc(bn(p.month)) + '</div>' +
        '<div><b>জমার তারিখ:</b> ' + esc(bn(p.paidAt)) + '</div>' +
        '<div><b>পেমেন্ট মেথড:</b> ' + esc(p.method || 'ক্যাশ') + '</div>' +
        '<div style="font-size:18px;margin-top:8px;border-top:1px solid var(--bd);padding-top:6px"><b class="ok">আদায়: ' + taka(p.amount) + '</b></div>' +
      '</div>' +
      '<div class="acts no-print">' +
        (wa ? '<a class="btn sm wa" target="_blank" href="' + wa + '">WhatsApp</a>' : '') +
        '<button class="btn sm primary" data-act="copy-receipt" data-text="' + esc(text) + '">কপি রসিদ</button>' +
        '<button class="btn sm ghost" onclick="window.print()">প্রিন্ট</button>' +
      '</div>' +
    '</div></div>';
}

function vBatchExam() {
  const actAll = S.filter(s => s.active);
  const batches = [...new Set(actAll.map(s => s.batch).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'bn'));
  if (batchExamBatch !== 'all' && !batches.includes(batchExamBatch)) batchExamBatch = 'all';
  const list = batchExamBatch === 'all' ? actAll : actAll.filter(s => (s.batch || '') === batchExamBatch);

  return '<div class="modal-overlay no-print" data-act="close-batch-exam">' +
    '<div class="modal">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;border-bottom:1px solid var(--bd);padding-bottom:10px">' +
        '<h2 style="margin:0;font-size:17px">📝 ব্যাচ পরীক্ষার নম্বর যোগ</h2>' +
        '<button class="btn sm ghost" data-act="close-batch-exam">✕ বন্ধ</button>' +
      '</div>' +
      (batches.length ? '<div class="filter-tabs" style="margin-bottom:12px">' +
        '<button type="button" class="filter-btn ' + (batchExamBatch === 'all' ? 'on' : '') + '" data-act="bex-batch" data-batch="all">সবাই (' + bn(actAll.length) + ')</button>' +
        batches.map(b => '<button type="button" class="filter-btn ' + (batchExamBatch === b ? 'on' : '') + '" data-act="bex-batch" data-batch="' + esc(b) + '">' + esc(b) + '</button>').join('') +
      '</div>' : '') +
      (list.length ? '<form id="bef" autocomplete="off">' +
        '<label>পরীক্ষার নাম / বিষয়<input name="title" required maxlength="60" placeholder="যেমন: সাপ্তাহিক পরীক্ষা ৫"></label>' +
        '<div class="two">' +
          '<label>মোট নম্বর<input name="total" type="number" min="1" step="any" inputmode="decimal" required placeholder="যেমন: ২০"></label>' +
          '<label>তারিখ<input name="date" type="date" max="' + today() + '" required value="' + today() + '"></label>' +
        '</div>' +
        '<div style="max-height:240px;overflow-y:auto;border:1px solid var(--bd);border-radius:var(--radius);padding:4px 10px;margin:8px 0 14px">' +
          list.map(s => '<div class="line" style="padding:7px 0">' +
            '<span><b>' + esc(s.name) + '</b><small>' + esc([s.batch, s.cls].filter(Boolean).join(' • ')) + '</small></span>' +
            '<input type="number" min="0" step="any" inputmode="decimal" name="m_' + esc(s.id) + '" placeholder="নম্বর" style="width:96px;margin:0;min-height:38px;padding:6px 8px">' +
          '</div>').join('') +
        '</div>' +
        '<p class="mu" style="font-size:12.5px;margin:0 0 12px">যারা পরীক্ষা দেয়নি তাদের ঘর ফাঁকা রাখুন।</p>' +
        '<button class="btn primary" type="submit">সব নম্বর সেভ করুন</button>' +
      '</form>' : empty('কোনো সক্রিয় স্টুডেন্ট নেই।')) +
    '</div></div>';
}

function vLock() {
  const introClass = pinIntroDone ? '' : ' pin-intro';
  pinIntroDone = true;
  const dots = [0, 1, 2, 3].map(i => '<span class="pin-dot' + (i < pinInput.length ? ' on' : '') + '" aria-hidden="true"></span>').join('');
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', '⌫'];
  return '<section class="blk pin-wrap' + introClass + (pinErr ? ' pin-error' : '') + '">' +
    '<div class="pin-lock-icon" aria-hidden="true">🔒</div>' +
    '<h2 style="margin:0 0 4px">অ্যাপ লক করা আছে</h2>' +
    '<p class="pin-subtitle">প্রবেশ করতে ৪-ডিজিট পিন দিন</p>' +
    '<div class="pin-dots" role="img" aria-label="পিনে ' + bn(pinInput.length) + 'টি সংখ্যা দেওয়া হয়েছে">' + dots + '</div>' +
    (pinErr ? '<p class="no" role="alert" style="margin:0 0 8px;font-size:13.5px;font-weight:600">ভুল পিন! আবার চেষ্টা করুন</p>' : '') +
    '<div class="pin-pad">' +
      keys.map(k => k === 'C'
        ? '<button class="pin-key utility" type="button" data-act="pin-clear" aria-label="সব সংখ্যা মুছুন">মুছুন</button>'
        : k === '⌫'
          ? '<button class="pin-key utility" type="button" data-act="pin-back" aria-label="শেষ সংখ্যা মুছুন">⌫</button>'
          : '<button class="pin-key" type="button" data-act="pin-digit" data-d="' + k + '" aria-label="' + bn(k) + '">' + bn(k) + '</button>'
      ).join('') +
    '</div>' +
  '</section>';
}

function submitPinDigit(d) {
  if (!appLocked || pinInput.length >= 4) return;
  pinInput += d;
  pinErr = false;
  if (pinInput.length === 4) {
    if (hashPin(pinInput) === getStoredPin()) {
      appLocked = false;
      pinInput = '';
      pinErr = false;
    } else {
      pinInput = '';
      pinErr = true;
    }
  }
  render();
}

function render() {
  const hasPin = Boolean(getStoredPin());
  if (appLocked && !hasPin) appLocked = false;
  if (document.body) {
    document.body.classList.toggle('is-locked', appLocked);
    document.body.classList.toggle('has-receipt', !appLocked && Boolean(receiptId));
  }
  const hl = $('#hdr-lock');
  if (hl) hl.hidden = !hasPin || appLocked;
  const hd = $('#hdr-date');
  if (hd) hd.textContent = bn(today());

  if (appLocked) {
    $('#view').innerHTML = vLock();
    return;
  }

  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  $('#view').innerHTML = { dash: vDash, stu: vStu, att: vAtt, pay: vPay, bak: vBak }[tab]() +
    (batchExamOpen ? vBatchExam() : '') +
    (ledgerId ? vLedger(ledgerId) : '') +
    (receiptId ? vReceipt(receiptId) : '');
}

/* ---------- events ---------- */
document.addEventListener('keydown', e => {
  if (appLocked) {
    if (/^[0-9]$/.test(e.key)) { e.preventDefault(); submitPinDigit(e.key); }
    else if (e.key === 'Backspace' && pinInput.length > 0) { e.preventDefault(); pinInput = pinInput.slice(0, -1); render(); }
    return;
  }
  if (e.key !== 'Escape') return;
  if (receiptId) { receiptId = null; render(); }
  else if (ledgerId) { ledgerId = null; examFormOpen = false; noteFormOpen = false; render(); }
  else if (batchExamOpen) { batchExamOpen = false; render(); }
});
document.addEventListener('input', e => {
  if (e.target.id === 'stusearch') {
    stuSearch = e.target.value;
    const el = $('#stu-list');
    if (el) el.innerHTML = stuListHtml();
  } else if (e.target.id === 'paysearch') {
    paySearch = e.target.value;
    const el = $('#pay-list');
    if (el) el.innerHTML = payListHtml();
  }
});

document.addEventListener('click', safe(async e => {
  const nb = e.target.closest('nav button');
  if (nb) {
    tab = nb.dataset.tab;
    if (tab !== 'stu') { editId = null; stuFormOpen = false; }
    ledgerId = null; receiptId = null; batchExamOpen = false; examFormOpen = false; noteFormOpen = false;
    render();
    window.scrollTo(0, 0);
    return;
  }
  const t = e.target.closest('[data-act]');
  if (!t) return;
  const act = t.dataset.act, id = t.dataset.id;
    if (t.classList.contains('modal-overlay') && e.target !== t) return;
  if (act === 'pin-digit') {
    submitPinDigit(t.dataset.d);
    return;
  }
  else if (act === 'pin-back') {
    pinInput = pinInput.slice(0, -1);
    pinErr = false;
    render();
    return;
  }
  else if (act === 'pin-clear') {
    pinInput = '';
    pinErr = false;
    render();
    return;
  }
  else if (act === 'lock-now') {
    if (!getStoredPin()) return;
    appLocked = true;
    pinInput = '';
    pinErr = false;
    pinIntroDone = false;
    ledgerId = null; receiptId = null;
    render();
    return;
  }
  else if (act === 'toggle-pin-off') {
    pinOffOpen = !pinOffOpen;
    render();
    return;
  }
  else if (act === 'dismiss-bak') {
    bakAlertDismissed = true;
    render();
    return;
  }
  else if (act === 'copy-dues') {
    const m = thisMonth();
    const act = S.filter(s => s.active && (isEnrolledInMonth(s, m) || paidOf(s.id, m) > 0));
    const dues = act.map(s => ({ s, due: s.fee - paidOf(s.id, m) })).filter(x => x.due > 0);
    if (!dues.length) return toast('কোনো বাকি নেই');
    const total = dues.reduce((a, x) => a + x.due, 0);
    const txt = 'বকেয়ার তালিকা (' + bn(m) + '):\n' +
      dues.map((x, i) => bn(i + 1) + '. ' + x.s.name + (x.s.cls ? ' (' + x.s.cls + ')' : '') + ' — ' + taka(x.due)).join('\n') +
      '\n\nমোট বাকি: ' + taka(total);
    await navigator.clipboard.writeText(txt);
    toast('বকেয়ার তালিকা কপি হয়েছে');
    return;
  }
  if (act === 'toggle-stu-form') {
    stuFormOpen = !stuFormOpen;
    if (!stuFormOpen) editId = null;
    render();
  }
  else if (act === 'stu-filter') {
    stuFilter = t.dataset.filter;
    render();
  }
  else if (act === 'att-batch') {
    attBatch = t.dataset.batch || 'all';
    render();
  }
  else if (act === 'att-routine') {
    attRoutineOnly = !attRoutineOnly;
    render();
  }
  else if (act === 'att-summary') {
    attSummaryOpen = !attSummaryOpen;
    render();
  }
  else if (act === 'toggle-pay-overview') {
    payOverviewOpen = !payOverviewOpen;
    render();
  }
  else if (act === 'toggle-exam-form') {
    examFormOpen = !examFormOpen;
    render();
  }
  else if (act === 'toggle-note-form') {
    noteFormOpen = !noteFormOpen;
    render();
  }
  else if (act === 'toggle-exp-form') {
    expFormOpen = !expFormOpen;
    render();
  }
  else if (act === 'delexp') {
    if (!confirm('এই খরচের হিসাব মুছবেন?')) return;
    await del('expenses', id);
    await load();
    toast('মুছে ফেলা হয়েছে');
  }
  else if (act === 'delexam') {
    if (!confirm('এই পরীক্ষার নম্বর মুছবেন?')) return;
    await del('exams', id);
    await load();
    toast('মুছে ফেলা হয়েছে');
  }
  else if (act === 'edit') {
    editId = id;
    stuFormOpen = true;
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  else if (act === 'cancel') {
    editId = null;
    stuFormOpen = false;
    render();
  }
  else if (act === 'ledger') { ledgerId = id; examFormOpen = false; noteFormOpen = false; render(); }
  else if (act === 'close-ledger') { ledgerId = null; examFormOpen = false; noteFormOpen = false; render(); }
  else if (act === 'receipt') { receiptId = id; render(); }
  else if (act === 'close-receipt') { receiptId = null; render(); }
  else if (act === 'goto-pay') {
    if (t.dataset.month) payMonth = t.dataset.month;
    tab = 'pay';
    ledgerId = null; receiptId = null; examFormOpen = false; noteFormOpen = false;
    render();
    window.scrollTo(0, 0);
  }
  else if (act === 'copy-receipt') {
    await navigator.clipboard.writeText(t.dataset.text || '');
    toast('রসিদ কপি হয়েছে');
  }
  else if (act === 'open-batch-exam') {
    batchExamBatch = tab === 'att' ? attBatch : 'all';
    batchExamOpen = true;
    render();
  }
  else if (act === 'close-batch-exam') {
    batchExamOpen = false;
    render();
  }
  else if (act === 'bex-batch') {
    batchExamBatch = t.dataset.batch || 'all';
    render();
  }
  else if (act === 'rep-prev-m') {
    repMonth = prevMonthStr(repMonth);
    render();
  }
  else if (act === 'rep-next-m') {
    repMonth = nextMonthStr(repMonth);
    render();
  }
  else if (act === 'rcopy') {
    await navigator.clipboard.writeText(report(repMonth));
    toast('রিপোর্ট কপি হয়েছে');
  }
  else if (act === 'att-prev-d') {
    attDate = shiftDateStr(attDate, -1);
    render();
  }
  else if (act === 'att-next-d') {
    const nxt = shiftDateStr(attDate, 1);
    if (nxt > today()) return toast('ভবিষ্যতের তারিখে হাজিরা দেওয়া যাবে না');
    attDate = nxt;
    render();
  }
  else if (act === 'pay-prev-m') {
    payMonth = prevMonthStr(payMonth);
    render();
  }
  else if (act === 'pay-next-m') {
    payMonth = nextMonthStr(payMonth);
    render();
  }
  else if (act === 'exp-csv-att') {
    const m = attDate.slice(0, 7);
    const [yy, mm] = m.split('-').map(Number);
    const daysInM = new Date(yy, mm, 0).getDate();
    const list = attFilteredStudents();
    downloadCSV('হাজিরা_শীট_' + m, list.map(s => {
      const row = { নাম: s.name, ব্যাচ: s.batch || '' };
      let pCnt = 0, aCnt = 0;
      for (let d = 1; d <= daysInM; d++) {
        const keyDate = m + '-' + pad(d);
        const st = (attOf(s.id, keyDate) || {}).status;
        if (st === 'p') pCnt++; else if (st === 'a') aCnt++;
        row[bn(d)] = st === 'p' ? 'উপস্থিত' : st === 'a' ? 'অনুপস্থিত' : '-';
      }
      row['মোট_উপস্থিত'] = pCnt;
      row['মোট_অনুপস্থিত'] = aCnt;
      return row;
    }));
  }
  else if (act === 'print-att') {
    const m = attDate.slice(0, 7);
    const [yy, mm] = m.split('-').map(Number);
    const daysInM = new Date(yy, mm, 0).getDate();
    const list = attFilteredStudents();
    if (!list.length) return toast('প্রিন্ট করার মতো কোনো স্টুডেন্ট নেই');
    let th = '<tr><th>নাম</th>';
    for (let d = 1; d <= daysInM; d++) th += '<th>' + bn(d) + '</th>';
    th += '<th>উপ.</th><th>অনু.</th></tr>';
    const trs = list.map(s => {
      let row = '<tr><td>' + esc(s.name) + '</td>', pCnt = 0, aCnt = 0;
      for (let d = 1; d <= daysInM; d++) {
        const st = (attOf(s.id, m + '-' + pad(d)) || {}).status;
        if (st === 'p') pCnt++; else if (st === 'a') aCnt++;
        row += '<td>' + (st === 'p' ? '✓' : st === 'a' ? '✕' : '·') + '</td>';
      }
      return row + '<td>' + bn(pCnt) + '</td><td>' + bn(aCnt) + '</td></tr>';
    }).join('');
    printSection('মাসিক হাজিরা শীট (' + bn(m) + ')', '<table>' + th + trs + '</table>');
  }
  else if (act === 'exp-csv-stu') {
    downloadCSV('স্টুডেন্ট_তালিকা_' + today(), S.map(s => ({
      নাম: s.name,
      ক্লাস: s.cls,
      বিষয়: s.subject,
      ব্যাচ: s.batch,
      সময়: s.time,
      রুটিন: daysLabel(s.days),
      টার্গেট_ক্লাস: s.targetClasses || '',
      শুরুর_তারিখ: s.joinDate,
      ফোন: s.phone,
      অভিভাবকের_ফোন: s.gphone,
      মাসিক_ফি: s.fee,
      অবস্থা: s.active ? 'সক্রিয়' : 'নিষ্ক্রিয়'
    })));
  }
  else if (act === 'print-stu') {
    if (!S.length) return toast('প্রিন্ট করার মতো কোনো স্টুডেন্ট নেই');
    let rows = '';
    S.forEach(s => {
      rows += '<tr><td>' + esc(s.name) + '</td><td>' + esc(s.cls) + '</td><td>' + esc(s.subject) + '</td><td>' + esc(s.batch || '') + '</td><td>' + esc([daysLabel(s.days), s.time].filter(Boolean).join(' • ')) + '</td><td>' + esc(s.joinDate || '') + '</td><td>' + esc(s.phone || '') + '</td><td>' + esc(s.gphone || '') + '</td><td>' + taka(s.fee) + '</td><td>' + (s.active ? 'সক্রিয়' : 'নিষ্ক্রিয়') + '</td></tr>';
    });
    printSection('স্টুডেন্ট তালিকা', '<table><tr><th>নাম</th><th>ক্লাস</th><th>বিষয়</th><th>ব্যাচ</th><th>রুটিন ও সময়</th><th>শুরুর তারিখ</th><th>ফোন</th><th>অভিভাবক ফোন</th><th>ফি</th><th>অবস্থা</th></tr>' + rows + '</table>');
  }
  else if (act === 'exp-csv-pay') {
    const mPay = P.filter(p => p.month === payMonth).sort((a, b) => b.paidAt.localeCompare(a.paidAt));
    downloadCSV('পেমেন্ট_রিপোর্ট_' + payMonth, mPay.map(p => ({
      তারিখ: p.paidAt,
      স্টুডেন্ট: sname(p.studentId),
      মাস: p.month,
      পদ্ধতি: p.method || 'ক্যাশ',
      টাকা: p.amount
    })));
  }
  else if (act === 'exp-csv-exp') {
    const mExp = X.filter(x => x.month === payMonth).sort((a, b) => b.date.localeCompare(a.date));
    downloadCSV('খরচ_রিপোর্ট_' + payMonth, mExp.map(x => ({
      তারিখ: x.date,
      মাস: x.month,
      বিবরণ: x.title,
      টাকা: x.amount
    })));
  }
  else if (act === 'print-pay') {
    let rows = '';
    P.filter(p => p.month === payMonth).sort((a, b) => b.paidAt.localeCompare(a.paidAt)).forEach(p => {
      rows += '<tr><td>' + esc(bn(p.paidAt)) + '</td><td>' + esc(sname(p.studentId)) + '</td><td>' + esc(bn(p.month)) + '</td><td>' + esc(p.method || 'ক্যাশ') + '</td><td>' + taka(p.amount) + '</td></tr>';
    });
    let erows = '';
    X.filter(x => x.month === payMonth).sort((a, b) => b.date.localeCompare(a.date)).forEach(x => {
      erows += '<tr><td>' + esc(bn(x.date)) + '</td><td>' + esc(bn(x.month)) + '</td><td>' + esc(x.title) + '</td><td>' + taka(x.amount) + '</td></tr>';
    });
    printSection('পেমেন্ট ও খরচ রিপোর্ট (' + bn(payMonth) + ')', '<h2>পেমেন্ট তালিকা</h2><table><tr><th>তারিখ</th><th>স্টুডেন্ট</th><th>মাস</th><th>পদ্ধতি</th><th>টাকা</th></tr>' + rows + (rows ? '' : '<tr><td colspan="5">কোনো পেমেন্ট নেই</td></tr>') + '</table><h2>খরচ তালিকা</h2><table><tr><th>তারিখ</th><th>মাস</th><th>বিবরণ</th><th>টাকা</th></tr>' + erows + (erows ? '' : '<tr><td colspan="4">কোনো খরচ নেই</td></tr>') + '</table>');
  }
  else if (act === 'delstu') {
    if (!confirm('এই স্টুডেন্টের সব হাজিরা ও বেতনের রেকর্ডসহ মুছে যাবে। নিশ্চিত?')) return;
    await removeStudent(id); if (editId === id) editId = null; if (ledgerId === id) ledgerId = null; await load(); toast('মুছে ফেলা হয়েছে');
  } else if (act === 'att') {
    const key = id + '|' + attDate, r = A.find(a => a.key === key);
    if (r && r.status === t.dataset.st) await del('attendance', key);
    else await put('attendance', { key, studentId: id, date: attDate, status: t.dataset.st });
    await load();
  } else if (act === 'att-today-p' || act === 'att-today-a') {
    const d = today();
    const st = act === 'att-today-p' ? 'p' : 'a';
    await put('attendance', { key: id + '|' + d, studentId: id, date: d, status: st });
    await load();
    toast(st === 'p' ? 'উপস্থিত করা হয়েছে' : 'অনুপস্থিত করা হয়েছে');
  } else if (act === 'att-all-p') {
    const actStudents = attFilteredStudents();
    if (!actStudents.length) return toast('কোনো সক্রিয় স্টুডেন্ট নেই');
    await multi((s, a) => {
      actStudents.forEach(st => {
        a.put({ key: st.id + '|' + attDate, studentId: st.id, date: attDate, status: 'p' });
      });
    });
    await load();
    toast(bn(actStudents.length) + ' জনকে উপস্থিত করা হয়েছে');
  } else if (act === 'att-clear') {
    const actStudents = attFilteredStudents();
    if (!actStudents.length) return toast('কোনো সক্রিয় স্টুডেন্ট নেই');
    await multi((s, a) => {
      actStudents.forEach(st => {
        a.delete(st.id + '|' + attDate);
      });
    });
    await load();
    toast('হাজিরা মুছে ফেলা হয়েছে');
  } else if (act === 'pay') {
    const row = t.closest('.row');
    const amt = Number(enDigits(row.querySelector('input[type=number]').value));
    const method = row.querySelector('.pay-method') ? row.querySelector('.pay-method').value : 'ক্যাশ';
    const pdate = row.querySelector('.pay-date') && row.querySelector('.pay-date').value ? row.querySelector('.pay-date').value : today();
    const studentId = row.dataset.id;
    const student = S.find(s => s.id === studentId);

    if (!student) {
      return toast('স্টুডেন্টের তথ্য পাওয়া যায়নি');
    }

    if (!Number.isInteger(amt) || amt <= 0) {
      return toast('সঠিক টাকার অঙ্ক দিন');
    }

    if (!pdate || pdate > today()) {
      return toast('ভবিষ্যতের তারিখে জমা নেওয়া যাবে না');
    }

    const due = student.fee - paidOf(studentId, payMonth);

    if (due <= 0) {
      return toast('এই মাসের বেতন ইতিমধ্যে পরিশোধিত');
    }

    if (amt > due) {
      return toast('বাকি টাকার বেশি জমা নেওয়া যাবে না');
    }

    await put('payments', {
      id: uid(),
      studentId,
      month: payMonth,
      amount: amt,
      method,
      paidAt: pdate
    });

    await load();
    toast('জমা হয়েছে');
  } else if (act === 'delpay') {
    if (!confirm('এই জমার হিসাবটি মুছবেন?')) return;
    await del('payments', id); await load();
  } else if (act === 'exp') {
    const file = new File([backupHtml()], 'tuition-backup-' + today() + '.html', { type: 'text/html' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: 'টিউশন ব্যাকআপ' }); markBackup(); render(); toast('ব্যাকআপ সেভ হয়েছে'); return; }
      catch (err) { if (err && err.name === 'AbortError') return; }
    }
    const url = URL.createObjectURL(file);
    const a = document.createElement('a'); a.href = url; a.download = file.name;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    markBackup(); render(); toast('ব্যাকআপ ডাউনলোড হচ্ছে');
  } else if (act === 'share-bak-wa') {
    await shareBackupWhatsApp();
  } else if (act === 'share-report-wa') {
    await shareReportWhatsApp();
  } else if (act === 'rep') { repOpen = !repOpen; render(); }
  else if (act === 'data') { dataOpen = !dataOpen; render(); }
  else if (act === 'rshare') {
    const text = report(repMonth);
    if (navigator.share) { try { await navigator.share({ text }); return; } catch (err) { if (err && err.name === 'AbortError') return; } }
    await navigator.clipboard.writeText(text); toast('কপি হয়েছে');
  }
}));

document.addEventListener('submit', safe(async e => {
  if (e.target.id === 'tf') {
    e.preventDefault();
    const name = String(new FormData(e.target).get('tutorName') || '').trim();
    setTutorName(name);
    render();
    toast(name ? 'প্রোফাইল নাম সেভ হয়েছে' : 'প্রোফাইল নাম মুছে ফেলা হয়েছে');
    return;
  }
  if (e.target.id === 'bef') {
    e.preventDefault();
    const f = new FormData(e.target);
    const title = String(f.get('title') || '').trim();
    const total = Number(enDigits(f.get('total')));
    const date = String(f.get('date') || today());
    if (!title) return toast('পরীক্ষার নাম লিখুন');
    if (!Number.isFinite(total) || total <= 0) return toast('সঠিক মোট নম্বর দিন');
    if (!date || date > today()) return toast('সঠিক তারিখ দিন');
    const items = [];
    for (const [k, v] of f.entries()) {
      if (!k.startsWith('m_')) continue;
      const raw = String(v || '').trim();
      if (!raw) continue;
      const marks = Number(enDigits(raw));
      if (!Number.isFinite(marks) || marks < 0 || marks > total) {
        return toast('প্রাপ্ত নম্বর ০ থেকে মোট নম্বরের মধ্যে দিন');
      }
      items.push({ id: uid(), studentId: k.slice(2), title, marks, total, date });
    }
    if (!items.length) return toast('অন্তত একজনের নম্বর লিখুন');
    await multi((s, a, p, ex) => {
      items.forEach(item => ex.put(item));
    });
    batchExamOpen = false;
    await load();
    toast(bn(items.length) + ' জনের নম্বর সেভ হয়েছে');
    return;
  }
  if (e.target.id === 'pf') {
    e.preventDefault();
    const pin = enDigits(String(new FormData(e.target).get('pin') || '').trim());
    if (!/^\d{4}$/.test(pin)) return toast('৪ সংখ্যার সঠিক পিন দিন');
    setStoredPin(hashPin(pin));
    pinOffOpen = false;
    render();
    toast('পিন লক চালু হয়েছে');
    return;
  }
  if (e.target.id === 'pof') {
    e.preventDefault();
    const pin = enDigits(String(new FormData(e.target).get('pin') || '').trim());
    if (hashPin(pin) !== getStoredPin()) return toast('বর্তমান পিন মেলেনি');
    setStoredPin('');
    pinOffOpen = false;
    appLocked = false;
    render();
    toast('পিন লক বন্ধ হয়েছে');
    return;
  }
  if (e.target.id === 'nf') {
    e.preventDefault();
    const f = new FormData(e.target);
    const studentId = e.target.dataset.id;
    const stu = S.find(s => s.id === studentId);
    if (!stu) return toast('স্টুডেন্টের তথ্য পাওয়া যায়নি');
    const note = String(f.get('note') || '').trim();
    const prevNotes = Array.isArray(stu.notes) ? stu.notes : (stu.note ? [{ text: stu.note, date: stu.noteDate || '' }] : []);
    const notes = note ? [{ text: note, date: today() }, ...prevNotes.filter(n => !(n.text === note && n.date === today()))].slice(0, 20) : prevNotes;
    await put('students', { ...stu, note, noteDate: note ? today() : '', notes });
    noteFormOpen = false;
    await load();
    toast('নোট সেভ হয়েছে');
    return;
  }
  if (e.target.id === 'xf') {
    e.preventDefault();
    const f = new FormData(e.target);
    const title = String(f.get('title') || '').trim();
    const amount = Number(enDigits(f.get('amount')));
    const date = String(f.get('date') || today());
    if (!title) return toast('খরচের বিবরণ লিখুন');
    if (!Number.isInteger(amount) || amount <= 0) return toast('সঠিক টাকার অঙ্ক দিন');
    if (!date || date > today()) return toast('সঠিক তারিখ দিন');
    await put('expenses', { id: uid(), title, amount, month: payMonth, date });
    expFormOpen = false;
    await load();
    toast('খরচ সেভ হয়েছে');
    return;
  }
  if (e.target.id === 'ef') {
    e.preventDefault();
    const f = new FormData(e.target);
    const studentId = e.target.dataset.id;
    const title = String(f.get('title') || '').trim();
    const marks = Number(enDigits(f.get('marks')));
    const total = Number(enDigits(f.get('total')));
    const date = String(f.get('date') || today());
    if (!title) return toast('পরীক্ষার নাম লিখুন');
    if (!Number.isFinite(total) || total <= 0) return toast('সঠিক মোট নম্বর দিন');
    if (!Number.isFinite(marks) || marks < 0 || marks > total) return toast('প্রাপ্ত নম্বর ০ থেকে মোট নম্বরের মধ্যে দিন');
    if (!date || date > today()) return toast('সঠিক তারিখ দিন');
    await put('exams', { id: uid(), studentId, title, marks, total, date });
    examFormOpen = false;
    await load();
    toast('নম্বর সেভ হয়েছে');
    return;
  }
  if (e.target.id !== 'sf') return;
  e.preventDefault();
  const f = new FormData(e.target), name = String(f.get('name')).trim(), fee = Number(enDigits(f.get('fee')));
  const joinDate = String(f.get('joinDate') || '');
  const tcRaw = enDigits(String(f.get('targetClasses') || '').trim());
  const targetClasses = tcRaw ? Number(tcRaw) : 0;
  const days = f.getAll('days').map(Number).filter(n => Number.isInteger(n) && n >= 0 && n <= 6);
  if (!joinDate || joinDate > today()) return toast('সঠিক শুরুর তারিখ দিন');
  if (!name) return toast('নাম লিখুন');
  if (!Number.isInteger(fee) || fee < 0) return toast('ফি পূর্ণ সংখ্যায় দিন');
  if (!Number.isInteger(targetClasses) || targetClasses < 0) return toast('টার্গেট ক্লাস পূর্ণ সংখ্যায় দিন');
  const old = S.find(s => s.id === editId);
  await put('students', {
    id: old ? old.id : uid(),
    name,
    joinDate,
    cls: String(f.get('cls')).trim(),
    subject: String(f.get('subject')).trim(),
    batch: String(f.get('batch') || '').trim(),
    time: String(f.get('time') || '').trim(),
    days,
    targetClasses,
    note: old ? (old.note || '') : '',
    noteDate: old ? (old.noteDate || '') : '',
    notes: old ? (Array.isArray(old.notes) ? old.notes : (old.note ? [{ text: old.note, date: old.noteDate || '' }] : [])) : [],
    phone: String(f.get('phone')).trim(),
    gphone: String(f.get('gphone')).trim(),
    fee,
    active: f.get('active') === 'on',
    createdAt: old ? old.createdAt : Date.now()
  });
  editId = null;
  stuFormOpen = false;
  await load();
  toast('সেভ হয়েছে');
}));

document.addEventListener('change', safe(async e => {
  const t = e.target;
  if (t.id === 'attd' && t.value) {
    if (t.value > today()) {
      attDate = today();
      toast('ভবিষ্যতের তারিখে হাজিরা দেওয়া যাবে না');
    } else {
      attDate = t.value;
    }
    render();
  }
  else if (t.id === 'paym' && t.value) { payMonth = t.value; render(); }
  else if (t.id === 'repm' && t.value) { repMonth = t.value; render(); }
  else if (t.id === 'payinact') { payShowInactive = t.checked; render(); }
  else if (t.id === 'imp') {
    const file = t.files[0]; if (!file) return;
    let d; try { d = await readBackup(file); } catch (x) { t.value = ''; throw new Error('ফাইলটি পড়া যায়নি'); }
    if (!confirm('বর্তমান সব ডেটা মুছে ব্যাকআপের ডেটা বসবে। নিশ্চিত?')) { t.value = ''; return; }
    try { await importAll(d); } finally { t.value = ''; }
    await load(); toast('ডেটা ফিরিয়ে আনা হয়েছে');
  }
}));

/* ---------- WhatsApp Share ---------- */

async function shareTextViaWhatsApp(text) {
  if (navigator.share) {
    try {
      await navigator.share({ text: text });
      toast('হোয়াটসঅ্যাপে পাঠানো হয়েছে');
      return;
    } catch (err) {
      if (err.name !== 'AbortError') console.error(err);
    }
  }
  const url = 'https://wa.me/?text=' + encodeURIComponent(text);
  window.open(url, '_blank');
  toast('হোয়াটসঅ্যাপ খুলে গেছে — পাঠান চাপুন');
}

async function shareFileViaWhatsApp(file) {
  if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'টিউশন ব্যাকআপ' });
      toast('ফাইল শেয়ার করা হয়েছে');
      return;
    } catch (err) {
      if (err.name !== 'AbortError') console.error(err);
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url; a.download = file.name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast('ফাইল ডাউনলোড হয়েছে — হোয়াটসঅ্যাপে অটাচ করে পাঠান');
}

async function shareBackupWhatsApp() {
  const html = backupHtml();
  const file = new File([html], 'tuition-backup-' + today() + '.html', { type: 'text/html' });
  await shareFileViaWhatsApp(file);
  markBackup();
}

async function shareReportWhatsApp(m = repMonth) {
  const text = report(m);
  await shareTextViaWhatsApp(text);
}

/* ---------- start ---------- */
(async () => {
  try {
    db = await openDb();
    await load();
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
  } catch (err) {
    console.error(err);
    $('#view').textContent = 'ডেটাবেস চালু করা যায়নি। প্রাইভেট মোড বন্ধ করে আবার খুলুন।';
  }
})();
if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) {
  addEventListener('load', () => {
    const hadCtrl = Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker.register('sw.js').catch(() => {});
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadCtrl) toast('নতুন আপডেট ইনস্টল হয়েছে — রিফ্রেশ করুন');
    });
  });
}





