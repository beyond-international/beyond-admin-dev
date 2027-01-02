// 運営の Web 画面（④運営の核）。素の JS・ビルドなし。docs/supabase-ikou.md 7章・13章、docs/screen-admin.md
// - ログインは Supabase Auth の Google ログイン（supabase-js）。運営の API（Edge Function admin）にアクセストークンを付けて呼ぶ
// - データは全部 API 経由。画面は DB を直接触らない
(function () {
  'use strict';
  var CFG = window.BEYOND_ADMIN;
  var sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey);
  var S = { session: null, me: null, page: '', query: {} };
  var WD = ['月', '火', '水', '木', '金', '土', '日'];
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var app = $('#app');
  // 開発用の印（2026-12-02）：本番と見分けるため、開発用だけ、いちばん上に帯を出し、上の帯の色を変え、タブの題名に【開発用】を付ける
  (function markEnv() {
    if (!CFG.envLabel) return;
    document.body.classList.add('is-dev');
    document.title = '【' + CFG.envLabel + '】' + document.title;
    var bar = document.createElement('div');
    bar.className = 'devbar';
    bar.textContent = 'これは' + CFG.envLabel + '（練習用）の画面です。ここで入れた内容は、本番には入りません。';
    document.body.insertBefore(bar, document.body.firstChild);
  })();

  // ---------- 小物 ----------
  function esc(s) { return String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function p2(n) { return (n < 10 ? '0' : '') + n; }
  function hm(min) { return min === null || min === undefined || min === '' ? '' : p2(Math.floor(min / 60)) + ':' + p2(min % 60); }
  function toMin(s) { var m = /^(\d{1,2}):(\d{2})$/.exec(String(s || '').trim()); return m ? Number(m[1]) * 60 + Number(m[2]) : null; }
  function wdOf(ymd) { var p = ymd.split('-'); return WD[(new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).getUTCDay() + 6) % 7]; }
  function fmtD(ymd) { if (!ymd) return ''; var p = ymd.split('-'); return (+p[1]) + '/' + (+p[2]) + '（' + wdOf(ymd) + '）'; }
  function fmtDT(iso) { if (!iso) return ''; var d = new Date(iso); return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes()); }
  function addMonths(ym, n) { var p = ym.split('-'); var d = new Date(Date.UTC(+p[0], +p[1] - 1 + n, 1)); return d.getUTCFullYear() + '-' + p2(d.getUTCMonth() + 1); }
  function addDays(ymd, n) { var p = ymd.split('-'); var d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + n)); return d.getUTCFullYear() + '-' + p2(d.getUTCMonth() + 1) + '-' + p2(d.getUTCDate()); }
  function lastDay(ym) { var p = ym.split('-'); return new Date(Date.UTC(+p[0], +p[1], 0)).getUTCDate(); }
  function today() { return S.me ? S.me.today : new Date(Date.now() + 9 * 3600 * 1000).toISOString().substring(0, 10); }
  function teacherName(id) { var t = (S.me ? S.me.teachers : []).find(function (x) { return x.id === id; }); return t ? t.name : id; }
  function opts(list, cur, labelOf, valueOf, blank) {
    var h = blank !== undefined ? '<option value="">' + esc(blank) + '</option>' : '';
    list.forEach(function (x) { var v = valueOf ? valueOf(x) : x, l = labelOf ? labelOf(x) : x; h += '<option value="' + esc(v) + '"' + (String(v) === String(cur) ? ' selected' : '') + '>' + esc(l) + '</option>'; });
    return h;
  }
  function timeOptions(cur, step, from, to) {
    // 刻みに合わない今の値（例：固定枠 16:50。名簿の取り込みで入る）も選択肢に足す。足さないと「--:--」になり、保存で時刻が消える（2026-11-24）
    var list = [], c = toMin(cur);
    for (var m = from || 540; m <= (to || 1320); m += step || 15) list.push(m);
    if (c !== null && list.indexOf(c) < 0) { list.push(c); list.sort(function (a, b) { return a - b; }); }
    return '<option value="">--:--</option>' + list.map(function (m) { return '<option value="' + hm(m) + '"' + (m === c ? ' selected' : '') + '>' + hm(m) + '</option>'; }).join('');
  }
  function checks(name, list, cur, labelOf, valueOf) {
    return '<div class="checks">' + list.map(function (x) { var v = valueOf ? valueOf(x) : x, l = labelOf ? labelOf(x) : x; return '<label><input type="checkbox" name="' + esc(name) + '" value="' + esc(v) + '"' + ((cur || []).indexOf(v) >= 0 ? ' checked' : '') + '>' + esc(l) + '</label>'; }).join('') + '</div>';
  }
  /** 固定枠の期間（2026-12-22）：「（3/1 から）」「（2/28 まで）」「（1/18 から 2/28 まで）」。空＝ずっと（何も添えない） */
  function fixedPeriodText(f) {
    var md = function (ymd) { var p = String(ymd).split('-'); return (+p[1]) + '/' + (+p[2]); };
    var a = [];
    if (f.from) a.push(md(f.from) + ' から');
    if (f.until) a.push(md(f.until) + ' まで');
    return a.length ? '（' + a.join(' ') + '）' : '';
  }
  function fixedText(s) { return (s.fixedSlots || []).map(function (f) { return f.weekday + ' ' + f.start + ' ' + teacherName(f.teacherId) + (f.weeks && f.weeks.length ? '（第' + f.weeks.join('・') + '）' : '') + fixedPeriodText(f); }).join('／'); }
  /** 「回数を出さない」の札（名簿の hide_count。そのつどお支払いの方。2026-12-15） */
  var HIDE_COUNT_TIP = '残り回数を生徒さんの画面に出さない（そのつどお支払いの方。月の回数は 1 か月に取れる上限・翌月に持ち越さない）';
  function hideCountTag(s) { return s && s.hideCount ? ' <span class="tag blue" title="' + esc(HIDE_COUNT_TIP) + '">回数を出さない</span>' : ''; }
  function tags(list) { var color = { '同期待ち': 'yellow', '枠外': 'red', '休会中': 'orange', '退会': 'orange', 'メモあり': 'blue', '回数戻し済': '', 'LINE未連携': '', '休会6か月超': 'orange', '要確認': 'red' }; return (list || []).map(function (t) { return '<span class="tag ' + (color[t] || 'green') + '">' + esc(t) + '</span>'; }).join(''); }
  function toast(msg, kind) {
    var el = document.createElement('div'); el.className = 't' + (kind === 'err' ? ' err' : ''); el.textContent = msg;
    $('#toast').appendChild(el); setTimeout(function () { el.remove(); }, kind === 'err' ? 7000 : 3500);
  }
  function formData(form) {
    var o = {};
    $$('input, select, textarea', form).forEach(function (el) {
      if (!el.name) return;
      if (el.type === 'checkbox') { if (!o[el.name] || !Array.isArray(o[el.name])) o[el.name] = []; if (el.checked) o[el.name].push(el.value); }
      else o[el.name] = el.value;
    });
    return o;
  }

  // ---------- API ----------
  function api(action, params) {
    if (!S.session) return Promise.resolve({ ok: false, code: 'auth', error: 'ログインしてください' });
    return fetch(CFG.apiUrl, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + S.session.access_token }, body: JSON.stringify({ action: action, params: params || {} }) })
      .then(function (r) { return r.text().then(function (t) { try { return JSON.parse(t); } catch (e) { return { ok: false, error: '応答が読めません（HTTP ' + r.status + '）' }; } }); })
      .catch(function (e) { return { ok: false, error: '通信できません（' + e.message + '）' }; })
      .then(function (res) {
        if (res && res.code === 'auth') { S.me = null; render(); }
        return res;
      });
  }
  function busy(btn, on) { if (btn) { btn.disabled = on; btn.dataset.label = btn.dataset.label || btn.textContent; btn.textContent = on ? '処理中…' : btn.dataset.label; } }

  // ---------- モーダル ----------
  function openModal(o) {
    var root = $('#modal-root');
    var bg = document.createElement('div'); bg.className = 'modal-bg';
    bg.innerHTML = '<div class="modal ' + (o.size || '') + '"><div class="mh"><span>' + esc(o.title) + '</span><button type="button" class="x" title="閉じる">×</button></div><div class="mb">' + o.body + '</div>' +
      '<div class="mf">' + (o.left ? '<div class="left">' + o.left + '</div>' : '') + (o.footer || '<button type="button" class="btn sub close">閉じる</button>') + '</div></div>';
    root.appendChild(bg);
    var close = function () { bg.remove(); };
    $('.x', bg).onclick = close;
    $$('.close', bg).forEach(function (b) { b.onclick = close; });
    $$('.mf a[href^="#"]', bg).forEach(function (a) { a.addEventListener('click', close); });
    bg.addEventListener('click', function (e) { if (e.target === bg && !o.sticky) close(); });
    if (o.onOpen) o.onOpen(bg, close);
    return { el: bg, close: close };
  }
  function confirmBox(title, text, okLabel, danger) {
    return new Promise(function (resolve) {
      var m = openModal({ title: title, size: 'narrow', sticky: true, body: '<div style="white-space:pre-wrap">' + esc(text) + '</div>',
        footer: '<button type="button" class="btn sub close">やめる</button><button type="button" class="btn ' + (danger ? 'danger' : '') + ' ok">' + esc(okLabel || 'OK') + '</button>',
        onOpen: function (bg, close) { $('.ok', bg).onclick = function () { close(); resolve(true); }; $$('.close, .x', bg).forEach(function (b) { b.addEventListener('click', function () { resolve(false); }); }); } });
    });
  }
  function promptBox(title, text, label) {
    return new Promise(function (resolve) {
      openModal({ title: title, size: 'narrow', sticky: true, body: '<div style="white-space:pre-wrap;margin-bottom:8px">' + esc(text) + '</div><div class="field"><label>' + esc(label) + '</label><input type="text" name="v" autofocus></div>',
        footer: '<button type="button" class="btn sub close">やめる</button><button type="button" class="btn ok">OK</button>',
        onOpen: function (bg, close) { $('.ok', bg).onclick = function () { var v = $('input[name=v]', bg).value; close(); resolve(v); }; $$('.close, .x', bg).forEach(function (b) { b.addEventListener('click', function () { resolve(null); }); }); } });
    });
  }
  function showMsg(bg, text, kind) { var m = $('.fmsg', bg); if (!m) { m = document.createElement('div'); m.className = 'fmsg'; $('.mb', bg).prepend(m); } m.innerHTML = text ? '<div class="msg ' + kind + '">' + esc(text) + '</div>' : ''; if (text) $('.mb', bg).scrollIntoView({ block: 'start' }); }

  // ---------- 枠組みとログイン ----------
  var PAGES = [['home', 'ホーム'], ['timetable', '時間割'], ['registrations', 'LINE連携'], ['students', '生徒'], ['teachers', '先生'], ['shifts', 'シフト'], ['bookings', '予約'], ['results', '実績'], ['settings', '設定'], ['logs', 'ログ'], ['staff', 'スタッフ']];
  // スマホ幅（2026-12-30 にん「PC でできてスマホでできないことを無くす」。社長はスマホだけで使う）：全部のページを、スマホで最後まで操作できる形にする。docs/screen-admin.md 17章
  function isNarrow() { return window.matchMedia && window.matchMedia('(max-width: 640px)').matches; }
  function shell(inner) {
    var nav = PAGES.map(function (p) { return '<a href="#' + p[0] + '" class="' + (S.page === p[0] ? 'on' : '') + '">' + p[1] + '</a>'; }).join('');
    app.innerHTML = '<div class="topbar"><div class="brand">' + esc(CFG.schoolName) + ' 予約管理' + (CFG.envLabel ? '<span class="env">' + esc(CFG.envLabel) + '</span>' : '') + '</div>' +
      '<button type="button" class="navbtn" id="navbtn" aria-label="メニュー">☰</button><nav>' + nav + '</nav>' +
      '<div class="who">' + esc(S.me.staff.name || S.me.staff.email) + ' <button type="button" id="logout">ログアウト</button></div></div><div class="page" id="view">' + inner + '</div>';
    $('#logout').onclick = function () { sb.auth.signOut(); };
    $$('.foldbtn').forEach(function (b) { b.onclick = function () { b.closest('.toolbar').classList.toggle('open'); }; });   // スマホ幅：絞り込みの開け閉め
    $('#navbtn').onclick = function () { $('.topbar').classList.toggle('open'); };   // スマホ幅だけ見える（CSS）
    return $('#view');
  }
  /** スマホ幅（2026-10-19）：表の thead の見出しを各セルの data-label に写し、CSS が 1 件ずつのカードに並べ替える（画面の描き直しのたびに自動で） */
  function cardLabels(root) {
    $$('table.tbl', root).forEach(function (t) {
      if (t.classList.contains('cards')) return;
      var heads = $$(':scope > thead th', t).map(function (th) { return th.textContent.trim(); });
      $$(':scope > tbody > tr', t).forEach(function (tr) { $$(':scope > td', tr).forEach(function (td, i) { if (heads[i]) td.setAttribute('data-label', heads[i]); }); });
      t.classList.add('cards');
    });
  }
  new MutationObserver(function () { cardLabels(document); }).observe(document.body, { childList: true, subtree: true });
  // LINE のトークからリンクを開くと LINE の中のブラウザになり、Google のログインが断られる。openExternalBrowser=1 を付けると、LINE がいつものブラウザで開く
  var FOLD = '<button type="button" class="btn sub keep foldbtn">絞り込み ▾</button>';
  if (/\bLine\//i.test(navigator.userAgent) && !/openExternalBrowser=1/.test(location.search)) location.replace(location.pathname + '?openExternalBrowser=1' + location.hash);
  function renderLogin(msg) {
    var dev = CFG.devLogin ? '<div class="card" style="text-align:left;margin-top:24px"><div class="muted small">開発用：メールとパスワードでログイン（本番にはありません）</div><div class="field"><label>メール</label><input type="email" id="dev-email"></div><div class="field"><label>パスワード</label><input type="password" id="dev-pass"></div><button type="button" class="btn sub" id="dev-login">ログイン</button></div>' : '';
    app.innerHTML = '<div class="login"><h1>' + esc(CFG.schoolName) + ' 予約管理</h1><div class="note">運営のスタッフの Google アカウントでログインしてください。</div>' + (msg ? '<div class="msg err">' + esc(msg) + '</div>' : '') +
      '<button type="button" class="btn google" id="login">Google でログイン</button>' + dev + '</div>';
    $('#login').onclick = function () { sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname, queryParams: { prompt: 'select_account' } } }); };
    if (CFG.devLogin) $('#dev-login').onclick = function () {
      sb.auth.signInWithPassword({ email: $('#dev-email').value, password: $('#dev-pass').value }).then(function (r) { if (r.error) toast(r.error.message, 'err'); });
    };
  }
  function boot() {
    var session = S.session;
    if (!session) { S.me = null; renderLogin(); return; }
    app.innerHTML = '<div class="loading">確認中…</div>';
    api('me').then(function (r) {
      if (!r.ok) { S.me = null; if (r.code === 'forbidden') { renderLogin(r.error); } else renderLogin(r.error); return; }
      S.me = r; render();
    });
  }
  sb.auth.onAuthStateChange(function (event, session) {
    var had = !!S.session, was = S.session && S.session.access_token;
    S.session = session;
    if (event === 'SIGNED_OUT') { S.me = null; renderLogin(); return; }
    if (!S.me || !had || (session && session.access_token !== was && !S.me)) boot();
  });
  sb.auth.getSession().then(function (r) { S.session = r.data.session; boot(); });
  window.addEventListener('hashchange', render);

  // ---------- ルーティング ----------
  function render() {
    if (!S.me) { if (S.session) boot(); else renderLogin(); return; }
    var h = location.hash.replace(/^#/, '') || 'home', q = {};
    var i = h.indexOf('?'); if (i >= 0) { h.substring(i + 1).split('&').forEach(function (kv) { var p = kv.split('='); q[decodeURIComponent(p[0])] = decodeURIComponent(p[1] || ''); }); h = h.substring(0, i); }
    S.page = PAGES.some(function (p) { return p[0] === h; }) ? h : 'home'; S.query = q;
    ({ home: pageHome, timetable: pageTimetable, registrations: pageRegistrations, students: pageStudents, teachers: pageTeachers, shifts: pageShifts, bookings: pageBookings, results: pageResults, settings: pageSettings, logs: pageLogs, staff: pageStaff })[S.page]();
  }

  // ---------- ホーム ----------
  /** 長さを変えた予約（lengthChanged。2026-12-22）の小さい札「90分」。コースの長さのままの予約には何も出さない */
  function lenTag(b) { return b && b.lengthChanged ? ' <span class="tag orange" title="長さを変えた予約（コースの長さと違います）">' + (b.minutes || (b.end - b.start)) + '分</span>' : ''; }
  function bookingTable(rows, o) {
    o = o || {};
    if (!rows.length) return '<div class="muted" style="padding:8px">' + esc(o.empty || '予約はありません') + '</div>';
    return '<table class="tbl"><thead><tr>' + (o.select ? '<th><input type="checkbox" id="selall" title="すべて選ぶ"></th>' : '') + '<th>予約ID</th><th>日付</th><th>時間</th><th>生徒</th><th>先生</th><th>店舗</th><th>コース</th><th>状態</th><th>経路</th><th>注意</th><th>メモ</th>' + (o.actions ? '<th></th>' : '') + '</tr></thead><tbody>' +
      rows.map(function (b) {
        return '<tr data-id="' + esc(b.id) + '" class="' + (b.state === '予約中' ? '' : 'dim') + '">' + (o.select ? '<td>' + (b.state === '予約中' || b.state === '期限後欠席' ? '<input type="checkbox" class="sel" value="' + esc(b.id) + '">' : '') + '</td>' : '') + '<td class="nowrap">' + esc(b.id) + '</td><td class="nowrap">' + fmtD(b.date) + '</td><td class="nowrap">' + hm(b.start) + '〜' + hm(b.end) + lenTag(b) + '</td>' +
          '<td class="nowrap"><a href="#students?id=' + esc(b.studentId) + '">' + esc(b.studentName) + '</a></td><td class="nowrap">' + esc(b.teacherName) + '</td><td>' + esc(b.store) + (b.online ? ' <span class="tag blue">オンライン</span>' : '') + '</td><td class="nowrap">' + esc(b.course) + '</td>' +
          '<td class="nowrap state-' + esc(b.state) + '">' + esc(b.state) + (b.toId ? '<span class="muted small">→' + esc(b.toId) + '</span>' : '') + '</td><td class="nowrap">' + esc(b.route) + '</td><td>' + tags(b.attention) + '</td><td class="small">' + esc(b.memo) + '</td>' +
          (o.actions ? '<td class="actions">' + o.actions(b) + '</td>' : '') + '</tr>';
      }).join('') + '</tbody></table>';
  }
  function pageHome() {
    var v = shell('<h2>ホーム <span class="sub">' + fmtD(today()) + '</span></h2><div class="loading">読み込み中…</div>');
    api('home').then(function (r) {
      if (!v.isConnected) return;   // 別の画面に移ったあとに届いた応答は捨てる
      if (!r.ok) { v.innerHTML = '<div class="msg err">' + esc(r.error) + '</div>'; return; }
      var sync = r.sync.pending ? '<div class="msg warn">カレンダーへの書き出しが <b>' + r.sync.pending + ' 件</b> 待ちです（2分おきに自動で再試行します）。 <button type="button" class="btn small sub" id="retry">今すぐ再試行</button>' +
        (r.sync.failing.length ? '<br>失敗が続いているもの：' + r.sync.failing.map(function (f) { return esc(f.bookingId) + '（' + esc(f.target) + '・' + f.attempts + '回）' + esc(f.error); }).join('／') : '') + '</div>' : '';
      var runs = (r.jobRuns || []).length ? '<table class="tbl"><thead><tr><th>日付</th><th>開始</th><th>終了</th><th>結果</th></tr></thead><tbody>' + r.jobRuns.map(function (j) { return '<tr><td class="nowrap">' + fmtD(j.date) + '</td><td class="nowrap">' + fmtDT(j.startedAt) + '</td><td class="nowrap">' + (j.finishedAt ? fmtDT(j.finishedAt) : (/^止まりました/.test(j.result || '') ? '<span class="tag red">止まりました</span>' : '<span class="tag yellow">実行中</span>')) + '</td><td class="small">' + esc(j.result) + '</td></tr>'; }).join('') + '</tbody></table>' : '<div class="muted">まだ走っていません</div>';
      var regf = (r.registrationsPending ? '<div class="msg warn">LINE の初回登録の確認待ちが <b>' + r.registrationsPending + ' 件</b> あります。<a href="#registrations">LINE連携の画面</a>で承認か却下をしてください。</div>' : '') +
        (r.registrationsUnchecked ? '<div class="msg info">未確認の新規登録が <b>' + r.registrationsUnchecked + ' 件</b> あります。<a href="#registrations">LINE連携の画面</a>で、LINE の表示名と生徒さんを見比べて「確認済み」にしてください。</div>' : '');
      // 先生が決まっていない予約（代講・未定のダミーの先生。2026-12-20）：押すと、その絞り込みの予約のページへ（数は今日からあと全部なので、期間も 1 年先まで）。0 本なら出さない
      var unassigned = r.unassignedCount ? '<a class="msg warn homelink" href="#bookings?unassigned=1&state=' + encodeURIComponent('予約中') + '&to=' + addDays(r.today, 365) + '">先生が決まっていない予約　<b>' + r.unassignedCount + ' 本</b>　›</a>' : '';
      var outside = r.outsideCount ? '<div class="msg warn">先生の出勤時間の外に出ている予約が <b>' + r.outsideCount + ' 件</b> あります。<a href="#bookings">予約の画面</a>で「枠外」の印を確認してください。</div>' : '';
      var att = r.attention.length ? '<table class="tbl"><thead><tr><th>日時</th><th>処理</th><th>対象</th><th>内容</th></tr></thead><tbody>' + r.attention.map(function (a) { return '<tr><td class="nowrap">' + fmtDT(a.at) + '</td><td class="nowrap">' + esc(a.job) + '</td><td class="nowrap">' + esc(a.target) + '</td><td>' + esc(a.message) + '</td></tr>'; }).join('') + '</tbody></table>'
        : '<div class="muted">対応が要るものはありません</div>';
      // 今日・明日の行に「期限後欠席」（2026-10-19 B-3：締切が前日 22:00 になり、夜にスマホで印を付けたくなるため）。期限内なら API が止める
      var homeAct = function (b) { return b.state === '予約中' ? '<button type="button" class="btn small sub act" data-act="absent" data-id="' + esc(b.id) + '">期限後欠席</button>' : ''; };
      v.innerHTML = '<h2>ホーム <span class="sub">' + fmtD(r.today) + '</span></h2>' + sync + unassigned + outside + regf +
        '<div class="card"><h3 style="margin-top:0">今日 ' + fmtD(r.today) + '（' + r.todayList.length + ' 件）</h3>' + bookingTable(r.todayList, { actions: homeAct }) + '</div>' +
        '<div class="card"><h3 style="margin-top:0">明日 ' + fmtD(r.tomorrow) + '（' + r.tomorrowList.length + ' 件）</h3>' + bookingTable(r.tomorrowList, { actions: homeAct }) + '</div>' +
        '<div class="card"><h3 style="margin-top:0">朝の確認（対応が要るもの。30日分） <a class="btn ghost small" href="#logs">すべてのログ</a></h3>' + att + '</div>' +
        '<div class="card"><h3 style="margin-top:0">日次処理の記録（リマインド・固定枠・月初の付与など。毎朝の送信時刻に自動で走ります）</h3>' + runs + '</div>';
      if ($('#retry')) $('#retry').onclick = function () { busy($('#retry'), true); api('sync.retry').then(function (x) { toast(x.ok ? x.message : x.error, x.ok ? '' : 'err'); pageHome(); }); };
      var all = r.todayList.concat(r.tomorrowList);
      $$('.act', v).forEach(function (btn) { btn.onclick = function () { bookingAction('absent', all.find(function (b) { return b.id === btn.dataset.id; }), pageHome); }; });
    });
  }

  // ---------- LINE連携（生徒の初回登録の確認待ち・新規登録の確認。docs/touroku-kae.md 2.4。2026-10-01。ページ名は 2026-10-16 に「初回登録」→「LINE連携」：生徒の編集と混同するため） ----------
  function pageRegistrations() {
    var head = '<h2>LINE連携 <span class="sub">生徒さんの LINE の初回登録：スクールの確認待ちと、新しく LINE を紐付けた生徒の確認</span></h2>';
    var v = shell(head + '<div class="loading">読み込み中…</div>');
    api('registrations.list').then(function (r) {
      if (!v.isConnected) return;
      if (!r.ok) { v.innerHTML = '<div class="msg err">' + esc(r.error) + '</div>'; return; }
      var pend = r.pending.length ? r.pending.map(function (p) {
        var cands = p.candidates.length ? '<table class="tbl"><thead><tr><th>生徒</th><th>フリガナ</th><th>店舗</th><th>固定の曜日</th><th>LINE</th><th>候補の理由</th><th></th></tr></thead><tbody>' + p.candidates.map(function (c) {
          return '<tr><td class="nowrap"><a href="#students?id=' + esc(c.id) + '">' + esc(c.id) + ' ' + esc(c.name) + '</a>' + (c.status !== '在籍' ? ' <span class="tag orange">' + esc(c.status) + '</span>' : '') + '</td><td class="nowrap">' + esc(c.kana) + '</td>' +
            '<td class="nowrap">' + esc(c.store) + '</td><td>' + esc(c.fixed.join('・') || '—') + '</td>' +
            '<td class="nowrap">' + (c.linkedHere ? '<span class="tag">この LINE</span>' : c.canAdd ? '<span class="tag yellow">別の LINE が1つ（ペア：2つ目に足せます）</span>' : c.linked ? '<span class="tag red">別の LINE</span>' : '未連携') + '</td><td class="small">' + esc(c.why) + '</td>' +
            '<td class="actions"><button type="button" class="btn small ap" data-r="' + p.id + '" data-s="' + esc(c.id) + '">この生徒で承認</button></td></tr>';
        }).join('') + '</tbody></table>' : '<div class="muted">名簿に近い生徒が見つかりません</div>';
        var extra = (p.before.length ? '<div class="small muted" style="margin-top:4px">入れ直し前：' + p.before.map(function (b) { return esc(b.kana) + '（' + esc(b.name) + '・' + fmtDT(b.at) + '）'; }).join(' → ') + ' → いまの入力</div>' : '') +
          (p.sameLine.length ? '<div class="small" style="margin-top:4px"><span class="tag yellow">同じ LINE から ほかに ' + p.sameLine.length + ' 件</span> ' + p.sameLine.map(function (x) { return esc(x.kana) + '（' + fmtDT(x.at) + '）'; }).join('・') + '（ご兄弟の登録かもしれません）</div>' : '');
        return '<div class="card" data-r="' + p.id + '"><div class="row" style="justify-content:space-between;align-items:flex-start;gap:16px;flex-wrap:wrap"><div>' +
          '<div class="small muted">' + fmtDT(p.at) + '　<span class="tag yellow">' + esc(p.reason) + '</span>　LINE：' + esc(p.lineName || '（表示名なし）') + '</div>' +
          '<div style="font-size:16px;margin:4px 0"><b>' + esc(p.kana) + '</b>　' + esc(p.family + ' ' + p.given) + '</div>' +
          extra + '</div>' +
          '<div class="row" style="gap:6px"><input type="text" class="sid" placeholder="生徒ID（S0123）" style="width:140px"><button type="button" class="btn small sub byid" data-r="' + p.id + '">ID で承認</button>' +
          '<button type="button" class="btn small sub addap" data-r="' + p.id + '">名簿に追加して承認</button><button type="button" class="btn small danger rej" data-r="' + p.id + '">却下</button></div></div>' +
          // 名簿の読みはローマ字から作ったものが多い。承認のときに生徒さんの入れた読みへ直す（2026-12-16。はじめからオン。打ち間違いに見えるときだけ外す）
          '<label class="small" style="display:block;margin-top:6px"><input type="checkbox" class="fixk" checked> 承認するとき、名簿の読みも「' + esc(p.kana) + '」に直す <span class="muted">（打ち間違いに見えるときは外す。ペアの行は直りません）</span></label>' +
          '<div style="margin-top:8px">' + cands + '</div></div>';
      }).join('') : '<div class="card muted">確認待ちはありません</div>';
      var rec = r.recent.length ? '<table class="tbl"><thead><tr><th>確認済み</th><th>登録</th><th>LINE の表示名</th><th></th><th>紐付いた生徒</th><th>フリガナ</th><th>店舗</th><th>生徒が入れた名前</th><th>方法</th><th></th></tr></thead><tbody>' + r.recent.map(function (x) {
        return '<tr class="' + (x.checked ? 'dim' : '') + '"><td><input type="checkbox" class="chk" data-id="' + x.id + '"' + (x.checked ? ' checked' : '') + ' title="' + esc(x.checked ? '確認済み：' + x.checkedBy : '未確認') + '"></td>' +
          '<td class="nowrap">' + fmtDT(x.at) + '</td><td class="nowrap">' + esc(x.lineName || '（表示名なし）') + '</td><td class="arrow">→</td>' +
          '<td class="nowrap"><a href="#students?id=' + esc(x.studentId) + '">' + esc(x.studentId) + ' ' + esc(x.name) + '</a>' + (x.stillLinked ? '' : ' <span class="tag">解除済み</span>') + '</td><td class="nowrap">' + esc(x.kana) + '</td><td class="nowrap">' + esc(x.store) + '</td>' +
          '<td class="small">' + esc(x.input) + '</td><td class="small nowrap">' + esc(x.how) + '</td>' +
          '<td class="actions">' + (x.stillLinked ? '<button type="button" class="btn small ghost unl" data-s="' + esc(x.studentId) + '" data-r="' + x.id + '" data-n="' + esc(x.name) + '">紐付けを解除</button>' : '') + '</td></tr>';
      }).join('') + '</tbody></table>' : '<div class="muted">ありません</div>';
      v.innerHTML = head +
        '<h3>確認待ち（' + r.pending.length + ' 件）</h3><div class="muted small" style="margin-bottom:8px">フリガナで1人に決まらなかった登録です（同じフリガナが2人以上・名簿にない・別の LINE で登録済み）。候補から選んで承認すると、その生徒さんに LINE が紐付きます。生徒さんは次に LINE を開いたときから使えます（通知は送りません）。</div>' + pend +
        '<h3 style="margin-top:20px">新規登録（未確認 ' + r.uncheckedCount + ' 件）</h3><div class="muted small" style="margin-bottom:8px">フリガナで1人に決まって、その場で登録された生徒さんです（登録は止めていません）。LINE の表示名と紐付いた生徒さんを見比べて、合っていれば「確認済み」にチェック。心当たりがなければ「紐付けを解除」。未確認のものは日数に関係なく残り、確認済みは30日で消えます。</div><div class="card">' + rec + '</div>';
      var approve = function (rid, sid, replace) {
        var fixk = $('.card[data-r="' + rid + '"] .fixk', v);
        return api('registrations.approve', { id: rid, studentId: sid, replace: !!replace, fixKana: !!(fixk && fixk.checked) }).then(function (x) {
          if (!x.ok && x.code === 'linked') {
            return confirmBox('別の LINE から付け替え', x.error + '\nこの申し込みの LINE に付け替えますか？', '付け替える', true).then(function (yes) { if (yes) return approve(rid, sid, true); });
          }
          toast(x.ok ? x.message : x.error, x.ok ? '' : 'err'); if (x.ok) pageRegistrations();
        });
      };
      $$('.ap', v).forEach(function (b) { b.onclick = function () { approve(b.dataset.r, b.dataset.s); }; });
      $$('.byid', v).forEach(function (b) { b.onclick = function () { var sid = $('.sid', b.closest('.card')).value.trim().toUpperCase(); if (!sid) { toast('生徒ID を入れてください', 'err'); return; } approve(b.dataset.r, sid); }; });
      $$('.rej', v).forEach(function (b) { b.onclick = function () {
        confirmBox('却下', 'この登録を却下します。生徒さんの画面は、次に開いたとき入力画面に戻り、お問い合わせを案内します。', '却下する', true).then(function (yes) {
          if (yes) api('registrations.reject', { id: b.dataset.r }).then(function (x) { toast(x.ok ? x.message : x.error, x.ok ? '' : 'err'); pageRegistrations(); });
        });
      }; });
      $$('.addap', v).forEach(function (b) { b.onclick = function () {
        var p = r.pending.find(function (x) { return x.id === Number(b.dataset.r); });
        // 新規登録の画面を入力内容で埋めて開く。保存できたら、その生徒で承認する
        studentDialog(null, function (res) { if (res && res.ok && res.studentId) approve(p.id, res.studentId); },
          { family: p.family, given: p.given, kana: p.kana.replace(/[\s　]/g, '') });
      }; });
      $$('.chk', v).forEach(function (c) { c.onchange = function () {
        api('registrations.check', { id: c.dataset.id, checked: c.checked }).then(function (x) { if (!x.ok) { toast(x.error, 'err'); c.checked = !c.checked; return; } pageRegistrations(); });
      }; });
      $$('.unl', v).forEach(function (b) { b.onclick = function () {
        confirmBox('紐付けを解除', b.dataset.n + ' さんの LINE の紐付けを解除します。\n生徒さんは次に LINE を開いたときに初回登録をやり直します。', '解除する', true).then(function (yes) {
          if (yes) api('students.unlinkLine', { studentId: b.dataset.s, registrationId: b.dataset.r }).then(function (x) { toast(x.ok ? x.message : x.error, x.ok ? '' : 'err'); pageRegistrations(); });
        });
      }; });
    });
  }

  // ---------- 生徒 ----------
  /** 予約の本数を数える月の選択肢：今月と来月（'YYYY-MM'） */
  function monthChoices() {
    var m = today().substring(0, 7), y = Number(m.substring(0, 4)), n = Number(m.substring(5)) + 1;
    if (n > 12) { n = 1; y++; }
    return [m, y + '-' + (n < 10 ? '0' : '') + n];
  }
  function pageStudents() {
    var q = S.query;
    var v = shell('<h2>生徒 <span class="sub">名簿の登録・編集、LINE 連携、回数の調整</span></h2>' +
      '<div class="toolbar foldable"><input type="search" id="q" class="keep" placeholder="氏名・フリガナ・生徒ID" value="' + esc(q.q || '') + '" style="width:260px">' + FOLD +
      '<select id="status"><option value="">在籍状況：すべて</option>' + opts(['在籍', '休会', '退会'], q.status || '') + '</select>' +
      '<select id="store"><option value="">店舗：すべて</option>' + opts(S.me.stores.map(function (s) { return s.name; }), q.store || '') + '</select>' +
      // 固定と、対象月の予約の本数での絞り込み（2026-12-15 社長「フレキシブルで、まだ予約していない方」を探す。screen-admin.md 1.1b）。対象月は API の既定＝受付中のいちばん先の月
      '<select id="fixed"><option value="">固定：すべて</option>' + opts([['yes', '固定あり'], ['no', '固定なし（フレキシブル）']], q.fixed || '', function (x) { return x[1]; }, function (x) { return x[0]; }) + '</select>' +
      '<select id="month" title="予約の本数を数える月">' + opts(monthChoices(), q.month || '', function (m) { return Number(m.substring(5)) + '月'; }, null, '（受付中の月）') + '</select>' +
      '<select id="booked"><option value="">予約：すべて</option><option value="none">予約がまだ（0 本）</option><option value="short">予約が月の回数より少ない</option></select>' +
      '<button type="button" class="btn sub" id="search">検索</button><span class="grow"></span><button type="button" class="btn sub" id="xlsx">Excel に出す</button><button type="button" class="btn keep" id="new">＋ 新規登録</button></div><div id="list" class="loading l-st">読み込み中…</div>');
    if (q.booked) $('#booked').value = q.booked;
    var last = [], lastMonth = '';
    var mLabel = function (m) { return m ? Number(m.substring(5)) + '月' : ''; };
    var load = function () {
      var p = { q: $('#q').value.trim(), status: $('#status').value, store: $('#store').value, fixed: $('#fixed').value, booked: $('#booked').value, month: $('#month').value };
      api('students.list', p).then(function (r) {
        if (!v.isConnected) return;
        if (!r.ok) { $('#list').innerHTML = '<div class="msg err">' + esc(r.error) + '</div>'; return; }
        last = r.students; lastMonth = r.month || '';
        var ml = mLabel(lastMonth);
        // 予約の絞り込みの言葉に対象月を入れる（「1月の予約がまだ（0 本）」）
        $('#booked').options[1].textContent = ml + 'の予約がまだ（0 本）'; $('#booked').options[2].textContent = ml + 'の予約が月の回数より少ない';
        $('#month').options[0].textContent = '（受付中の月：' + ml + '）';
        var note = p.fixed || p.booked ? '<div class="muted small" style="padding:4px 0">固定・予約で絞り込むときは、クラスの行（グループ・バレエなど）は出しません。' + (p.booked && !p.status ? '休会・退会の方も出しません。' : '') + '</div>' : '';
        $('#list').innerHTML = note + (r.students.length ? '<table class="tbl"><thead><tr><th>生徒ID</th><th>氏名</th><th>フリガナ</th><th>店舗</th><th>コース</th><th>在籍</th><th>あと入れられる回数</th><th>固定枠</th><th>' + esc(ml) + 'の予約</th><th>LINE</th><th>印</th></tr></thead><tbody>' +
          r.students.map(function (s) {
            var mb = s.monthBooked + '／' + (s.monthlyCount || 0);
            return '<tr class="click ' + (s.status === '在籍' ? '' : 'dim') + '" data-id="' + esc(s.id) + '"><td>' + esc(s.id) + '</td><td class="nowrap">' + esc(s.family + ' ' + s.given) + '</td><td class="nowrap"><span>' + esc(s.kana) + (s.kana2 ? '<br>' + esc(s.kana2) : '') + '</span></td><td>' + esc(s.store) + '</td><td class="nowrap">' + esc(s.course) + '</td><td>' + esc(s.status) + '</td>' +
              '<td class="num nowrap">' + canBookHtml(s) + '</td><td class="small">' + esc(fixedText(s)) + '</td>' +
              '<td class="num nowrap">' + (s.monthBooked ? esc(mb) : '<span class="tag red">' + esc(mb) + '</span>') + '</td>' +
              '<td class="small">' + (s.lineLinked ? '<span>連携済 ' + esc(s.lineLinkedOn) + (s.lineLinked2 ? '<br>2つ目 ' + esc(s.lineLinkedOn2) : '') + '</span>' : '<span class="muted">未連携</span>') + '</td><td>' + tags(s.flags) + hideCountTag(s) + '</td></tr>';
          }).join('') + '</tbody></table><div class="muted small" style="padding:6px">' + r.students.length + ' 人</div>' : '<div class="muted" style="padding:8px">該当する生徒がいません</div>');
        $$('tr.click', $('#list')).forEach(function (tr) { tr.onclick = function () { if (isNarrow()) studentQuickView(tr.dataset.id, load); else studentDialog(tr.dataset.id, load); }; });   // スマホ幅は、先に中身を見せる窓（そこから「名簿を直す」）
      });
    };
    $('#search').onclick = load; $('#q').onkeydown = function (e) { if (e.key === 'Enter') load(); };
    $('#status').onchange = load; $('#store').onchange = load; $('#fixed').onchange = load; $('#month').onchange = load; $('#booked').onchange = load;
    $('#new').onclick = function () { studentDialog('', load); };
    $('#xlsx').onclick = function () {
      // 曜日NG・希望時間帯は 2026-10-16 に画面から外した（Excel からも）
      var head = ['生徒ID', '姓', '名', 'フリガナ', 'もう1人のフリガナ', '店舗', 'コース', '月の回数', '使用教材', '英検取得級', '在籍状況', '申請日', '申請区分', '適用月', '在籍状況変更日', '入会日', '希望の先生', '固定枠', mLabel(lastMonth) + 'の予約', '備考', '残り回数', '先使い回数', '回数付与済み月', 'LINE連携日'];
      var rows = last.map(function (s) { return [s.id, s.family, s.given, s.kana, s.kana2 || '', s.store, s.course, s.monthlyCount, s.textbook, s.eiken, s.status, s.requestDate, s.requestKind, s.applyMonth, s.statusChangedOn, s.joinedOn, s.preferredTeachers.map(teacherName).join('、'), fixedText(s), s.monthBooked, s.note, s.remaining, s.advance, s.grantedMonth, s.lineLinkedOn]; });
      xlsx('ビヨンド_名簿_' + today() + '.xlsx', [{ name: '名簿', rows: [['出力日時', fmtNow()], []].concat([head], rows) }], '名簿', rows.length, '');
    };
    load();
    if (q.id) { if (isNarrow()) studentQuickView(q.id, load); else studentDialog(q.id, load); }
  }

  /** スマホ幅の「見るだけの窓」（2026-10-19 B-3）：氏名・コース・残り回数・固定枠・LINE・これからの予約。2026-12-30：「名簿を直す」で、パソコンと同じ編集の窓を開く */
  function studentQuickView(id, onDone) {
    api('students.get', { studentId: id }).then(function (r) {
      if (!r.ok) { toast(r.error, 'err'); return; }
      var s = r.student;
      var kv = function (k, v) { return '<div class="row between" style="padding:4px 0;border-bottom:1px solid var(--line)"><span class="muted small">' + esc(k) + '</span><span style="text-align:right">' + v + '</span></div>'; };
      var lines = (r.lines || []).map(function (l) { return (r.lines.length > 1 ? l.slot + 'つ目 ' : '') + esc(l.linkedOn) + (l.lineName ? '（' + esc(l.lineName) + '）' : ''); }).join('<br>') || (s.lineLinked ? '連携済み ' + esc(s.lineLinkedOn) : '<span class="muted">未連携</span>');
      var up = (r.upcoming || []).map(function (b) { return '<div>' + fmtD(b.date) + ' ' + hm(b.start) + '　' + esc(b.teacherName) + '先生' + (b.online ? '（オンライン）' : '') + '</div>'; }).join('');
      // 名簿のほかの項目（2026-12-30 にん「絞らずに全部出す」）：入っているものだけ
      var more = [['在籍状況', s.status + (s.statusChangedOn ? '（' + s.statusChangedOn + ' に変更）' : '')], ['申請', s.requestKind ? s.requestKind + '（適用月 ' + s.applyMonth + (s.requestDate ? '・申請日 ' + s.requestDate : '') + '）' : ''],
        ['入会日', s.joinedOn], ['希望の先生', (s.preferredTeachers || []).map(teacherName).join('、')], ['使用教材', s.textbook], ['英検取得級', s.eiken], ['回数付与済み月', s.grantedMonth], ['教室', s.noRoom ? '使わない（派遣など）' : '']]
        .filter(function (x) { return x[1]; }).map(function (x) { return kv(x[0], esc(x[1])); }).join('') +
        (s.note ? '<div style="padding:6px 0;border-bottom:1px solid var(--line)"><div class="muted small">備考</div><div style="white-space:pre-wrap">' + esc(s.note) + '</div></div>' : '');
      openModal({ title: s.family + ' ' + s.given + '　' + s.id, size: 'narrow',
        body: '<div style="margin-bottom:6px">' + esc(s.kana) + (s.kana2 ? '／' + esc(s.kana2) : '') + '　<span class="muted">' + esc(s.store) + '・' + esc(s.course || 'コース確認中') + '</span>' + (s.status !== '在籍' ? ' <span class="tag orange">' + esc(s.status) + '</span>' : '') + hideCountTag(s) + '</div>' +
          kv('あと入れられる回数', '<span style="font-size:18px">' + canBookHtml(s) + '</span>' + canBookSub(s)) +
          kv('月の回数', esc(s.monthlyCount)) + kv('固定枠', esc(fixedText(s)) || '<span class="muted">なし</span>') + '<div class="skips">' + skipsHtml(s, r.skips) + '</div>' + kv('LINE', lines) +
          (sameLineHtml(r) ? kv('同じ LINE の生徒', sameLineHtml(r)) : '') + more +
          '<div style="padding:6px 0"><div class="muted small">これからの予約（' + (r.upcoming || []).length + ' 件）</div>' + (up || '<span class="muted">なし</span>') + '</div>' +
          '<div class="bigacts" style="margin:12px 0 0"><button type="button" class="btn editst">名簿を直す</button><button type="button" class="btn sub adjust">回数の調整</button></div><div class="muted small">「名簿を直す」：お名前・コース・固定のレッスン・休会や退会・LINE の解除など</div>',
        left: '<a class="btn ghost" href="#bookings?studentId=' + esc(s.id) + '">予約を見る</a>',
        footer: '<button type="button" class="btn sub close">閉じる</button>',
        onOpen: function (bg, close) {
          $('.editst', bg).onclick = function () { close(); studentDialog(id, onDone); };
          $('.adjust', bg).onclick = function () { adjustDialog(s, function () { close(); if (onDone) onDone(); studentQuickView(id, onDone); }); };
          bindSkips(bg, s, function () { close(); if (onDone) onDone(); studentQuickView(id, onDone); });
          $$('.sameline', bg).forEach(function (a) { a.onclick = function (e) { e.preventDefault(); close(); studentQuickView(a.dataset.id, onDone); }; });
        } });
    });
  }

  /**
   * 固定を休む日（2026-12-31 社長。screen-admin.md 19章）：一覧（日付・回数を戻すか・メモ・処理済みか）と、足す・消す。
   * 生徒の編集の窓と、スマホの手前の窓で共用。名簿の「保存」とは関係なく、押したその場で入る。足すボタンは、在籍で固定のある方だけ
   */
  function skipsHtml(s, list) {
    list = list || [];
    return '<div class="muted small">固定を休む日（今月からあと）</div>' + (list.map(function (k) {
      return '<div class="skiprow"><span class="sktext"><b>' + fmtD(k.date) + '</b> ' + (k.refund ? '<span class="tag green">回数を戻す</span>' : '<span class="tag orange">回数は戻さない</span>') + ' <span class="tag">' + (k.applied ? '処理済み' : 'これから') + '</span>' +
        (k.note ? '<span class="sknote">' + esc(k.note) + '</span>' : '') + '</span>' + (k.applied ? '' : '<button type="button" class="btn sub skdel" data-date="' + esc(k.date) + '">消す</button>') + '</div>';
    }).join('') || '<div class="muted">なし</div>') +
      (s.status === '在籍' && (s.fixedSlots || []).length ? '<button type="button" class="btn sub skadd">＋ 固定を休む日を入れる</button>' : '');
  }
  function bindSkips(bg, s, reload) {
    var add = $('.skadd', bg);
    if (add) add.onclick = function () { skipDialog(s, reload); };
    $$('.skdel', bg).forEach(function (b) { b.onclick = function () {
      confirmBox('固定を休む日を消す', s.family + ' ' + s.given + ' さんの ' + fmtD(b.dataset.date) + ' を、休む日から消します。この日の固定のレッスンは、いつもどおり入ります。', '消す', true).then(function (yes) {
        if (!yes) return;
        busy(b, true);
        api('fixed.skip', { op: 'remove', studentId: s.id, date: b.dataset.date }).then(function (r) { busy(b, false); if (!r.ok) { toast(r.error, 'err'); return; } toast(r.message); reload(); });
      });
    }; });
  }
  function skipDialog(s, onDone) {
    openModal({ title: '固定を休む日　' + s.family + ' ' + s.given, size: 'narrow', sticky: true,
      body: '<div class="muted small" style="margin-bottom:8px">固定：' + esc(fixedText(s)) + '<br>まだ予約が入っていない先の月でも入れられます。毎月の自動の投入が、その日を飛ばします（ほかの週で埋めません）。もう予約が入っている日なら、その場で予約を取り消します。</div>' +
        '<div class="field"><label>休む日（固定の曜日の日。1 日ずつ）</label><input type="date" class="sk-date" min="' + addDays(today(), 1) + '"></div>' +
        '<div class="field" style="margin-top:10px"><label>回数</label><label class="skopt"><input type="radio" name="skRefund" value="true"><span>回数を戻す<small>その分は残り、振替に使えます</small></span></label>' +
        '<label class="skopt"><input type="radio" name="skRefund" value="false"><span>回数を戻さない<small>1 回使ったことにします（月謝の調整に充てるお休みなど）</small></span></label></div>' +
        '<div class="field"><label>メモ（「回数を戻さない」ときは理由が必須）</label><input type="text" class="sk-note" maxlength="200" placeholder="例 修学旅行"></div>',
      footer: '<button type="button" class="btn sub close">やめる</button><button type="button" class="btn ok">休む日に入れる</button>',
      onOpen: function (bg, close) {
        $('.ok', bg).onclick = function () {
          var sel = $('input[name=skRefund]:checked', bg), date = $('.sk-date', bg).value, note = $('.sk-note', bg).value.trim();
          if (!date) { showMsg(bg, '休む日を選んでください', 'err'); return; }
          if (!sel) { showMsg(bg, '回数を戻すか、戻さないかを選んでください', 'err'); return; }
          if (sel.value === 'false' && !note) { showMsg(bg, '「回数を戻さない」ときは、理由を入力してください', 'err'); return; }
          busy($('.ok', bg), true);
          api('fixed.skip', { op: 'add', studentId: s.id, date: date, refund: sel.value === 'true', note: note }).then(function (r) {
            busy($('.ok', bg), false);
            if (!r.ok) { showMsg(bg, r.error, 'err'); return; }
            close();
            // 何が起きたか（取り消した・控えただけ）は長いので、窓で出す。もとの窓の描き直しは、これを閉じてから（先に描くと、この窓が下に隠れる）
            openModal({ title: '固定を休む日を入れました', size: 'narrow', sticky: true, body: '<div class="skresult" style="white-space:pre-wrap">' + esc(r.message) + '</div>',
              onOpen: function (bg2) { $$('.close, .x', bg2).forEach(function (b) { b.addEventListener('click', function () { if (onDone) onDone(); }); }); } });
          });
        };
      } });
  }

  /**
   * 同じ LINE の生徒（2026-12-19 zan-1016 8章）：students.get の sameLine を1行に。押すとその生徒の窓へ（.sameline の data-id）。いなければ空
   * この生徒に LINE が2つあるときだけ、どちらの LINE で同じかを添える
   */
  function sameLineHtml(r) {
    var list = r.sameLine || [];
    if (!list.length) return '';
    var two = (r.lines || []).length > 1;
    return list.map(function (x) {
      return '<a href="#students?id=' + esc(x.studentId) + '" class="sameline" data-id="' + esc(x.studentId) + '">' + esc(x.studentId) + ' ' + esc(x.name) + ' さん</a>' +
        (x.status !== '在籍' ? '<span class="muted small">（' + esc(x.status) + '）</span>' : '') + (two ? '<span class="muted small">（' + x.mySlot + 'つ目の LINE）</span>' : '');
    }).join('、');
  }

  /**
   * この LINE を、この生徒にもつなぐ（2026-12-19）。元の生徒IDを入れて確かめる（dryRun）→ 確認の窓 →「つなぐ」で実行。
   * 元の生徒に LINE が2つ（ペアの行）なら、どちらかを選んでもらう
   */
  function linkSameLineDialog(s, onDone) {
    openModal({ title: '同じ LINE をつなぐ　' + s.family + ' ' + s.given, size: 'narrow', sticky: true,
      body: '<div class="muted small" style="margin-bottom:8px">ほかの生徒につながっている LINE を、' + esc(s.family + ' ' + s.given) + ' さんにもつなぎます。同じ方が名簿に2行あるとき、ご兄弟で片方だけ登録したときに使います。生徒さんは初回登録をやり直さなくて済みます。</div>' +
        '<div class="field"><label>つなぐ元の生徒ID（LINE がつながっている生徒）</label><input type="text" id="lsFrom" placeholder="例 S0237" style="max-width:200px"></div><div id="lsSlot"></div>',
      footer: '<button type="button" class="btn sub close">やめる</button><button type="button" class="btn ok">確かめる</button>',
      onOpen: function (bg, close) {
        $('#lsFrom', bg).oninput = function () { $('#lsSlot', bg).innerHTML = ''; };   // 元を変えたら、LINE の選択は選び直し
        $('.ok', bg).onclick = function () {
          var sel = $('input[name=lsSlot]:checked', bg);
          var q = { studentId: s.id, fromStudentId: $('#lsFrom', bg).value.trim().toUpperCase(), slot: sel ? Number(sel.value) : 0 };
          busy($('.ok', bg), true);
          api('students.linkSameLine', Object.assign({ dryRun: true }, q)).then(function (r) {
            busy($('.ok', bg), false);
            if (!r.ok && r.code === 'choose') {
              $('#lsSlot', bg).innerHTML = '<div class="field"><label>どちらの LINE をつなぎますか</label>' + (r.lines || []).map(function (l) {
                return '<label style="display:block"><input type="radio" name="lsSlot" value="' + l.slot + '"> ' + l.slot + 'つ目' + (l.lineName ? '（' + esc(l.lineName) + '）' : '') + '</label>'; }).join('') + '</div>';
              showMsg(bg, r.error, 'warn'); return;
            }
            if (!r.ok) { showMsg(bg, r.error, 'err'); return; }
            showMsg(bg, '');
            confirmBox('同じ LINE をつなぐ', r.message, 'つなぐ').then(function (yes) {
              if (!yes) return;
              api('students.linkSameLine', q).then(function (x) { if (!x.ok) { showMsg(bg, x.error, 'err'); return; } toast(x.message); close(); if (onDone) onDone(); });
            });
          });
        };
      } });
  }

  /** prefill：新規のときの初期値（初回登録の「名簿に追加して承認」から。2026-10-01）。onDone(保存の応答) */
  function studentDialog(id, onDone, prefill) {
    var me = S.me, tAct = me.teachers.filter(function (t) { return t.active; });
    var draw = function (data) {
      var s = data.student || Object.assign({ status: '在籍', eiken: '未取得', joinedOn: today(), ngWeekdays: [], timebands: [], preferredTeachers: [], monthlyCount: '' }, prefill || {});
      var isNew = !id;
      var body = '<form class="form" id="sf">' +
        f('姓', '<input type="text" name="family" value="' + esc(s.family) + '" required>') + f('名', '<input type="text" name="given" value="' + esc(s.given) + '" required>') +
        f('フリガナ（姓名続けて）', '<input type="text" name="kana" value="' + esc(s.kana) + '"><div class="hint">ひらがな・半角カナはカタカナに直して保存します</div>') +
        '<div class="field full"><label>もう1人のフリガナ（ペアのときだけ）</label><input type="text" name="kana2" value="' + esc(s.kana2 || '') + '" style="max-width:320px"><div class="hint">ペア（2人で1つの予約）は、お二人を名簿の1行にします。名は「Aoi・Kanon」のように2人分、コースは「ペア45分」か「ペア60分」。LINE の初回登録は、どちらのフリガナでも当たります。別のご家庭どうしのペアは、LINE を2つまで連携できます</div></div>' +
        f('店舗', '<select name="store">' + opts(me.stores.filter(function (x) { return x.active || x.name === s.store; }).map(function (x) { return x.name; }), s.store, null, null, '選んでください') + '</select>') +
        f('コース', '<select name="course" id="course">' + opts(me.courses.filter(function (x) { return x.active || x.name === s.course; }), s.course, function (c) { return c.name; }, function (c) { return c.name; }, '選んでください') + '</select>') +
        f('月の回数', '<input type="number" name="monthlyCount" min="1" value="' + esc(s.monthlyCount) + '"><div class="hint">コースを選ぶと初期値が入ります</div>') + f('使用教材', '<input type="text" name="textbook" value="' + esc(s.textbook) + '">') +
        f('英検取得級', '<select name="eiken">' + opts(me.lists.eiken, s.eiken) + '</select>') + f('入会日', '<input type="date" name="joinedOn" value="' + esc(s.joinedOn) + '">') +
        f('在籍状況', isNew ? '<input type="text" value="在籍（新規は固定）" readonly><input type="hidden" name="status" value="在籍">' : '<select name="status" id="status">' + opts(['在籍', '休会', '退会'], s.status) + '</select><div class="hint">通常の休会・退会・復帰は下の「申請」に入れてください（適用月の1日に自動で切り替わります）</div>') +
        f('申請日／申請区分', '<div class="row"><input type="date" name="requestDate" id="requestDate" value="' + esc(s.requestDate) + '" style="width:160px"><select name="requestKind" id="requestKind" style="width:110px">' + opts(['休会', '退会', '復帰'], s.requestKind, null, null, '（なし）') + '</select></div>') +
        f('適用月', '<input type="month" name="applyMonth" id="applyMonth" value="' + esc(s.applyMonth) + '"><div class="hint" id="applyHint">休会・退会は申請日から自動計算（' + me.cutoffDay + '日まで→翌月、' + (me.cutoffDay + 1) + '日以降→翌々月）。復帰は手で入れます</div>') +
        // 曜日NG・希望時間帯は 2026-10-16 の社長確認で画面から外した（DB の列は残す。送らなければ API は触らない）。希望の先生は生徒の予約画面の最初の選択に使うので残す
        '<div class="field full"><label>希望の先生</label>' + checks('preferredTeachers', tAct, s.preferredTeachers, function (t) { return t.name; }, function (t) { return t.id; }) + '<div class="hint">生徒さんの予約画面で、最初から選ばれている先生（固定枠の先生も最初から選ばれます）。生徒さんは画面で変えられます</div></div>' +
        '<div class="field full"><label>固定枠（複数可。対象週は「第」の数字にチェック、空＝毎週）</label><div id="fixedRows"></div><button type="button" class="btn sub" id="fixedAdd">＋ 固定枠を足す</button>' +
        '<div class="hint">曜日・時間・先生の3つで1本。隔週なら第1・3のように。連続の2枠は2本に分けて入れます。変更は翌月分から反映されます</div></div>' +
        // 残り回数を生徒さんの画面に出さない（2026-12-15 社長・にん。そのつどお支払いの方）。name を付けず、保存のときに d.hideCount に入れる
        '<div class="field full"><label><input type="checkbox" id="hideCount"' + (s.hideCount ? ' checked' : '') + '> 残り回数を生徒さんの画面に出さない（そのつどお支払いの方。月の回数は 1 か月に取れる上限になり、翌月に持ち越しません）</label>' +
        '<div class="hint">生徒さんの画面に「あと n 回」などが出なくなります。予約の手順はほかの方と同じで、月の回数まで取れます。上限に達すると「これ以上のご予約は、LINE のメッセージでご連絡ください」と出ます。ご請求は「実績」で数えてください</div></div>' +
        // 教室を使わない（2026-12-25。教室の数の上限）。name を付けず、保存のときに d.noRoom に入れる
        '<div class="field full"><label><input type="checkbox" id="noRoom"' + (s.noRoom ? ' checked' : '') + '> 教室を使わない（派遣など）</label>' +
        '<div class="hint">この行の予約は、教室の数に数えません（教室の数は「設定」の店舗で決めます）</div></div>' +
        '<div class="field full"><label>備考</label><textarea name="note">' + esc(s.note) + '</textarea></div></form>' +
        (isNew ? '' : '<div class="skips" id="skips" style="margin-top:10px">' + skipsHtml(s, data.skips) + '</div><div class="readonly-box" style="margin-top:10px"><span>生徒ID <b>' + esc(s.id) + '</b></span><span>あと入れられる回数 ' + canBookHtml(s) + '</span><span class="muted">内訳：残り <b>' + s.remaining + '</b>・先使い <b>' + s.advance + '</b></span><span>回数付与済み月 <b>' + esc(s.grantedMonth) + '</b></span>' +
          '<span>LINE <b>' + (s.lineLinked ? (data.lines || []).map(function (l) { return (data.lines.length > 1 ? l.slot + 'つ目 ' : '連携済み ') + esc(l.linkedOn) + (l.lineName ? '（' + esc(l.lineName) + '）' : ''); }).join('／') || '連携済み ' + esc(s.lineLinkedOn) : '未連携') + '</b></span>' + (sameLineHtml(data) ? '<span>同じ LINE の生徒 <b>' + sameLineHtml(data) + '</b></span>' : '') + '<span>在籍状況変更日 <b>' + esc(s.statusChangedOn || '—') + '</b></span><span>今日以降の予約 <b>' + data.upcoming.length + ' 件</b></span><span>登録 <b>' + fmtDT(s.createdAt) + '</b></span><span>更新 <b>' + fmtDT(s.updatedAt) + '</b></span></div>' +
          '<details style="margin-top:10px"><summary class="muted small">回数の履歴（台帳。新しい順・50件まで）</summary><table class="tbl small"><thead><tr><th>日時</th><th>列</th><th>増減</th><th>理由</th><th>予約ID</th><th>備考</th><th>その後（残り／先使い）</th><th>操作者</th></tr></thead><tbody>' +
          data.ledger.map(function (l) { return '<tr><td class="nowrap">' + fmtDT(l.at) + '</td><td>' + esc(l.col) + '</td><td class="num">' + (l.delta > 0 ? '+' : '') + l.delta + '</td><td>' + esc(l.reason) + '</td><td>' + esc(l.bookingId) + '</td><td>' + esc(l.note) + '</td><td class="num">' + l.remainingAfter + '／' + l.advanceAfter + '</td><td class="small">' + esc(l.operator) + '</td></tr>'; }).join('') + '</tbody></table></details>');
      var m = openModal({ title: isNew ? '生徒の新規登録' : '生徒の編集　' + s.family + ' ' + s.given, body: body, sticky: true,
        left: isNew ? '' : '<button type="button" class="btn sub adjust">回数の調整</button>' + (s.lineLinked2 ? (data.lines || []).map(function (l) { return '<button type="button" class="btn sub unlink" data-slot="' + l.slot + '">LINE連携を解除（' + l.slot + 'つ目' + (l.lineName ? '：' + esc(l.lineName) : '') + '）</button>'; }).join('') : s.lineLinked ? '<button type="button" class="btn sub unlink" data-slot="">LINE連携を解除</button>' : '') +
          // 同じ LINE をつなぐ（2026-12-19）：未連携か、ペアの行で2つ目が空いているときだけ出す（ほかは解除してから）
          (s.status !== '退会' && (!s.lineLinked || (s.kana2 && !s.lineLinked2)) ? '<button type="button" class="btn sub linksame">同じ LINE をつなぐ</button>' : '') + '<a class="btn ghost" href="#bookings?studentId=' + esc(s.id) + '">予約を見る</a>',
        footer: '<button type="button" class="btn sub close">閉じる</button><button type="button" class="btn save">保存</button>',
        onOpen: function (bg, close) {
          var form = $('#sf', bg);
          var fixedRows = (s.fixedSlots || []).slice();
          var readFixed = function () {
            fixedRows = $$('.fx', bg).map(function (row) { return { weekday: $('.fx-wd', row).value, start: $('.fx-st', row).value, teacherId: $('.fx-t', row).value,
              weeks: $$('.fx-w', row).filter(function (c) { return c.checked; }).map(function (c) { return Number(c.value); }), online: $('.fx-on', row).checked,
              from: $('.fx-from', row).value, until: $('.fx-until', row).value }; });
            return fixedRows;
          };
          var drawFixed = function () {
            $('#fixedRows', bg).innerHTML = fixedRows.map(function (f, i) {
              return '<div class="row fx" data-i="' + i + '" style="margin-bottom:6px"><select class="fx-wd" style="width:80px">' + opts(me.lists.weekdays, f.weekday, null, null, '曜日') + '</select>' +
                '<select class="fx-st" style="width:100px">' + timeOptions(f.start, me.stepMinutes) + '</select><select class="fx-t" style="width:150px">' + opts(tAct, f.teacherId, function (t) { return t.name; }, function (t) { return t.id; }, '先生') + '</select>' +
                '<span class="small muted">第</span>' + [1, 2, 3, 4, 5].map(function (w) { return '<label class="small"><input type="checkbox" class="fx-w" value="' + w + '"' + ((f.weeks || []).map(Number).indexOf(w) >= 0 ? ' checked' : '') + '>' + w + '</label>'; }).join('') +
                '<label class="small" style="margin-left:6px"><input type="checkbox" class="fx-on"' + (f.online ? ' checked' : '') + '>オンライン</label>' +
                '<button type="button" class="btn ghost fx-del">削除</button>' +
                // 期間（2026-12-22）：空＝ずっと。折り返して2段目に出す
                '<div class="small" style="flex-basis:100%;margin-top:2px"><span class="muted">期間（空＝ずっと）</span> ' +
                '<label class="small">いつから <input type="date" class="fx-from" style="width:140px" value="' + esc(f.from || '') + '"></label> ' +
                '<label class="small">いつまで <input type="date" class="fx-until" style="width:140px" value="' + esc(f.until || '') + '"></label></div></div>';
            }).join('') || '<div class="muted small" style="margin-bottom:6px">なし</div>';
            $$('.fx-del', bg).forEach(function (b) { b.onclick = function () { readFixed(); fixedRows.splice(Number(b.closest('.fx').dataset.i), 1); drawFixed(); }; });
          };
          $('#fixedAdd', bg).onclick = function () { readFixed(); fixedRows.push({ weekday: '', start: '', teacherId: '', weeks: [] }); drawFixed(); };
          drawFixed();
          $('#course', bg).onchange = function () { var c = me.courses.find(function (x) { return x.name === $('#course', bg).value; }); if (c && (isNew || !form.monthlyCount.value)) form.monthlyCount.value = c.monthlyCount; };
          var autoApply = function () {
            var d = $('#requestDate', bg).value, k = $('#requestKind', bg).value;
            if ((k === '休会' || k === '退会') && d) { var p = d.split('-'); var n = Number(p[2]) <= me.cutoffDay ? 1 : 2; $('#applyMonth', bg).value = addMonths(p[0] + '-' + p[1], n); }
            if (!k) $('#applyMonth', bg).value = '';
          };
          $('#requestDate', bg).onchange = autoApply; $('#requestKind', bg).onchange = autoApply;
          $('.save', bg).onclick = function () {
            var d = formData(form); if (!isNew) d.studentId = id; d.fixedSlots = readFixed(); d.hideCount = $('#hideCount', bg).checked; d.noRoom = $('#noRoom', bg).checked;
            if (d.fixedSlots.some(function (f) { return f.from && f.until && f.from > f.until; })) { showMsg(bg, '固定枠の期間は、「いつから」が「いつまで」より前になるように入れてください', 'err'); return; }
            var go = function () {
              busy($('.save', bg), true);
              api('students.save', d).then(function (r) {
                busy($('.save', bg), false);
                if (!r.ok) { showMsg(bg, r.error, 'err'); return; }
                toast(r.message); if (r.warnings && r.warnings.length) showMsg(bg, r.warnings.join('\n'), 'warn');
                if (onDone) onDone(r);
                if (isNew || !(r.warnings && r.warnings.length)) close();
              });
            };
            if (!isNew && $('#status', bg) && $('#status', bg).value !== s.status) {
              confirmBox('在籍状況の手動切替', '申請を使わず今日付で「' + $('#status', bg).value + '」に切り替えます。通常の休会・退会・復帰は「申請日・申請区分」に入れてください。よろしいですか？', '切り替える').then(function (yes) { if (yes) go(); else $('#status', bg).value = s.status; });
            } else go();
          };
          if (!isNew) {
            $('.adjust', bg).onclick = function () { adjustDialog(s, function () { close(); studentDialog(id, onDone); }); };
            // 固定を休む日：足す・消すとその場で入る。直しかけの名簿の欄を消さないように、ここだけ描き直す
            var skReload = function () { api('students.get', { studentId: id }).then(function (r) { if (!r.ok) { toast(r.error, 'err'); return; } $('#skips', bg).innerHTML = skipsHtml(s, r.skips); bindSkips(bg, s, skReload); }); };
            bindSkips(bg, s, skReload);
            if ($('.linksame', bg)) $('.linksame', bg).onclick = function () { linkSameLineDialog(s, function () { close(); if (onDone) onDone(); studentDialog(id, onDone); }); };
            $$('.sameline', bg).forEach(function (a) { a.onclick = function (e) { e.preventDefault(); close(); studentDialog(a.dataset.id, onDone); }; });
            $$('.unlink', bg).forEach(function (ub) { ub.onclick = function () {
              var slot = Number(ub.dataset.slot) || 0;
              confirmBox('LINE連携を解除', s.family + ' ' + s.given + ' さんの LINE 連携' + (slot ? '（' + slot + 'つ目）' : '') + 'を解除します。\n生徒さんは次回 LINE を開いたときに初回登録をやり直します。\n兄弟で同じ LINE を使っている他の行には影響しません。' + (slot ? '\nもう1つの LINE はそのままです。' : ''), '解除する', true).then(function (yes) {
                if (!yes) return;
                api('students.unlinkLine', { studentId: id, slot: slot }).then(function (r) { if (!r.ok) { showMsg(bg, r.error, 'err'); return; } toast(r.message); close(); studentDialog(id, onDone); });
              });
            }; });
          }
        } });
    };
    if (!id) draw({}); else api('students.get', { studentId: id }).then(function (r) { if (!r.ok) { toast(r.error, 'err'); return; } draw(r); });
    function f(label, input) { return '<div class="field"><label>' + esc(label) + '</label>' + input + '</div>'; }
  }
  // あと入れられる回数（2026-12-28 にん「残り・先使いが分かりづらい」）：今月・来月に、あと何回予約を入れられるか。サーバーの canBook（予約の追加が見る上限と同じ計算）
  function canBookList(s) { return (s && s.canBook) || []; }
  function canBookPlain(s) { return canBookList(s).map(function (x) { return Number(String(x.month).substring(5)) + '月 ' + x.count; }).join('・') || '—'; }
  function canBookHtml(s) {
    if (s.status !== '在籍') return '<span class="muted">—</span>';
    return canBookList(s).map(function (x) { return '<span class="muted small">' + Number(String(x.month).substring(5)) + '月</span> <b>' + x.count + '</b>'; }).join('<span class="muted">・</span>') || '<span class="muted">—</span>';
  }
  // 窓の中の小さい字：内訳と、来月の数の出し方
  function canBookSub(s) { return '<div class="muted small">内訳：残り ' + s.remaining + '・先使い ' + s.advance + '（来月 ＝ 残り ＋ 月の回数 ' + (s.monthlyCount || 0) + ' − 先使い）</div>'; }
  function adjustDialog(s, onDone) {
    openModal({ title: '回数の調整（理由つき）', size: 'narrow', sticky: true,
      body: '<div class="muted small" style="margin-bottom:8px">' + esc(s.family + ' ' + s.given) + ' さん　いま：あと入れられる回数 ' + canBookPlain(s) + '（内訳：残り ' + s.remaining + '・先使い ' + s.advance + '）。足す・引くと、今月も来月も同じ数だけ変わります。特例のときだけ使います。台帳に「調整」として残ります。</div>' +
        '<form id="af"><input type="hidden" name="col" value="remaining">' +   // 2026-12-14 にん：「先使い回数」の選択肢をなくした。いつも残り回数に足す・引く（先使いを直すときは道具で）
        '<div class="field"><label>残り回数の増減（例：+1、-2）</label><input type="number" name="delta" value="1" step="1"></div><div class="field"><label>理由（必須）</label><input type="text" name="note"></div></form>',
      footer: '<button type="button" class="btn sub close">やめる</button><button type="button" class="btn save">調整する</button>',
      onOpen: function (bg, close) {
        $('.save', bg).onclick = function () {
          var d = formData($('#af', bg)); d.studentId = s.id; d.delta = Number(d.delta);
          busy($('.save', bg), true);
          api('students.adjustCount', d).then(function (r) { busy($('.save', bg), false); if (!r.ok) { showMsg(bg, r.error, 'err'); return; } toast(r.message); close(); if (onDone) onDone(); });
        };
      } });
  }

  // ---------- 先生 ----------
  function pageTeachers() {
    var v = shell('<h2>先生 <span class="sub">名前・担当店舗・対応コース・Google アカウント・カレンダー</span></h2>' +
      '<div class="toolbar"><span class="muted small">写真は先生の行を押して登録します（生徒の先生選択画面に出ます。なければ頭文字の丸）</span><label class="small"><input type="checkbox" id="offt"' + (isNarrow() ? '' : ' checked') + '> 無効の先生も出す</label><span class="grow"></span><button type="button" class="btn sub" id="cal">カレンダーを作成・共有（未作成の先生）</button><button type="button" class="btn" id="new">＋ 新しい先生</button></div><div id="list" class="l-tc"></div>');
    var draw = function () {
      $('#list').innerHTML = '<table class="tbl"><thead><tr><th></th><th>先生ID</th><th>名前</th><th>担当店舗</th><th>対応コース</th><th>Google アカウント</th><th>色</th><th>ひとこと</th><th>カレンダー</th><th>状態</th></tr></thead><tbody>' +
        S.me.teachers.filter(function (t) { return t.active || $('#offt').checked; }).map(function (t) {
          return '<tr class="click ' + (t.active ? '' : 'dim') + '" data-id="' + esc(t.id) + '"><td>' + thumb(t) + '</td><td>' + esc(t.id) + '</td><td class="nowrap">' + esc(t.name) + '</td><td>' + esc(t.stores.join('、')) + '</td><td>' + esc(t.courses.join('、')) + '</td><td class="small">' + esc(t.googleAccount) + '</td><td>' + esc(t.color) + '</td><td class="small">' + esc(t.message) + '</td>' +
            '<td>' + (t.hasCalendar ? '作成済' : '<span class="tag yellow">未作成</span>') + '</td><td class="nowrap">' + (t.active ? '有効' : '無効') + (t.noSelf ? ' <span class="tag" title="生徒さんの画面に出さない（予約は事務が入れる先生）">画面に出さない</span>' : '') + (t.selfEarly ? ' <span class="tag" title="午前も、生徒さんの画面から予約できる（2026-12-21）">午前も</span>' : '') + (t.travelMinutes !== null && t.travelMinutes !== undefined ? ' <span class="tag" title="教室の間の移動時間（この先生だけ。2026-12-31）">移動 ' + t.travelMinutes + ' 分</span>' : '') + '</td></tr>';
        }).join('') + '</tbody></table>';
      $$('tr.click', $('#list')).forEach(function (tr) { tr.onclick = function () { teacherDialog(tr.dataset.id, reload); }; });
    };
    var reload = function () { api('me').then(function (r) { if (r.ok) { S.me = r; draw(); loadPhotos(draw); } }); };
    $('#offt').onchange = draw;
    $('#new').onclick = function () { teacherDialog('', reload); };
    $('#cal').onclick = function () {
      var btn = $('#cal');
      confirmBox('カレンダーを作成・共有', 'カレンダーが未作成の有効な先生について、専用カレンダーを作ります。Google アカウントが入っている先生には、専用カレンダーと担当店舗の全体カレンダーを、どちらも「閲覧」で共有します（予定の変更はできません）。\n共有した先生には Google から通知メールが届きます。', '実行する').then(function (yes) {
        if (!yes) return; busy(btn, true);
        api('teachers.calendars', {}).then(function (r) { busy(btn, false); if (!r.ok) { toast(r.error, 'err'); return; } toast(r.message + (r.notes.length ? '\n' + r.notes.join('\n') : '')); reload(); });
      });
    };
    draw(); loadPhotos(draw);
  }
  function thumb(t) { var u = S.photos && S.photos[t.id]; return u ? '<img class="thumb" src="' + esc(u) + '" alt="">' : '<span class="thumb">' + esc(String(t.name || '?').charAt(0)) + '</span>'; }
  function loadPhotos(then) { api('teachers.photos').then(function (r) { if (r.ok) { S.photos = r.photos || {}; if (then) then(); } }); }
  function teacherDialog(id, onDone) {
    var me = S.me, t = me.teachers.find(function (x) { return x.id === id; }) || { stores: [], courses: [], active: true, color: '' };
    // カレンダー色：一覧にない値（Claude から付けた週のカレンダーの色 #RRGGBB。2026-12-26）は選択肢に足して、保存で消えないようにする
    openModal({ title: id ? '先生の編集　' + t.name : '新しい先生', sticky: true,
      body: '<form class="form" id="tf"><div class="field"><label>名前</label><input type="text" name="name" value="' + esc(t.name) + '"></div><div class="field"><label>カレンダー色</label><select name="color">' + opts(t.color && me.lists.colors.indexOf(t.color) < 0 ? me.lists.colors.concat(t.color) : me.lists.colors, t.color, null, null, '（指定なし）') + '</select></div>' +
        '<div class="field full"><label>担当店舗</label>' + checks('stores', me.stores.map(function (s) { return s.name; }), t.stores) + '</div><div class="field full"><label>対応コース</label>' + checks('courses', me.courses.map(function (c) { return c.name; }), t.courses) + '</div>' +
        '<div class="field"><label>Google アカウント（カレンダーの共有先）</label><input type="email" name="googleAccount" value="' + esc(t.googleAccount) + '"><div class="hint">空欄なら共有しない</div></div><div class="field"><label>状態</label><select name="active"><option value="true"' + (t.active ? ' selected' : '') + '>有効</option><option value="false"' + (!t.active ? ' selected' : '') + '>無効</option></select><div class="hint">無効にすると予約画面・提案から外れます。カレンダーと過去の予約はそのまま</div></div>' +
        // 生徒さんの画面に出さない（2026-12-15 社長：固定・クラスだけの先生。予約は事務が入れる）
        '<div class="field full"><label><input type="checkbox" id="noSelf"' + (t.noSelf ? ' checked' : '') + '> 生徒さんの画面に出さない（予約は事務が入れる先生）</label><div class="hint">生徒さんの「先生を選ぶ」・空き状況・候補に出ず、生徒さんからの予約・振替の行き先にもなりません。固定のレッスンの自動予約、運営の画面からの予約、生徒さんがご自分の予約を見る・キャンセル・ほかの先生へ振替することは、これまでどおりです</div></div>' +
        // 午前も、生徒さんの画面から予約できる（2026-12-21 社長：Sergio 先生・Pascale 先生）
        '<div class="field full"><label><input type="checkbox" id="selfEarly"' + (t.selfEarly ? ' checked' : '') + '> 午前も、生徒さんの画面から予約できる</label><div class="hint">生徒さんが画面から予約できる時間（平日 13:00〜）より前の、この先生の出勤時間も、生徒さんの画面に出します。日曜と、終わりの時刻は変わりません。</div></div>' +
        // 先生ごとの、教室の間の移動時間（2026-12-31 社長。空＝設定のとおり）
        '<div class="field"><label>教室の間の移動時間（分）</label><input type="number" name="travelMinutes" min="0" max="240" inputmode="numeric" placeholder="空＝設定のとおり" value="' + esc(t.travelMinutes) + '"><div class="hint">この先生だけの分数です。空なら「設定」の分数（全員と同じ）。短くすると、生徒さんの画面にも、その短い移動で入る時刻が出ます</div></div>' +
        '<div class="field full"><label>ひとこと（生徒の先生選択画面に出ます）</label><input type="text" name="message" value="' + esc(t.message) + '"></div></form>' +
        (id ? '<div class="readonly-box" style="margin-top:10px"><span>先生ID <b>' + esc(t.id) + '</b></span><span>カレンダー <b>' + (t.hasCalendar ? '作成済' : '未作成') + '</b></span></div>' +
          '<h3>写真（生徒の先生選択画面に出ます）</h3><div class="photo-box"><div id="pv">' + thumb(t) + '</div><div><input type="file" id="pfile" accept="image/*"><div class="hint">選ぶと長辺 300px に縮めて登録します。正方形に近い写真がきれいに出ます</div>' + (S.photos && S.photos[t.id] ? '<button type="button" class="btn small danger" id="pdel" style="margin-top:6px">写真を消す</button>' : '') + '</div></div>' : ''),
      footer: '<button type="button" class="btn sub close">閉じる</button><button type="button" class="btn save">保存</button>',
      onOpen: function (bg, close) {
        if ($('#pfile', bg)) $('#pfile', bg).onchange = function () {
          var f = $('#pfile', bg).files[0]; if (!f) return;
          shrinkImage(f, 300).then(function (dataUrl) { return api('teachers.photo', { teacherId: id, dataUrl: dataUrl }); }).then(function (r) {
            if (!r.ok) { showMsg(bg, r.error, 'err'); return; } toast(r.message); S.photos = S.photos || {}; S.photos[id] = r.url; $('#pv', bg).innerHTML = thumb(t); if (onDone) onDone();
          }).catch(function (e) { showMsg(bg, '画像を読めませんでした（' + e.message + '）', 'err'); });
        };
        if ($('#pdel', bg)) $('#pdel', bg).onclick = function () { api('teachers.photo', { teacherId: id, remove: true }).then(function (r) { if (!r.ok) { showMsg(bg, r.error, 'err'); return; } toast(r.message); delete S.photos[id]; $('#pv', bg).innerHTML = thumb(t); $('#pdel', bg).remove(); if (onDone) onDone(); }); };
        $('.save', bg).onclick = function () {
          var d = formData($('#tf', bg)); if (id) d.teacherId = id; d.active = d.active === 'true'; d.noSelf = $('#noSelf', bg).checked; d.selfEarly = $('#selfEarly', bg).checked;
          busy($('.save', bg), true);
          api('teachers.save', d).then(function (r) { busy($('.save', bg), false); if (!r.ok) { showMsg(bg, r.error, 'err'); return; } close(); if (r.message.indexOf('※') >= 0) openModal({ title: '保存しました', size: 'narrow', body: '<div style="white-space:pre-wrap">' + esc(r.message) + '</div>' }); else toast(r.message); if (onDone) onDone(); });
        };
      } });
  }

  // ---------- シフト ----------
  function pageShifts() {
    var month = /^\d{4}-\d{2}$/.test(S.query.month || '') ? S.query.month : today().substring(0, 7);
    var v = shell('<h2>シフト <span class="sub">基本パターン（毎週）＋休み・臨時出勤（日付指定）。マスを押すと、その日の休み・臨時出勤を入れられます</span></h2>' +
      '<div class="toolbar"><button type="button" class="btn sub small" id="prev">‹ 前の月</button><b id="mlabel" style="font-size:16px"></b><button type="button" class="btn sub small" id="next">次の月 ›</button><span class="grow"></span>' +
      '<button type="button" class="btn sub" id="xlsx">Excel に出す</button><button type="button" class="btn sub" id="regen">枠を作り直す（復旧用）</button><button type="button" class="btn sub" id="closure">教室のお休みを入れる</button><button type="button" class="btn" id="newbase">＋ 基本パターンを足す</button></div>' +
      '<div class="legend pc-only"><span><i style="background:#fdecea"></i>休みが入っている日</span><span><i style="background:#e6f4ea"></i>臨時出勤の日</span><span><span class="bk">2</span> 予約中の件数</span></div><div id="grid" class="loading">読み込み中…</div><div id="below"></div>');
    var go = function (m) { location.hash = '#shifts?month=' + m; };
    $('#prev').onclick = function () { go(addMonths(month, -1)); }; $('#next').onclick = function () { go(addMonths(month, 1)); };
    $('#mlabel').textContent = month.substring(0, 4) + '年' + (+month.substring(5)) + '月';
    var load = function () {
      api('shifts.month', { month: month }).then(function (r) {
        if (!v.isConnected) return;
        if (!r.ok) { $('#grid').innerHTML = '<div class="msg err">' + esc(r.error) + '</div>'; return; }
        var exByKey = {}; r.exceptions.forEach(function (e) { var k = e.teacherId + '|' + e.date; (exByKey[k] = exByKey[k] || []).push(e); });
        var head = '<tr><th class="tname">先生</th>' + r.days.map(function (d) { return '<th class="' + (d.weekday === '土' ? 'sat' : d.weekday === '日' ? 'sun' : '') + '">' + (+d.ymd.substring(8)) + '<br>' + d.weekday + '</th>'; }).join('') + '</tr>';
        var rows = r.teachers.map(function (t) {
          return '<tr><td class="tname">' + esc(t.name) + '</td>' + r.days.map(function (d) {
            var k = t.id + '|' + d.ymd, ivs = r.cells[k] || [], ex = exByKey[k] || [], n = r.bookingCount[k] || 0;
            var cls = 'cell' + (d.ymd < r.today ? ' past' : '') + (d.ymd === r.today ? ' today' : '') + (ex.some(function (e) { return e.kind === '休み'; }) ? ' off' : ex.some(function (e) { return e.kind === '臨時出勤'; }) ? ' extra' : '');
            return '<td class="' + cls + '" data-t="' + esc(t.id) + '" data-d="' + d.ymd + '">' + ivs.map(function (iv) { return '<span class="iv">' + hm(iv.start).replace(/^0/, '') + '-' + hm(iv.end).replace(/^0/, '') + '</span>'; }).join('') + (n ? '<span class="bk">' + n + '</span>' : '') + '</td>';
          }).join('') + '</tr>';
        }).join('');
        // スマホ幅（2026-12-30）：31 日ぶんの細かい表の代わりに、先生を 1 人選ぶ → その先生の 1 日ずつの行（押すと、その日の休み・臨時出勤）
        var narrow = isNarrow(), one = narrow ? r.teachers.find(function (t) { return t.id === S.shiftT; }) : null;
        if (narrow) { $('#grid').className = ''; drawPhone(r, one, exByKey); } else
        $('#grid').innerHTML = '<div class="shift-grid"><table><thead>' + head + '</thead><tbody>' + rows + '</tbody></table></div>';
        $$('td.cell', $('#grid')).forEach(function (td) { td.onclick = function () { cellDialog(td.dataset.t, td.dataset.d, r, load); }; });
        // 下の 2 つの一覧は、API が先生ごと（teacher_id の順）に並べて返す。先生のまとまりで背景を交互に変え、2 行目からは先生の名前を薄くする（探しやすく。2026-12-14）
        var grp = function (list) { var g = -1, prev = null; return list.map(function (s) { var first = s.teacherId !== prev; if (first) g++; prev = s.teacherId; return { first: first, cls: 'g' + (g % 2) + (first ? ' gfirst' : '') }; }); };
        var tname = function (s, gi) { return '<td class="nowrap tn' + (gi.first ? '' : ' cont') + '">' + esc(teacherName(s.teacherId)) + '</td>'; };
        var kindTag = function (k) { return '<span class="tag ' + (k === '休み' ? 'red' : k === '臨時出勤' ? 'green' : '') + '">' + esc(k) + '</span>'; };
        var mineOnly = function (list) { return narrow ? list.filter(function (x) { return one && x.teacherId === one.id; }) : list; };
        var bList = mineOnly(r.base), eList = mineOnly(r.exceptions), gb = grp(bList), ge = grp(eList);
        var base = '<table class="tbl shiftlist"><thead><tr><th>ID</th><th>先生</th><th>曜日</th><th>時間</th><th>店舗</th><th>適用開始</th><th>適用終了</th><th>備考</th><th></th></tr></thead><tbody>' + bList.map(function (s, i) {
          return '<tr class="' + gb[i].cls + '"><td>' + esc(s.id) + '</td>' + tname(s, gb[i]) + '<td class="nowrap">' + esc(s.weekday) + '</td><td class="nowrap">' + esc(s.start + '〜' + s.end) + '</td><td class="nowrap">' + esc(s.store || 'どこでも') + '</td><td class="nowrap">' + esc(s.validFrom) + '</td><td class="nowrap">' + esc(s.validTo) + '</td><td class="small">' + esc(s.note) + (s.errors.length ? '<div class="msg err small" style="margin:2px 0">' + esc(s.errors.join('／')) + '</div>' : '') + '</td>' +
            '<td class="actions"><button type="button" class="btn small sub edit" data-id="' + esc(s.id) + '">編集</button><button type="button" class="btn small danger del" data-id="' + esc(s.id) + '">削除</button></td></tr>';
        }).join('') + '</tbody></table>';
        var exc = eList.length ? '<table class="tbl shiftlist"><thead><tr><th>ID</th><th>先生</th><th>種別</th><th>日付</th><th>時間</th><th>店舗</th><th>備考</th><th></th></tr></thead><tbody>' + eList.map(function (s, i) {
          return '<tr class="' + ge[i].cls + '"><td>' + esc(s.id) + '</td>' + tname(s, ge[i]) + '<td class="nowrap">' + kindTag(s.kind) + '</td><td class="nowrap">' + fmtD(s.date) + '</td><td class="nowrap">' + (s.start ? esc(s.start + '〜' + s.end) : '終日') + '</td><td class="nowrap">' + esc(s.store || 'どこでも') + '</td><td class="small">' + esc(s.note) + '</td>' +
            '<td class="actions"><button type="button" class="btn small sub edit" data-id="' + esc(s.id) + '">編集</button><button type="button" class="btn small danger del" data-id="' + esc(s.id) + '">削除</button></td></tr>';
        }).join('') + '</tbody></table>' : '<div class="muted" style="padding:8px">この月の休み・臨時出勤はありません</div>';
        var outside = r.outside.length ? '<div class="msg warn">先生の出勤時間の外に出ている予約が ' + r.outside.length + ' 件あります（予約は残っています。振替の連絡をお願いします） <a class="btn small sub" href="#bookings?from=' + r.outside[0].date + '&to=' + r.outside[r.outside.length - 1].date + '&state=予約中&select=' + r.outside.map(function (b) { return b.id; }).join(',') + '">予約の画面で選んだ状態で開く</a></div>' + bookingTable(r.outside) : '';
        $('#xlsx').onclick = function () {
          var base = [['出力日時', fmtNow()], [], ['ID', '先生', '曜日', '開始', '終了', '店舗', '適用開始', '適用終了', '備考']].concat(r.base.map(function (x) { return [x.id, teacherName(x.teacherId), x.weekday, x.start, x.end, x.store || 'どこでも', x.validFrom, x.validTo, x.note]; }));
          var exc = [['対象月', month], [], ['ID', '先生', '種別', '日付', '開始', '終了', '店舗', '備考']].concat(r.exceptions.map(function (x) { return [x.id, teacherName(x.teacherId), x.kind, x.date, x.start || '終日', x.end, x.store || 'どこでも', x.note]; }));
          var grid = [['先生'].concat(r.days.map(function (d) { return (+d.ymd.substring(8)) + '（' + d.weekday + '）'; }))].concat(r.teachers.map(function (t) { return [t.name].concat(r.days.map(function (d) { return (r.cells[t.id + '|' + d.ymd] || []).map(function (iv) { return hm(iv.start) + '-' + hm(iv.end); }).join(' '); })); }));
          xlsx('ビヨンド_シフト_' + month + '.xlsx', [{ name: '一面表示', rows: [['対象月', month], ['出力日時', fmtNow()], []].concat(grid) }, { name: '基本パターン', rows: base }, { name: '休み・臨時出勤', rows: exc }], 'シフト', r.base.length + r.exceptions.length, month);
        };
        // 2 つの一覧は横に並べず、縦に並べる（横に並べると列が狭く、「休み」「どこでも」が 2 行に折れた。2026-12-09）
        $('#below').innerHTML = outside + (narrow && !one ? '' : '<div class="card"><h3 style="margin-top:0">基本パターン（毎週）</h3>' + base + '</div><div class="card"><h3 style="margin-top:0">この月の休み・臨時出勤</h3>' + exc + '</div>');
        var all = r.base.concat(r.exceptions);
        $$('.edit', $('#below')).forEach(function (b) { b.onclick = function () { shiftDialog(all.find(function (s) { return s.id === b.dataset.id; }), load); }; });
        $$('.del', $('#below')).forEach(function (b) { b.onclick = function () {
          var s = all.find(function (x) { return x.id === b.dataset.id; });
          confirmBox('シフトの行を消す', s.id + '　' + teacherName(s.teacherId) + '先生　' + s.kind + '　' + (s.kind === '基本' ? s.weekday + '曜 ' : fmtD(s.date) + ' ') + (s.start ? s.start + '〜' + s.end : '終日') + '\n\n消すと、当月・翌月の枠を作り直します。予約は消えません。', '消す', true).then(function (yes) {
            if (!yes) return; api('shifts.delete', { shiftId: s.id }).then(function (r) { if (!r.ok) { toast(r.error, 'err'); return; } toast(r.message); load(); });
          });
        }; });
      });
    };
    /** スマホ幅のシフト：上に大きいボタン 2 つ、先生を選ぶ、選んだ先生の 1 日ずつの行 */
    var drawPhone = function (r, one, exByKey) {
      var acts = '<div class="bigacts"><button type="button" class="btn spadd" data-kind="休み">お休みを入れる</button><button type="button" class="btn sub spadd" data-kind="臨時出勤">臨時出勤を入れる</button></div>';
      if (!one) {
        $('#grid').innerHTML = acts + '<h3>先生を選んで、出勤を見る・直す</h3><div class="pick-list">' + r.teachers.map(function (t) {
          var n = r.days.filter(function (d) { return (r.cells[t.id + '|' + d.ymd] || []).length; }).length;
          return '<button type="button" class="pick spt" data-t="' + esc(t.id) + '"><span class="pick-top"><b>' + esc(t.name) + '</b><span class="muted small">出勤 ' + n + ' 日 ›</span></span></button>';
        }).join('') + '</div>';
      } else {
        var days = r.days.filter(function (d) { return d.ymd >= r.today; });
        $('#grid').innerHTML = '<div class="ttd-head"><button type="button" class="btn sub small" id="spback">‹ 先生を選ぶ</button><b>' + esc(one.name) + '先生</b></div>' + acts +
          '<div class="muted small" style="margin-bottom:6px">日を押すと、その日の休み・臨時出勤を入れたり直したりできます。毎週の出勤は、下の「基本パターン」で直します。</div>' +
          (days.length ? '<div class="spdays">' + days.map(function (d) {
            var k = one.id + '|' + d.ymd, ivs = r.cells[k] || [], ex = exByKey[k] || [], n = r.bookingCount[k] || 0;
            var off = ex.some(function (e) { return e.kind === '休み'; }), plus = ex.some(function (e) { return e.kind === '臨時出勤'; });
            return '<button type="button" class="spday' + (ivs.length ? '' : ' none') + (d.ymd === r.today ? ' today' : '') + '" data-d="' + d.ymd + '"><b class="' + (d.weekday === '土' ? 'sat' : d.weekday === '日' ? 'sun' : '') + '">' + fmtD(d.ymd) + '</b><span class="spiv">' +
              (ivs.length ? ivs.map(function (iv) { return hm(iv.start) + '〜' + hm(iv.end) + ' <small>' + esc(iv.store || 'どこでも') + '</small>'; }).join('<br>') : '出勤なし') + '</span><span class="spmk">' + (off ? '<span class="tag red">休み</span>' : '') + (plus ? '<span class="tag green">臨時</span>' : '') + (n ? '<span class="small">予約 ' + n + '</span>' : '') + '</span></button>';
          }).join('') + '</div>' : '<div class="muted">この月は、もう過ぎました</div>');
      }
      var pick = function (id) { S.shiftT = id; load(); window.scrollTo(0, 0); };
      $$('.spt', $('#grid')).forEach(function (b) { b.onclick = function () { pick(b.dataset.t); }; });
      if ($('#spback')) $('#spback').onclick = function () { pick(''); };
      $$('.spday', $('#grid')).forEach(function (b) { b.onclick = function () { cellDialog(one.id, b.dataset.d, r, load); }; });
      $$('.spadd', $('#grid')).forEach(function (b) { b.onclick = function () { shiftDialog({ kind: b.dataset.kind, teacherId: one ? one.id : '', date: r.today.substring(0, 7) === month ? r.today : month + '-01', allDay: b.dataset.kind === '休み' }, load); }; });
    };
    $('#newbase').onclick = function () { shiftDialog({ kind: '基本', teacherId: (isNarrow() && S.shiftT) || '' }, load); };
    $('#closure').onclick = function () { closureDialog(load); };
    $('#regen').onclick = function () {
      confirmBox('枠を作り直す', '全員の当月・翌月の枠を、シフトから作り直します（何かおかしいときの復旧用。ふだんはシフトを保存するたびに自動で作り直されます）。予約は消えません。', '作り直す').then(function (yes) {
        if (!yes) return; api('slots.regenerate', {}).then(function (r) { if (!r.ok) { toast(r.error, 'err'); return; } toast(r.message); load(); });
      });
    };
    load();
  }
  function cellDialog(teacherId, date, r, onDone) {
    var ivs = r.cells[teacherId + '|' + date] || [], ex = r.exceptions.filter(function (e) { return e.teacherId === teacherId && e.date === date; });
    var m = openModal({ title: teacherName(teacherId) + '先生　' + fmtD(date), size: 'narrow',
      body: '<div class="avail"><b>出勤時間</b>：' + (ivs.length ? ivs.map(function (iv) { return hm(iv.start) + '〜' + hm(iv.end) + '（' + (iv.store || 'どこでも') + '）'; }).join('、') : '<span class="muted">出勤なし</span>') + '<br><b>予約中</b>：' + (r.bookingCount[teacherId + '|' + date] || 0) + ' 件</div>' +
        (ex.length ? '<h3>この日の休み・臨時出勤</h3><table class="tbl"><tbody>' + ex.map(function (e) { return '<tr><td>' + esc(e.kind) + '</td><td>' + (e.start ? esc(e.start + '〜' + e.end) : '終日') + '</td><td>' + esc(e.store) + '</td><td class="small">' + esc(e.note) + '</td><td class="actions"><button type="button" class="btn small sub edit" data-id="' + esc(e.id) + '">編集</button></td></tr>'; }).join('') + '</tbody></table>' : '') +
        '<h3>この日に入れる</h3><div class="row"><button type="button" class="btn sub add" data-kind="休み">休み（終日）</button><button type="button" class="btn sub add" data-kind="休み時間">休み（時間を指定）</button><button type="button" class="btn sub add" data-kind="臨時出勤">臨時出勤</button></div>' +
        '<div class="muted small" style="margin-top:8px">休みを入れた時間に予約があれば、保存のあとに知らせます（予約は消えません）。</div>',
      onOpen: function (bg, close) {
        $$('.add', bg).forEach(function (b) { b.onclick = function () { close(); shiftDialog({ kind: b.dataset.kind === '臨時出勤' ? '臨時出勤' : '休み', teacherId: teacherId, date: date, allDay: b.dataset.kind === '休み' }, onDone); }; });
        $$('.edit', bg).forEach(function (b) { b.onclick = function () { close(); shiftDialog(ex.find(function (e) { return e.id === b.dataset.id; }), onDone); }; });
      } });
  }
  // 教室のお休み（2027-01。在籍中の先生全員に「休み」（終日）の行をまとめて入れる・まとめて消す。screen-admin.md 4.6）
  // どちらも、先に dryRun で件数を出して確認の窓 →「はい」で本番の呼び出し
  function closureDialog(onDone) {
    var t0 = today();
    openModal({ title: '教室のお休み（先生全員）', size: 'narrow', sticky: true,
      body: '<form class="form" id="cf"><div class="field"><label>始まりの日</label><input type="date" name="from" value="' + t0 + '" min="' + t0 + '"></div>' +
        '<div class="field"><label>終わりの日</label><input type="date" name="to" value="' + t0 + '" min="' + t0 + '"></div>' +
        '<div class="field full"><label>メモ（必須）</label><input type="text" name="note" placeholder="例：年末年始"><div class="hint">消すときは、このメモと同じ文字で探します</div></div></form>' +
        '<div class="muted small">「入れる」：在籍中の先生全員に、期間の 1 日ごとに「休み（終日）」を入れます。すでに終日の休みが入っている日は飛ばします。期間は 31 日まで、今日より前の日は入れられません。<br>' +
        '「消す」：期間の中の、終日の「休み」で、メモがまったく同じ行だけを全員ぶん消します（時間つきの休みや、メモの違う個人のお休みは消しません）。<br>どちらも、先に件数を出して確かめてから入れます。予約は消えません。</div>',
      footer: '<button type="button" class="btn sub close">やめる</button><button type="button" class="btn danger rm">消す</button><button type="button" class="btn add">入れる</button>',
      onOpen: function (bg, close) {
        var run = function (btn, action) {
          var d = formData($('#cf', bg)); if (!d.to) d.to = d.from;
          busy(btn, true);
          api(action, { from: d.from, to: d.to, note: d.note, dryRun: true }).then(function (r) {
            busy(btn, false);
            if (!r.ok) { showMsg(bg, r.error, 'err'); return; }
            showMsg(bg, '');
            var span = fmtD(r.from) + (r.to !== r.from ? '〜' + fmtD(r.to) : '') + '（' + r.days + ' 日）　メモ「' + r.note + '」';
            var text = action === 'shifts.closureAdd'
              ? span + '\n\n在籍中の先生 ' + r.teachers + ' 人に、休み（終日）を ' + r.add + ' 行入れます。' + (r.skip ? '\nすでに終日の休みが入っている ' + r.skip + ' 行は飛ばします。' : '') +
                (r.bookings ? '\n\nこの期間に予約中の予約が ' + r.bookings + ' 件あります。予約は残りますが、出勤時間の外になります。振替の連絡をお願いします。' : '\n\nこの期間に予約中の予約はありません。')
              : span + '\n\n先生 ' + r.teachers + ' 人の、休み（終日）を ' + r.remove + ' 行消します。';
            var nothing = action === 'shifts.closureAdd' ? !r.add : !r.remove;
            if (nothing) { showMsg(bg, action === 'shifts.closureAdd' ? '入れる行はありません（全員、もう終日の休みが入っています）' : '消す行はありません（同じメモの終日のお休みが、この期間にありません）', 'warn'); return; }
            confirmBox(action === 'shifts.closureAdd' ? '教室のお休みを入れる' : '教室のお休みを消す', text, action === 'shifts.closureAdd' ? '入れる' : '消す', action !== 'shifts.closureAdd').then(function (yes) {
              if (!yes) return; busy(btn, true);
              api(action, { from: d.from, to: d.to, note: d.note }).then(function (x) {
                busy(btn, false);
                if (!x.ok) { showMsg(bg, x.error, 'err'); return; }
                toast(x.message); close(); if (onDone) onDone();
              });
            });
          });
        };
        $('.add', bg).onclick = function () { run($('.add', bg), 'shifts.closureAdd'); };
        $('.rm', bg).onclick = function () { run($('.rm', bg), 'shifts.closureRemove'); };
      } });
  }
  function shiftDialog(s, onDone) {
    var me = S.me, isNew = !s.id, tAct = me.teachers.filter(function (t) { return t.active || t.id === s.teacherId; });
    var kind = s.kind || '基本';
    openModal({ title: (isNew ? 'シフトを足す：' : 'シフトの編集：') + kind, size: 'narrow', sticky: true,
      body: '<form class="form" id="wf"><input type="hidden" name="kind" value="' + esc(kind) + '">' +
        '<div class="field full"><label>先生</label><select name="teacherId"' + (isNew ? '' : ' disabled') + '>' + opts(tAct, s.teacherId, function (t) { return t.name; }, function (t) { return t.id; }, '選んでください') + '</select></div>' +
        (kind === '基本' ? '<div class="field"><label>曜日</label><select name="weekday">' + opts(me.lists.weekdays, s.weekday, null, null, '選んでください') + '</select></div>' : '<div class="field"><label>日付</label><input type="date" name="date" value="' + esc(s.date) + '"></div>') +
        (kind === '休み' ? '<div class="field"><label>休みの範囲</label><select name="allDay" id="allDay"><option value="1"' + (s.allDay || (!isNew && !s.start) ? ' selected' : '') + '>終日</option><option value="0"' + (!(s.allDay || (!isNew && !s.start)) ? ' selected' : '') + '>時間を指定</option></select></div>' : '<div class="field"><label>店舗</label><select name="store" id="wstore"></select><div class="hint" id="wstoreHint"></div></div>') +
        '<div class="field" id="timeRow"><label>開始〜終了</label><div class="row"><select name="start" style="width:110px">' + timeOptions(s.start, me.stepMinutes, 480, 1380) + '</select>〜<select name="end" style="width:110px">' + timeOptions(s.end, me.stepMinutes, 480, 1380) + '</select></div></div>' +
        (kind === '基本' ? '<div class="field"><label>適用開始日（任意）</label><input type="date" name="validFrom" value="' + esc(s.validFrom) + '"><div class="hint">「来月からシフトを変える」を前もって入れるとき</div></div><div class="field"><label>適用終了日（任意）</label><input type="date" name="validTo" value="' + esc(s.validTo) + '"></div>' : '') +
        '<div class="field full"><label>備考</label><input type="text" name="note" value="' + esc(s.note) + '"></div></form>' +
        (kind === '基本' ? '<div class="muted small">定期の休憩（毎週の同じ時間）は、基本の行を2本に分けて入れます（例：15:00〜17:00 と 17:30〜20:00）。同じ時間に2店舗は登録できません。</div>' : '') +
        '<div class="muted small" style="margin-top:6px">保存すると、その先生の当月・翌月の枠を作り直します。</div>',
      footer: '<button type="button" class="btn sub close">やめる</button><button type="button" class="btn save">保存</button>',
      onOpen: function (bg, close) {
        var form = $('#wf', bg);
        var syncTime = function () { if ($('#allDay', bg)) $('#timeRow', bg).style.display = $('#allDay', bg).value === '1' ? 'none' : ''; };
        if ($('#allDay', bg)) $('#allDay', bg).onchange = syncTime; syncTime();
        // 店舗：「指定なし（担当店舗のどこでも）」は、担当店舗が 2 つ以上の先生のときだけ出す（2027-01 に戻した。10/19 に外していた）。
        // 店舗が空の行（一覧で「どこでも」）を開いたときは、勝手に 1 つ選ばれないよう「指定なし」のままにする。値 '*' は保存のときに空へ
        var ANY = '*';
        var syncStore = function () {
          var sel = $('#wstore', bg); if (!sel) return;
          var t = me.teachers.find(function (x) { return x.id === form.teacherId.value; });
          var many = !!t && (t.stores || []).length >= 2, keepAny = !isNew && !s.store && kind !== '休み';
          var cur = sel.options.length ? sel.value : (keepAny ? ANY : s.store);
          var list = (many || keepAny ? [[ANY, '指定なし（担当店舗のどこでも）']] : []).concat(me.stores.map(function (x) { return [x.name, x.name]; }));
          if (cur === ANY && !(many || keepAny)) cur = '';
          sel.innerHTML = opts(list, cur, function (x) { return x[1]; }, function (x) { return x[0]; }, '選んでください');
          $('#wstoreHint', bg).textContent = many || keepAny ? '「指定なし」にすると、担当店舗（' + (t ? t.stores.join('・') : '') + '）のどこの生徒さんの予約も入ります。同じ日に教室をまたぐときの移動の時間は、「設定」の移動時間で空きます' : '店舗を選びます';
        };
        if ($('#wstore', bg)) { syncStore(); if (isNew) form.teacherId.onchange = syncStore; }
        $('.save', bg).onclick = function () {
          var d = formData(form); d.teacherId = form.teacherId.value; if (!isNew) d.shiftId = s.id;
          if (d.allDay === '1') { d.start = ''; d.end = ''; } delete d.allDay;
          if (kind !== '休み' && !d.store) { showMsg(bg, '店舗を選んでください', 'err'); return; }
          if (d.store === ANY) d.store = '';   // 指定なし（担当店舗のどこでも）。API は店舗なしを受け付ける
          busy($('.save', bg), true);
          api('shifts.save', d).then(function (r) {
            busy($('.save', bg), false);
            if (!r.ok) { showMsg(bg, r.error, 'err'); return; }
            toast(r.message); close(); if (onDone) onDone();
            if (r.outside && r.outside.length) openModal({ title: '枠の外に出た予約があります', body: '<div class="msg warn">次の予約は、先生の出勤時間の外になりました。予約は残っています。振替の連絡をお願いします（日時変更は予約の画面から）。</div>' + bookingTable(r.outside) });
          });
        };
      } });
  }

  // ---------- 予約 ----------
  function pageBookings() {
    var q = S.query, me = S.me, t0 = today();
    var from = /^\d{4}-\d{2}-\d{2}$/.test(q.from || '') ? q.from : t0, nextM = addMonths(t0.substring(0, 7), 1), to = /^\d{4}-\d{2}-\d{2}$/.test(q.to || '') ? q.to : nextM + '-' + p2(lastDay(nextM));
    var v = shell('<h2>予約 <span class="sub">一覧・追加・日時変更・キャンセル・期限後欠席・回数を戻す・休講</span></h2>' +
      '<div class="toolbar foldable"><input type="search" id="bq" class="keep" placeholder="生徒の氏名・フリガナ・生徒ID・予約ID" value="' + esc(q.q || '') + '" style="width:310px;max-width:100%">' + FOLD +
      '<label>期間</label><input type="date" id="from" value="' + from + '"> <span>〜</span> <input type="date" id="to" value="' + to + '">' +
      '<select id="teacher"><option value="">先生：すべて</option>' + opts(me.teachers, q.teacherId || '', function (t) { return t.name; }, function (t) { return t.id; }) + '</select>' +
      '<select id="store"><option value="">店舗：すべて</option>' + opts(me.stores.map(function (s) { return s.name; }), q.store || '') + '</select>' +
      '<select id="state"><option value="">状態：すべて</option>' + opts(me.lists.states, q.state === undefined ? '予約中' : q.state) + '</select>' +
      // 経路（2026-12-15）：生徒さんがご自分で入れた予約だけを見る、など。値は bookings.route のまま
      '<select id="froute"><option value="">経路：すべて</option>' + opts([['生徒', '生徒さんが予約'], ['運営', '運営が入力'], ['固定枠自動', '固定（自動）']], q.route || '', function (x) { return x[1]; }, function (x) { return x[0]; }) + '</select>' +
      '<label class="small"><input type="checkbox" id="fonline"> オンラインだけ</label>' +
      // 先生が決まっていない予約だけ（2026-12-20）：代講・未定のダミーの先生に入っている予約。URL は unassigned=1
      '<label class="small' + (q.unassigned === '1' ? ' keep' : '') + '"><input type="checkbox" id="funa"' + (q.unassigned === '1' ? ' checked' : '') + '> 先生が決まっていない予約だけ</label>' +
      (q.studentId ? '<span class="tag blue keep">生徒 ' + esc(q.studentId) + ' <a href="#bookings" style="margin-left:4px">×</a></span>' : '') +
      '<button type="button" class="btn sub" id="search">表示</button><span class="grow"></span><button type="button" class="btn sub" id="xlsx">Excel に出す</button><button type="button" class="btn keep" id="add">＋ 予約を追加</button></div>' +
      '<div id="bulkbar" class="row" style="display:none;margin-bottom:8px"><b><span id="selcount">0</span> 件を選択中</b><button type="button" class="btn small sub" id="bulk-cancel">まとめてキャンセル</button><button type="button" class="btn small sub" id="bulk-close">まとめて休講</button><span class="muted small">（キャンセルは期限を過ぎたものを外します。休講は期限を見ません）</span></div><div id="list" class="loading l-bk">読み込み中…</div>');
    var last = [], preselect = (q.select || '').split(',').filter(Boolean), loadSeq = 0, bqTimer = 0;
    var selected = function () { return $$('.sel:checked', $('#list')).map(function (c) { return c.value; }); };
    var syncBar = function () { var n = selected().length; $('#bulkbar').style.display = n ? '' : 'none'; $('#selcount').textContent = n; };
    var load = function () {
      var p = { from: $('#from').value, to: $('#to').value, teacherId: $('#teacher').value, store: $('#store').value, state: $('#state').value, studentId: q.studentId || '', online: $('#fonline').checked, q: $('#bq').value.trim(), route: $('#froute').value, unassigned: $('#funa').checked };
      var seq = ++loadSeq;
      api('bookings.list', p).then(function (r) {
        if (!v.isConnected || seq !== loadSeq) return;   // 検索の文字を打っている間に前の応答があとから届いても、描かない
        if (!r.ok) { $('#list').innerHTML = '<div class="msg err">' + esc(r.error) + '</div>'; return; }
        last = r.bookings;
        // スマホ幅：見出しの行がないので「全部選ぶ」を上に出し、行のボタンは「この予約を操作する」1 つ（予約の窓に全部のボタンがある）
        $('#list').innerHTML = (r.bookings.length ? '<label class="sp-only spall"><input type="checkbox" id="selall2"> 出ている予約を全部選ぶ（まとめて休講・まとめてキャンセル）</label>' : '') + bookingTable(r.bookings, { empty: '該当する予約はありません', select: true, actions: function (b) {
          return (bookingActs(b).length ? '<button type="button" class="btn sub sp-only bopen" data-id="' + esc(b.id) + '">この予約を操作する</button>' : '') + bookingActs(b).map(function (x) { return '<button type="button" class="btn small sub act" data-act="' + x[0] + '" data-id="' + esc(b.id) + '">' + x[1] + '</button>'; }).join('');
        } }) + '<div class="muted small" style="padding:6px">' + r.bookings.length + ' 件</div>';
        $$('.act', $('#list')).forEach(function (btn) { btn.onclick = function () { bookingAction(btn.dataset.act, r.bookings.find(function (b) { return b.id === btn.dataset.id; }), load); }; });
        $$('.bopen', $('#list')).forEach(function (btn) { btn.onclick = function () { bookingDialog(r.bookings.find(function (b) { return b.id === btn.dataset.id; }), load); }; });
        $$('.sel', $('#list')).forEach(function (c) { if (preselect.indexOf(c.value) >= 0) c.checked = true; c.onchange = syncBar; });
        preselect = [];
        ['#selall', '#selall2'].forEach(function (k) { var a = $(k); if (a) a.onchange = function () { $$('.sel', $('#list')).forEach(function (c) { c.checked = a.checked; }); syncBar(); }; });
        syncBar();
      });
    };
    var bulk = function (act) {
      var ids = selected(); if (!ids.length) return;
      var names = ids.map(function (id) { var b = last.find(function (x) { return x.id === id; }); return b ? b.id + '　' + fmtD(b.date) + ' ' + hm(b.start) + ' ' + b.studentName + '／' + b.teacherName : id; });
      var title = act === 'cancel' ? 'まとめてキャンセル' : 'まとめて休講';
      confirmBox(title, ids.length + ' 件を' + (act === 'cancel' ? 'キャンセルします（回数は戻ります。期限を過ぎているものは外します）' : '休講にします（回数は戻ります。生徒さんへの連絡は LINE でお願いします）') + '：\n\n' + names.join('\n'), title, true).then(function (yes) {
        if (!yes) return;
        api('bookings.bulk', { act: act, bookingIds: ids }).then(function (r) {
          if (!r.ok) { toast(r.error, 'err'); return; }
          openModal({ title: title + '：結果（' + r.message + '）', body: '<table class="tbl"><thead><tr><th>予約ID</th><th>結果</th></tr></thead><tbody>' + r.results.map(function (x) { return '<tr><td class="nowrap">' + esc(x.id) + '</td><td class="' + (x.ok ? 'state-予約中' : x.skipped ? 'state-休講' : 'state-期限後欠席') + '">' + (x.ok ? '済：' : x.skipped ? '外した：' : '失敗：') + esc(x.message) + '</td></tr>'; }).join('') + '</tbody></table>' });
          load();
        });
      });
    };
    $('#bulk-cancel').onclick = function () { bulk('cancel'); }; $('#bulk-close').onclick = function () { bulk('closeSchool'); };
    $('#xlsx').onclick = function () {
      var rows = last.map(function (b) { return [b.id, b.date, b.weekday, hm(b.start), hm(b.end), b.studentName, b.teacherName, b.store, b.course, b.state, b.route, b.attention.join('／'), b.memo, b.refundReason, b.operator]; });
      xlsx('ビヨンド_予約一覧_' + $('#from').value + '_' + $('#to').value + '.xlsx', [{ name: '予約一覧', rows: [['期間', $('#from').value + '〜' + $('#to').value, '出力日時', fmtNow()], [], ['予約ID', '日付', '曜日', '開始', '終了', '生徒', '先生', '店舗', 'コース', '状態', '経路', '注意', 'メモ', '回数戻し理由', '操作者']].concat(rows) }], '予約一覧', rows.length, $('#from').value + '〜' + $('#to').value);
    };
    $('#search').onclick = load; ['from', 'to', 'teacher', 'store', 'state', 'froute', 'fonline', 'funa'].forEach(function (id) { $('#' + id).onchange = load; });
    // 検索：打つのを止めて少ししたら探す（Enter でもすぐ）。日本語の変換中は待つ
    $('#bq').oninput = function (e) { if (e.isComposing) return; clearTimeout(bqTimer); bqTimer = setTimeout(load, 350); };
    $('#bq').addEventListener('compositionend', function () { clearTimeout(bqTimer); bqTimer = setTimeout(load, 350); });
    $('#bq').onkeydown = function (e) { if (e.key === 'Enter' && !e.isComposing) { clearTimeout(bqTimer); load(); } };
    $('#add').onclick = function () { bookingForm(null, load); };
    load();
  }
  /** 予約 1 件にできる操作（予約の一覧の行のボタンと、時間割の札の窓で同じもの）。先頭の 2 つ（先生を替える・時間を動かす。2026-12-20）は、窓では上の大きいボタンにする */
  var MEMO_MAX = 20;   // 予約のメモの長さ（API の MEMO_MAX と同じ）
  var BIG_ACTS = ['swapTeacher', 'shiftTime', 'setLength', 'setStore'];   // 2026-12-22：長さを変える、2027-01-02：教室を変える を足した
  function bookingActs(b) {
    var a = [];
    if (b.state === '予約中') a.push(['swapTeacher', '先生を替える'], ['shiftTime', '時間を動かす'], ['setLength', '長さを変える']);
    if (b.state === '予約中' && !b.online) a.push(['setStore', '教室を変える']);   // オンラインの予約には教室がない（2027-01-02）
    if (b.state === '予約中') a.push(['move', '日時変更'], ['cancel', 'キャンセル'], ['absent', '期限後欠席'], ['close', '休講'], ['online', b.online ? 'オンラインを外す' : 'オンラインにする'], ['memo', b.memo ? 'メモを直す' : 'メモ']);
    if (b.state === '期限後欠席') { if (!b.refundedAt) a.push(['refund', '回数を戻す']); a.push(['close', '休講']); }
    if ((b.attention || []).indexOf('同期待ち') >= 0) a.push(['requeue', '書き出し直す']);
    return a;
  }
  /**
   * 予約 1 件の窓（2026-12-14。時間割の札から開く。予約の一覧からは行の「メモ」で開く）。予約の一覧の行と同じボタンを並べ、押すと窓を閉じて、いつもの確認（bookingAction）へ進む
   * メモの欄（2026-12-24。docs/screen-admin.md 15章）だけは、この窓の中で保存する（予約中のときだけ。空で保存＝消す）
   */
  function bookingDialog(b, onDone) {
    var live = b.state === '予約中', acts = bookingActs(b).filter(function (x) { return x[0] !== 'memo'; }), big = acts.filter(function (x) { return BIG_ACTS.indexOf(x[0]) >= 0; });
    openModal({ title: '予約　' + b.id, size: 'narrow',
      body: (big.length ? '<div class="bigacts">' + big.map(function (x) { return '<button type="button" class="btn act" data-act="' + x[0] + '">' + x[1] + '</button>'; }).join('') + '</div>' : '') +
        '<div class="msg info">' + esc(describe(b)) + '</div><div>' + (b.kind ? '<span class="tag">' + esc(b.kind === 'そのつど' ? 'そのつどの予約' : b.kind) + '</span>' : '') + (b.online ? '<span class="tag blue">オンライン</span>' : '') + (isDummy(b.teacherName) ? '<span class="tag orange">先生が決まっていない</span>' : '') + lenTag(b) + tags(b.attention) + '</div>' +
        (live ? '<div class="field memofield"><label for="bmemo">メモ（先生のカレンダーの、お名前のうしろに出ます）</label><div class="row"><input type="text" id="bmemo" maxlength="' + MEMO_MAX + '" placeholder="例：1floor" value="' + esc(b.memo || '') + '"><button type="button" class="btn sub" id="bmemosave">メモを保存</button></div><div class="hint">' + MEMO_MAX + ' 字まで。空にして保存すると消えます。生徒さんの画面には出ません</div></div>'
          : b.memo ? '<div class="memofield"><span class="muted">メモ：</span>' + esc(b.memo) + '</div>' : ''),
      left: acts.filter(function (x) { return BIG_ACTS.indexOf(x[0]) < 0; }).map(function (x) { return '<button type="button" class="btn sub act" data-act="' + x[0] + '">' + x[1] + '</button>'; }).join(''),
      footer: '<a class="btn ghost close" href="#students?id=' + esc(b.studentId) + '">生徒を見る</a><button type="button" class="btn sub close">閉じる</button>',
      onOpen: function (bg, close) {
        $$('.act', bg).forEach(function (btn) { btn.onclick = function () { close(); bookingAction(btn.dataset.act, b, onDone); }; });
        if (!live) return;
        var save = $('#bmemosave', bg), input = $('#bmemo', bg);
        save.onclick = function () {
          if (save.disabled) return;
          busy(save, true);
          api('bookings.setMemo', { bookingId: b.id, memo: input.value }).then(function (r) {
            busy(save, false);
            if (!r.ok) { showMsg(bg, r.error, 'err'); return; }
            toast(r.message); close(); if (onDone) { onDone(); setTimeout(onDone, 4000); }
          });
        };
        input.onkeydown = function (e) { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); save.click(); } };
      } });
  }
  function describe(b) { return b.id +'　' + fmtD(b.date) + ' ' + hm(b.start) + '〜' + hm(b.end) + '\n' + b.studentName + ' さん／' + b.teacherName + '先生・' + b.store + '（' + b.course + '）\n状態：' + b.state; }
  function bookingAction(act, b, onDone) {
    // 書き出しは応答のあとに行われるので、数秒後にもう一度読み直して「同期待ち」の印を消す
    var done = function (r) { if (!r.ok) { toast(r.error, 'err'); return false; } toast(r.message); onDone(); setTimeout(onDone, 4000); return true; };
    if (act === 'move') { bookingForm(b, onDone); return; }
    if (act === 'swapTeacher') { swapTeacherDialog(b, onDone); return; }
    if (act === 'shiftTime') { shiftTimeDialog(b, onDone); return; }
    if (act === 'memo') { bookingDialog(b, onDone); return; }   // メモの欄は予約の窓の中（2026-12-24）
    if (act === 'setLength') { setLengthDialog(b, onDone); return; }
    if (act === 'setStore') { setStoreDialog(b, onDone); return; }
    if (act === 'requeue') { api('sync.requeue', { bookingId: b.id }).then(done); return; }
    // オンライン（2026-10-01）：生徒が LINE で入れた予約は印なしで入るので、ここで付ける。カレンダーの予定とリマインドに「オンライン」と出る
    if (act === 'online') { api('bookings.setOnline', { bookingId: b.id, online: !b.online }).then(done); return; }
    if (act === 'cancel') {
      cancelBox(b).then(function (opt) {
        if (!opt) return;
        // 回数を戻さない（2026-12-22）：チェックしたときだけ noRefund と理由を送る。チェックしなければ前と同じ（bookingId だけ）
        api('bookings.cancel', opt.noRefund ? { bookingId: b.id, noRefund: true, note: opt.note } : { bookingId: b.id }).then(function (r) {
          if (r.code === 'late') {
            confirmBox('変更期限を過ぎています', r.error + '\n\n「期限後欠席」にしますか？（回数は消化のままです）', '期限後欠席にする', true).then(function (y2) { if (y2) api('bookings.absent', { bookingId: b.id }).then(done); });
            return;
          }
          done(r);
        });
      });
    } else if (act === 'absent') {
      confirmBox('期限後欠席にする', describe(b) + '\n\n期限後欠席にします。回数は消化のままで、カレンダーの予定は残り、題名の頭に「cxl」（キャンセルの印）が付きます（先生が見て分かるように）。よろしいですか？', '期限後欠席にする', true).then(function (yes) { if (yes) api('bookings.absent', { bookingId: b.id }).then(done); });
    } else if (act === 'refund') {
      promptBox('回数を戻す（特例）', describe(b) + '\n\n回数を1回戻します。電車の遅延・天災などの特例のときだけ使います。', '理由（必須。例：電車遅延、台風）').then(function (reason) { if (reason === null) return; api('bookings.refund', { bookingId: b.id, reason: reason }).then(done); });
    } else if (act === 'close') {
      confirmBox('休講にする（学校都合）', describe(b) + '\n\n休講にします。回数は戻ります（すでに戻してある場合は動かしません）。カレンダーの予定は消えます。\n生徒さんへの連絡は LINE でお願いします。', '休講にする', true).then(function (yes) { if (yes) api('bookings.closeSchool', { bookingId: b.id }).then(done); });
    }
  }
  /**
   * キャンセルの確かめ（2026-12-22）。チェック「回数を戻さない」と、チェックしたときだけ出る理由の欄（必須）。
   * やめたら null、進めたら { noRefund, note }
   */
  function cancelBox(b) {
    return new Promise(function (resolve) {
      var answered = false, answer = function (v) { if (answered) return; answered = true; resolve(v); };
      openModal({ title: '予約をキャンセル', size: 'narrow', sticky: true,
        body: '<div style="white-space:pre-wrap">' + esc(describe(b) + '\n\nキャンセルします。よろしいですか？\n（変更期限を過ぎているときはキャンセルできず、「期限後欠席」を案内します）') + '</div>' +
          '<div id="cxcount" class="msg info" style="margin-top:8px">回数は1回戻ります。</div>' +
          '<div class="field" style="margin-top:8px"><label><input type="checkbox" id="norefund"> 回数を戻さない（ほかの予約に時間を足したとき など）</label></div>' +
          '<div class="field" id="nrbox" style="display:none"><label>理由（必須。例：1/9 と 1/16 に 30 分ずつ足したため）</label><input type="text" id="nrnote" maxlength="200"></div>',
        footer: '<button type="button" class="btn sub close">やめる</button><button type="button" class="btn danger ok">キャンセルする</button>',
        onOpen: function (bg, close) {
          var sync = function () { var on = $('#norefund', bg).checked; $('#nrbox', bg).style.display = on ? '' : 'none'; $('#cxcount', bg).textContent = on ? '回数は戻しません（使ったままです）。' : '回数は1回戻ります。'; if (on) $('#nrnote', bg).focus(); };
          $('#norefund', bg).onchange = sync;
          $('.ok', bg).onclick = function () {
            var on = $('#norefund', bg).checked, note = $('#nrnote', bg).value.trim();
            if (on && !note) { showMsg(bg, '「回数を戻さない」ときは、理由を入力してください', 'err'); return; }
            close(); answer({ noRefund: on, note: on ? note : '' });
          };
          $$('.close, .x', bg).forEach(function (x) { x.addEventListener('click', function () { answer(null); }); });
        } });
    });
  }
  /** 追加（b＝null）と日時変更（b＝元の予約） */
  function bookingForm(b, onDone) {
    var me = S.me, tAct = me.teachers.filter(function (t) { return t.active; });
    openModal({ title: b ? '予約の日時変更　' + b.id : '予約を追加', sticky: true,
      body: (b ? '<div class="msg info">' + esc(describe(b)) + '</div>' : '') + '<form class="form" id="bf">' +
        (b ? '' : '<div class="field full"><label>生徒（氏名・フリガナ・生徒ID で検索）</label><div class="row"><input type="text" id="sq" placeholder="検索して選ぶ" style="flex:1"><select name="studentId" id="sid" style="flex:2"><option value="">検索してください</option></select></div><div class="hint" id="sinfo"></div></div>') +
        '<div class="field"><label>先生</label><select name="teacherId" id="tid">' + opts(tAct, b ? b.teacherId : '', function (t) { return t.name; }, function (t) { return t.id; }, '選んでください') + '</select></div>' +
        '<div class="field"><label>日付</label><input type="date" name="date" id="date" value="' + esc(b ? b.date : today()) + '" min="' + today() + '"></div>' +
        '<div class="field"><label>開始時刻</label><select name="start" id="start">' + timeOptions(b ? hm(b.start) : '', me.stepMinutes, 540, 1380) + '</select><div class="hint">終了は' + (b ? '元の予約と同じ長さ' : '生徒のコースの時間') + 'で決まります</div></div>' +
        '<div class="field"><label>&nbsp;</label><button type="button" class="btn sub" id="avail">空き確認</button></div>' +
        '<div class="field full"><label for="bstore">教室</label><select name="store" id="bstore"></select><div class="hint" id="bstorehint"></div></div>' +
        '<div class="field full"><label><input type="checkbox" id="online"' + (b && b.online ? ' checked' : '') + '> オンライン（Teams）</label><div class="hint">店舗は生徒の店舗のまま。カレンダーの予定とリマインドに「オンライン」と出ます</div></div>' +
        (b ? '' : '<div class="field full"><label for="bfmemo">メモ（任意。先生のカレンダーの、お名前のうしろに出ます）</label><input type="text" name="memo" id="bfmemo" maxlength="' + MEMO_MAX + '" placeholder="例：1floor"><div class="hint">' + MEMO_MAX + ' 字まで。生徒さんの画面には出ません</div></div>') +
        '<div class="field full"><label>その日のその先生の出勤時間と予約</label><div class="avail" id="availBox"><span class="muted">先生と日付を選んで「空き確認」</span></div></div></form>' +
        '<div class="muted small">' + (b ? '運営の日時変更は変更期限を過ぎていてもできます。元の予約は「振替済」になり、回数は動きません。' : '運営の追加は、生徒の希望条件や受付の締切は見ません。出勤時間の中で、先生・生徒の予約と重ならず、回数が残っていれば入ります。生徒さんの店舗と先生のシフトの店舗が違っても入ります（校舎をまたぐ先生の分はここで。注意が出ます）。') + '</div>',
      footer: '<button type="button" class="btn sub close">やめる</button><button type="button" class="btn save">' + (b ? '変更する' : '追加する') + '</button>',
      onOpen: function (bg, close) {
        var form = $('#bf', bg);
        var avail = function () {
          var tid = $('#tid', bg).value, d = $('#date', bg).value; if (!tid || !d) return;
          $('#availBox', bg).innerHTML = '<span class="muted">確認中…</span>';
          api('bookings.availability', { teacherId: tid, date: d }).then(function (r) {
            if (!r.ok) { $('#availBox', bg).innerHTML = '<span class="muted">' + esc(r.error) + '</span>'; return; }
            $('#availBox', bg).innerHTML = '<b>出勤</b>：' + (r.slots.length ? r.slots.map(function (s) { return hm(s.start) + '〜' + hm(s.end) + '（' + esc(s.store || 'どこでも') + '）'; }).join('、') : '<span class="muted">出勤なし（臨時出勤をシフトに登録してから追加してください）</span>') +
              '<br><b>予約</b>：' + (r.bookings.length ? '<ul>' + r.bookings.map(function (x) { return '<li>' + hm(x.start) + '〜' + hm(x.end) + ' ' + esc(x.studentName) + (x.state === '期限後欠席' ? '（期限後欠席）' : '') + (b && x.id === b.id ? '（この予約）' : '') + '</li>'; }).join('') + '</ul>' : 'なし');
          });
        };
        // 教室（2027-01-02）：選べるのは、選んだ先生の担当店舗。オンラインのときは選べない
        var stores = function () {
          var sel = $('#bstore', bg), t = me.teachers.find(function (x) { return x.id === $('#tid', bg).value; }), on = $('#online', bg).checked, list = t ? t.stores || [] : [], cur = on || list.indexOf(sel.value) < 0 ? '' : sel.value;
          sel.innerHTML = opts(list, cur, null, null, 'おまかせ（出勤の教室・指定なしなら生徒さんの教室）'); sel.disabled = on;
          $('#bstorehint', bg).textContent = on ? 'オンラインのレッスンには教室がありません' : !t ? '先に先生を選ぶと、その先生の担当の教室が出ます' : b ? 'いまの教室は ' + b.store + ' です。引き継がれないので、教室が決まっているときは選んでください' : '生徒さんの店舗と違う教室で受けるときは、ここで選びます';
        };
        $('#avail', bg).onclick = avail; $('#tid', bg).onchange = function () { stores(); avail(); }; $('#date', bg).onchange = avail; $('#online', bg).onchange = stores; stores();
        if (b) avail();
        if (!b) {
          var timer = null;
          $('#sq', bg).oninput = function () {
            clearTimeout(timer); var q = $('#sq', bg).value.trim(); if (!q) return;
            timer = setTimeout(function () {
              api('students.list', { q: q }).then(function (r) {
                if (!r.ok) return;
                var list = r.students.filter(function (s) { return s.status !== '退会'; });
                $('#sid', bg).innerHTML = list.length ? opts(list, '', function (s) { return s.id + ' ' + s.family + ' ' + s.given + '（' + s.kana + '）' + (s.status === '休会' ? '【休会】' : '') + '　' + s.store + '・' + s.course + '・残り ' + s.remaining; }, function (s) { return s.id; }) : '<option value="">該当なし</option>';
              });
            }, 300);
          };
        }
        $('.save', bg).onclick = function () {
          var d = formData(form); if (b) d.bookingId = b.id; d.online = $('#online', bg).checked;
          busy($('.save', bg), true);
          // 出勤の外なら、臨時出勤を足してよいかを 1 回だけ聞いて入れ直す（2026-12-20）
          withExtend(b ? 'bookings.move' : 'bookings.add', d, function (r) { busy($('.save', bg), false); if (r.cancelled) return; if (!r.ok) { showMsg(bg, r.error, 'err'); return; } toast(r.message); close(); if (onDone) { onDone(); setTimeout(onDone, 4000); } });
        };
      } });
  }

  // ---------- 先生を替える・時間を動かす（2026-12-20。スマホで数回押すだけ。docs/screen-admin.md 13章） ----------
  /** 代講・未定のダミーの先生（名前が「代講」で終わる／「未定」で始まる。API の isDummyTeacher と同じ決まり） */
  function isDummy(name) { var s = String(name || '').trim(); return /代講$/.test(s) || /^未定/.test(s); }
  function partsText(parts) { return (parts || []).map(function (x) { return hm(x.start) + '〜' + hm(x.end); }).join('・'); }
  function extendText(x) { return x.teacherName + '先生の出勤に ' + partsText(x.parts) + ' を臨時出勤として足して入れます。' + (x.store ? '（' + x.store + '）' : ''); }
  /** 予約の追加・日時変更を送る。出勤の外（code 'outside' と extend）で断られたら、臨時出勤を足してよいかを 1 回だけ聞いて、extendShift でもう一度送る。やめたら { cancelled: true } */
  function withExtend(action, params, then) {
    api(action, params).then(function (r) {
      if (r && !r.ok && r.code === 'outside' && r.extend && !params.extendShift) {
        confirmBox('出勤の外です', '出勤の時間の外です。\n\n' + extendText(r.extend) + '\nよろしいですか？', '足して入れる').then(function (yes) {
          if (!yes) { then({ ok: false, cancelled: true }); return; }
          api(action, Object.assign({}, params, { extendShift: true })).then(then);
        });
        return;
      }
      then(r);
    });
  }
  /** 予約を 1〜2 行で（日・時間・生徒さん・今の先生） */
  function bookingLine(b) { return '<div class="mvhead"><b>' + fmtD(b.date) + ' ' + hm(b.start) + '〜' + hm(b.end) + '</b>　' + esc(b.studentName) + ' さん<br><span class="muted">今の先生：</span>' + esc(b.teacherName) + (b.online ? '　<span class="tag blue">オンライン</span>' : '') + '</div>'; }
  /** 送って済んだら、窓を閉じて読み直す（書き出しは応答のあとなので、数秒後にもう一度） */
  function moveDone(close, onDone) { return function (r) { if (r.cancelled) return; if (!r.ok) { toast(r.error, 'err'); return; } toast(r.message); close(); if (onDone) { onDone(); setTimeout(onDone, 4000); } }; }
  function swapTeacherDialog(b, onDone) {
    openModal({ title: '先生を替える', size: 'narrow', sticky: true,
      body: bookingLine(b) + '<div id="mvlist" class="loading">先生を調べています…</div>',
      footer: '<button type="button" class="btn sub close">閉じる</button>',
      onOpen: function (bg, close) {
        api('bookings.moveOptions', { bookingId: b.id }).then(function (r) {
          var box = $('#mvlist', bg); if (!box) return;
          box.className = '';
          if (!r.ok) { box.innerHTML = '<div class="msg err">' + esc(r.error) + '</div>'; return; }
          if (b.date < r.today) { box.innerHTML = '<div class="msg warn">過ぎた日の予約は、先生を替えられません。</div>'; return; }
          // 上に並べるのは「その日に出勤している本物の先生」だけ。その日に出勤のない先生と、代講・未定の先生は、たたんだ中に（選べる）。本番は先生が 41 人いて、半分が代講・未定のため
          var can = r.teachers.filter(function (t) { return t.status === 'ok' || t.status === 'outside'; }), ng = r.teachers.filter(function (t) { return t.status !== 'ok' && t.status !== 'outside'; });
          var good = can.filter(function (t) { return !t.dummy && !(t.status === 'outside' && t.dayOff); }), rest = can.filter(function (t) { return t.dummy || (t.status === 'outside' && t.dayOff); });
          var row = function (t) {
            return '<button type="button" class="pick" data-t="' + esc(t.teacherId) + '"><span class="pick-top"><b>' + esc(t.name) + '</b>' + (t.dummy ? '<span class="tag orange">代講・未定</span>' : '') +
              (t.status === 'ok' ? '<span class="badge ok">入れられます</span>' : '<span class="badge out">出勤の外</span>') + '</span><span class="pick-note">' + esc(t.note) + (t.storeNote ? '・' + esc(t.storeNote) : '') + (t.roomFull ? '・<b class="roomfull">教室いっぱい</b>' : '') + (t.tripOver ? '・<b class="roomfull">教室の移動が ' + t.tripOver + ' 回に</b>' : '') + '</span></button>';
          };
          box.innerHTML = (good.length ? '<div class="pick-list">' + good.map(row).join('') + '</div>' : '<div class="msg warn">この時間に入れられる先生がいません。「時間を動かす」で別の時間を探してください。</div>') +
            (rest.length ? '<details class="pick-ng"><summary>この日は出勤のない先生・代講・未定（' + rest.length + ' 人）</summary><div class="pick-list" style="margin-top:8px">' + rest.map(row).join('') + '</div></details>' : '') +
            (ng.length ? '<details class="pick-ng"><summary>入れられない先生（' + ng.length + ' 人）</summary><ul>' + ng.map(function (t) { return '<li><b>' + esc(t.name) + '</b>　<span class="muted">' + esc(t.note) + '</span></li>'; }).join('') + '</ul></details>' : '');
          $$('.pick', box).forEach(function (el) {
            el.onclick = function () {
              var t = r.teachers.find(function (x) { return x.teacherId === el.dataset.t; });
              var text = fmtD(b.date) + ' ' + hm(b.start) + '〜' + hm(b.end) + '　' + b.studentName + ' さん\n' + b.teacherName + ' → ' + t.name + ' 先生' +
                (t.status === 'outside' ? '\n\n' + t.name + ' 先生の出勤に ' + partsText(t.parts) + ' を臨時出勤として足して入れます。' : '') + (t.storeNote ? '\n（' + t.storeNote + '）' : '') + (t.roomFull ? '\n（教室いっぱい。入れると教室の数を超えます）' : '') + (t.tripOver ? '\n（' + t.name + ' 先生のこの日の教室の移動が ' + t.tripOver + ' 回になります。決まりより多くなります）' : '');
              confirmBox('先生を替える', text, '替える').then(function (yes) {
                if (!yes) return;
                withExtend('bookings.move', { bookingId: b.id, teacherId: t.teacherId, date: b.date, start: hm(b.start), online: !!b.online, extendShift: t.status === 'outside' }, moveDone(close, onDone));
              });
            };
          });
        });
      } });
  }
  function shiftTimeDialog(b, onDone) {
    var me = S.me, date = b.date < today() ? today() : b.date, seq = 0;
    openModal({ title: '時間を動かす', size: 'narrow', sticky: true,
      body: bookingLine(b) + '<div class="dayrow"><button type="button" class="btn sub" id="dprev">◀ 前の日</button><input type="date" id="dday" min="' + today() + '"><button type="button" class="btn sub" id="dnext">次の日 ▶</button></div>' +
        '<div id="dwork" class="dwork"></div><div id="dtimes" class="loading">調べています…</div>' +
        '<details class="pick-ng"><summary>ほかの時間に入れる</summary><div class="row" style="margin-top:8px"><select id="dother">' + timeOptions('', me.stepMinutes, 420, 1380) + '</select><button type="button" class="btn sub" id="dothergo">この時間に入れる</button></div>' +
        '<div class="muted small">出勤の外の時間も選べます（臨時出勤を足してよいかを聞きます）。</div></details>' +
        '<div class="small" style="margin-top:12px"><a href="#" id="dfull">先生も日にちもまとめて変える</a></div>',
      footer: '<button type="button" class="btn sub close">閉じる</button>',
      onOpen: function (bg, close) {
        var send = function (start) {
          var text = fmtD(b.date) + ' ' + hm(b.start) + '〜' + hm(b.end) + ' → ' + fmtD(date) + ' ' + hm(start) + '〜' + hm(start + b.end - b.start) + '\n' + b.studentName + ' さん／' + b.teacherName + ' 先生';
          confirmBox('時間を動かす', text, '動かす').then(function (yes) {
            if (!yes) return;
            withExtend('bookings.move', { bookingId: b.id, teacherId: b.teacherId, date: date, start: hm(start), online: !!b.online }, moveDone(close, onDone));
          });
        };
        var load = function () {
          var my = ++seq;
          $('#dday', bg).value = date; $('#dprev', bg).disabled = date <= today();
          $('#dtimes', bg).className = 'loading'; $('#dtimes', bg).innerHTML = '調べています…'; $('#dwork', bg).innerHTML = '';
          api('bookings.moveOptions', { bookingId: b.id, date: date }).then(function (r) {
            if (my !== seq || !bg.isConnected) return;   // 日を続けて変えたとき、前の応答があとから届いても描かない
            var box = $('#dtimes', bg); box.className = '';
            if (!r.ok) { box.innerHTML = '<div class="msg err">' + esc(r.error) + '</div>'; return; }
            $('#dwork', bg).innerHTML = esc(r.teacherName) + ' 先生の出勤　' + (r.slots.length ? '<b>' + r.slots.map(function (s) { return hm(s.start) + '〜' + hm(s.end) + '・' + esc(s.store || 'どこでも'); }).join('、') + '</b>'
              : '<b>' + (r.off ? 'この日はお休みです' + (r.offNote ? '（' + esc(r.offNote) + '）' : '') : 'この日は出勤がありません') + '</b>');
            box.innerHTML = r.times.length ? '<div class="times">' + r.times.map(function (m) { return '<button type="button" class="tbtn" data-m="' + m + '">' + hm(m) + ((r.fullTimes || []).indexOf(m) >= 0 ? '<br><span class="small roomfull">教室いっぱい</span>' : '') + ((r.tripTimes || []).indexOf(m) >= 0 ? '<br><span class="small roomfull">移動が多い</span>' : '') + '</button>'; }).join('') + '</div>'
              : '<div class="muted" style="padding:8px 0">この日に入れられる時間はありません。前の日・次の日を見るか、下の「ほかの時間に入れる」で。</div>';
            $$('.tbtn', box).forEach(function (el) { el.onclick = function () { send(Number(el.dataset.m)); }; });
          });
        };
        $('#dprev', bg).onclick = function () { if (date > today()) { date = addDays(date, -1); load(); } };
        $('#dnext', bg).onclick = function () { date = addDays(date, 1); load(); };
        $('#dday', bg).onchange = function () { var v = $('#dday', bg).value; if (/^\d{4}-\d{2}-\d{2}$/.test(v) && v >= today()) { date = v; load(); } };
        $('#dothergo', bg).onclick = function () { var m = toMin($('#dother', bg).value); if (m === null) { toast('時刻を選んでください', 'err'); return; } send(m); };
        $('#dfull', bg).onclick = function (e) { e.preventDefault(); close(); bookingForm(b, onDone); };
        load();
      } });
  }

  /**
   * 長さを変える（2026-12-22。screen-admin.md 14章）。30〜120 分・15 分きざみから選ぶ → 確かめ 1 回 → 保存。開始・先生・日は変えない。回数は動かない。
   * 断られたら理由を窓に出す。出勤の外は「先生を替える・時間を動かす」と同じく、足す時間を見せて確かめ 1 回（withExtend）
   */
  var LENGTHS = [30, 45, 60, 75, 90, 105, 120];
  function setLengthDialog(b, onDone) {
    var cur = b.minutes || (b.end - b.start);
    openModal({ title: '長さを変える', size: 'narrow', sticky: true,
      body: bookingLine(b) + '<div class="muted small" style="margin-bottom:8px">今の長さ：<b>' + cur + '分</b>（コース：' + esc(b.course) + '）。始まりの時刻・先生・日はそのままで、終わりの時刻だけ変わります。回数は変わりません。</div>' +
        '<div class="times">' + LENGTHS.map(function (m) { return '<button type="button" class="tbtn' + (m === cur ? ' cur' : '') + '" data-m="' + m + '"' + (m === cur ? ' disabled' : '') + '>' + m + '分' + (m === cur ? '<br><span class="small">今</span>' : '') + '</button>'; }).join('') + '</div>' +
        '<div class="muted small" style="margin-top:10px">ほかの予約の時間を足した分（例：1/23 の 60 分を、1/9 と 1/16 に 30 分ずつ）は、元の予約を「キャンセル」の「回数を戻さない」で取り消してください。</div>',
      footer: '<button type="button" class="btn sub close">閉じる</button>',
      onOpen: function (bg, close) {
        $$('.tbtn', bg).forEach(function (el) {
          el.onclick = function () {
            var m = Number(el.dataset.m);
            var text = fmtD(b.date) + ' ' + b.studentName + ' さん／' + b.teacherName + ' 先生\n' + hm(b.start) + '〜' + hm(b.end) + '（' + cur + '分） → ' + hm(b.start) + '〜' + hm(b.start + m) + '（' + m + '分）\n\n回数は変わりません。';
            confirmBox('長さを変える', text, '変える').then(function (yes) {
              if (!yes) return;
              withExtend('bookings.setLength', { bookingId: b.id, minutes: m }, function (r) {
                if (r.cancelled) return;
                if (!r.ok) { showMsg(bg, r.error, 'err'); return; }
                toast(r.message); close(); if (onDone) { onDone(); setTimeout(onDone, 4000); }
              });
            });
          };
        });
      } });
  }

  /**
   * 教室を変える（2027-01-02。screen-admin.md 20章）。先生の担当店舗から選ぶ → 確かめ 1 回 → 保存。日時・先生・回数は変わらない。
   * その時間の出勤がほかの教室に決まっている・移動時間が足りないときは、理由を窓に出す
   */
  function setStoreDialog(b, onDone) {
    var t = S.me.teachers.find(function (x) { return x.id === b.teacherId; }), list = ((t && t.stores) || []).slice();
    if (b.store && list.indexOf(b.store) < 0) list.unshift(b.store);
    openModal({ title: '教室を変える', size: 'narrow', sticky: true,
      body: bookingLine(b) + '<div class="muted small" style="margin-bottom:8px">今の教室：<b>' + esc(b.store) + '</b>。日時・先生・回数は変わりません。</div>' +
        '<div class="storepick">' + list.map(function (s) { return '<button type="button" class="tbtn' + (s === b.store ? ' cur' : '') + '" data-s="' + esc(s) + '"' + (s === b.store ? ' disabled' : '') + '>' + esc(s) + (s === b.store ? '　<span class="small">今</span>' : '') + '</button>'; }).join('') + '</div>' +
        '<div class="muted small" style="margin-top:10px">' + (list.length < 2 ? esc(b.teacherName) + ' 先生の担当の教室は、ここだけです。' : esc(b.teacherName) + ' 先生の担当の教室です。その時間の先生の出勤が「どこでも」か、選んだ教室のときに変えられます。') + '</div>',
      footer: '<button type="button" class="btn sub close">閉じる</button>',
      onOpen: function (bg, close) {
        $$('.tbtn', bg).forEach(function (el) {
          el.onclick = function () {
            var s = el.dataset.s;
            confirmBox('教室を変える', fmtD(b.date) + ' ' + hm(b.start) + '〜' + hm(b.end) + '\n' + b.studentName + ' さん／' + b.teacherName + ' 先生\n' + b.store + ' → ' + s, '変える').then(function (yes) {
              if (!yes) return;
              busy(el, true);
              api('bookings.setStore', { bookingId: b.id, store: s }).then(function (r) {
                busy(el, false);
                if (!r.ok) { showMsg(bg, r.error, 'err'); return; }
                toast(r.message); close(); if (onDone) { onDone(); setTimeout(onDone, 4000); }
              });
            });
          };
        });
      } });
  }

  // ---------- 時間割（2026-12-14 にん。段階 1：日の表示、段階 2：週・月の表示。見るだけ。docs/screen-admin.md 11章） ----------
  // 日の表示：下の ttCalc〜ttDay。週・月の表示：そのあとの ttRange〜ttMonth（API は timetable.range を 1 回だけ呼ぶ）
  // パソコン幅＝時間を縦・先生を横に並べた表（ttGrid）、スマホ幅＝先生 1 人を横 1 本の帯（ttBars）→ 押すとその先生の 1 日（ttDay）。両方を描いて CSS が幅で出し分ける
  var TT_PX = 1.2;   // 表の 1 分の高さ（px）。1 時間＝72px
  var TT_KIND = { '固定': 'k-fixed', 'そのつど': 'k-once', 'クラス': 'k-class' };
  function ttDur(min) { var h = Math.floor(min / 60), m = min % 60; return (h ? h + ' 時間' : '') + (m || !h ? (h ? ' ' : '') + m + ' 分' : ''); }
  /** 空き：出勤（on）の中で、先生の時間を押さえている予約（blocks）のない 30 分以上の時間。API（admin.mjs の ttFree）と同じ数え方 */
  function ttFree(on, bookings) {
    var busy = bookings.filter(function (b) { return b.blocks; }).sort(function (a, b) { return a.start - b.start; }), free = [];
    on.forEach(function (s) {
      var at = s.start;
      busy.forEach(function (b) { if (b.end <= at || b.start >= s.end) return; if (b.start - at >= 30) free.push({ start: at, end: b.start }); at = Math.max(at, b.end); });
      if (s.end - at >= 30) free.push({ start: at, end: s.end });
    });
    return free;
  }
  /** API の応答から、表示する時間の範囲（出勤と予約の最小〜最大を 1 時間に丸める。なければ 10:00〜21:00）と、先生ごとの空き（出勤の中で予約のない 30 分以上）・本数を出す */
  function ttCalc(r, c) {
    var lo = null, hi = null, cand = ttCandMerge(c);
    var teachers = r.teachers.map(function (t) {
      var on = t.slots.filter(function (s) { return s.here; }), other = t.slots.filter(function (s) { return !s.here; });
      t.slots.concat(t.bookings).forEach(function (x) { if (lo === null || x.start < lo) lo = x.start; if (hi === null || x.end > hi) hi = x.end; });
      var free = ttFree(on, t.bookings);
      var live = t.bookings.filter(function (b) { return b.state === '予約中'; });
      return { id: t.id, name: t.name, active: t.active, off: t.off, offNote: t.offNote || '', on: on, other: other, bookings: t.bookings, free: free, count: live.length, absent: t.bookings.length - live.length, cand: cand ? (cand.by[t.id] || []) : null,
        first: t.bookings.length ? Math.min.apply(null, t.bookings.map(function (b) { return b.start; })) : null, last: t.bookings.length ? Math.max.apply(null, t.bookings.map(function (b) { return b.end; })) : null };
    });
    if (lo === null) { lo = 600; hi = 1260; }
    return { date: r.date, store: r.store || '', from: Math.floor(lo / 60) * 60, to: Math.ceil(hi / 60) * 60, teachers: teachers, cand: cand };
  }
  // ----- いま出る候補（2026-12-14 にん。API timetable.candidates。日の表示にだけ重ねる。docs/screen-admin.md 11.7） -----
  var TT_CAND = { s: '生徒さんの画面に出ます', m: '出してよい時刻ですが、上限に入らず画面に出ません', g: '虫食いの決まりで出しません' };
  /** more（白い札）の言葉：件数の上限の外か、画面に出す刻み（2026-12-16。logic-teian.md 12.1）の間か。どちらも効いていれば両方。short＝一覧の見出し用 */
  function ttMoreText(c, short) {
    var a = [];
    if (c.limit) a.push(short ? '上限の外' : '上限（時間帯ごとに ' + c.limit + ' 件）の外');
    if (c.showStep) a.push(c.showStep + ' 分刻みの間' + (short ? '' : 'の時刻'));
    return (a.join('・') || '上限の外') + (short ? '' : '（画面に出ません）');
  }
  /** 候補の応答を、先生ごとの [{ start, k }]（k＝s 出る／m 上限の外／g 虫食い。開始順）にまとめる。店舗を絞っていないときは店舗ごとの結果を重ね、同じ時刻は「出る」を優先 */
  function ttCandMerge(c) {
    if (!c) return null;
    var rank = { g: 1, m: 2, s: 3 }, by = {}, notes = [], line = [];
    c.stores.forEach(function (st) {
      if (st.note && notes.indexOf(st.note) < 0) notes.push(st.note);
      st.lineBands.forEach(function (b) { if (line.indexOf(b) < 0) line.push(b); });
      Object.keys(st.teachers).forEach(function (id) {
        var t = st.teachers[id], m = by[id] = by[id] || {};
        [['gaps', 'g'], ['more', 'm'], ['shown', 's']].forEach(function (x) { t[x[0]].forEach(function (v) { if (!m[v] || rank[x[1]] > rank[m[v]]) m[v] = x[1]; }); });
      });
    });
    Object.keys(by).forEach(function (id) { var m = by[id]; by[id] = Object.keys(m).map(Number).sort(function (a, b) { return a - b; }).map(function (v) { return { start: v, k: m[v] }; }); });
    return { course: c.course, minutes: c.minutes, limit: c.limit, noGaps: c.noGaps, showStep: c.showStep || 0, bands: c.bands, by: by, notes: notes, line: c.bands.map(function (b) { return b.name; }).filter(function (n) { return line.indexOf(n) >= 0; }) };
  }
  function ttCandTip(m, x) { return hm(x.start) + '〜' + hm(x.start + m.cand.minutes) + '　' + (x.k === 'm' ? ttMoreText(m.cand) : TT_CAND[x.k]); }
  /** 表の上の説明：だれの見え方か、受付前・締切後の注記、画面から予約できない時間帯 */
  function ttCandNote(m) {
    var c = m.cand; if (!c) return '';
    return '<div class="tt-candnote"><b>候補：' + esc(c.course) + '</b> の方がこの日を選んだときに、生徒さんの画面に出る開始時刻です（' + esc(m.store || 'それぞれの店舗の生徒さん') + '。残り回数など、その方の事情は入りません）' +
      c.notes.map(function (n) { return '<div class="warn">' + esc(n) + '</div>'; }).join('') +
      (c.line.length ? '<div>この日、画面から予約できない時間帯：<b>' + esc(c.line.join('・')) + '</b>（LINE のメッセージで受付）</div>' : '') + '</div>';
  }
  function ttSum(t) { return t.off ? 'お休み' + (t.bookings.length ? '・予約 ' + t.bookings.length + ' 本' : '') : t.count + ' 本・空き ' + t.free.length + (t.absent ? '・欠席 ' + t.absent : ''); }
  function ttMarks(b) { return (b.online ? '<span class="tt-mk on">オンライン</span>' : '') + (b.state === '期限後欠席' ? '<span class="tt-mk ab">欠席</span>' : '') + (b.lengthChanged ? '<span class="tt-mk len">' + (b.end - b.start) + '分</span>' : ''); }   // len：長さを変えた予約（2026-12-22）
  function ttCls(b) { return (TT_KIND[b.kind] || 'k-once') + (b.state === '期限後欠席' ? ' absent' : '') + (isDummy(b.teacherName) ? ' dummy' : ''); }   // dummy：代講・未定の先生の予約（日の表示だけ。週・月の応答には先生の名前が札にない）
  function ttTip(b) { return hm(b.start) + '〜' + hm(b.end) + '　' + b.label + '（' + b.course + '）／' + b.store + '　' + (b.kind === 'そのつど' ? 'そのつどの予約' : b.kind) + (b.online ? '・オンライン' : '') + (b.state === '期限後欠席' ? '・期限後欠席' : '') + (b.memo ? '・メモ：' + b.memo : ''); }
  function ttMemo(b) { return b.memo ? ' <span class="tt-memo">' + esc(b.memo) + '</span>' : ''; }   // 予約のメモ（2026-12-24）：お名前のうしろに小さく
  /** パソコン幅：列＝先生、行＝時間。出勤の外は灰色、出勤の中の空きは点線の枠、予約は開始と長さに応じた位置・高さの札 */
  function ttGrid(m) {
    var y = function (min) { return Math.round((min - m.from) * TT_PX); };
    var box = function (cls, a, b, inner) { return '<div class="' + cls + '" style="top:' + y(a) + 'px;height:' + (y(b) - y(a)) + 'px">' + (inner || '') + '</div>'; };
    var hours = []; for (var h = m.from; h < m.to; h += 60) hours.push(h);
    var head = '<div class="tt-corner"></div>' + m.teachers.map(function (t) { return '<div class="tt-th' + (t.off ? ' off' : '') + '"><b>' + esc(t.name) + '</b>' + (t.active ? '' : ' <span class="tag">無効</span>') + '<span class="tt-sum">' + esc(ttSum(t)) + '</span></div>'; }).join('');
    var bands = m.cand ? m.cand.bands.filter(function (b) { return b.start > m.from && b.start < m.to; }) : [];
    var times = '<div class="tt-times" style="height:' + y(m.to) + 'px">' + hours.map(function (h) { return '<span style="top:' + y(h) + 'px">' + hm(h) + '</span>'; }).join('') +
      bands.map(function (b) { return '<em style="top:' + y(b.start) + 'px">' + esc(b.name) + '</em>'; }).join('') + '</div>';
    var cols = m.teachers.map(function (t) {
      return '<div class="tt-col' + (t.off ? ' off' : '') + '" style="height:' + y(m.to) + 'px">' +
        t.on.map(function (s) { return box('tt-on', s.start, s.end); }).join('') + t.other.map(function (s) { return box('tt-other', s.start, s.end, '<span>' + esc(s.store) + '</span>'); }).join('') + '<div class="tt-lines"></div>' +
        (t.off ? '<div class="tt-offlabel" title="' + esc(t.offNote) + '">お休み</div>' : '') +
        t.free.map(function (f) { return box('tt-free', f.start, f.end, '空き ' + hm(f.start) + '〜' + hm(f.end)); }).join('') +
        bands.map(function (b) { return '<div class="tt-bandline" style="top:' + y(b.start) + 'px"></div>'; }).join('') +
        (t.cand || []).map(function (x) { return '<span class="tt-cd ' + x.k + '" style="top:' + (y(x.start) + 1) + 'px" title="' + esc(ttCandTip(m, x)) + '">' + hm(x.start) + '</span>'; }).join('') +
        t.bookings.map(function (b) {
          return '<button type="button" class="tt-bk tt-open ' + ttCls(b) + (b.blocks ? '' : ' half') + '" data-id="' + esc(b.id) + '" style="top:' + y(b.start) + 'px;height:' + (y(b.end) - y(b.start) - 1) + 'px" title="' + esc(ttTip(b)) + '">' +
            '<span class="tt-t">' + hm(b.start) + '〜' + hm(b.end) + ttMarks(b) + '</span><b>' + esc(b.label) + ttMemo(b) + '</b><span class="tt-c">' + esc(b.course) + '／' + esc(b.store) + '</span></button>';
        }).join('') + '</div>';
    }).join('');
    return '<div class="tt-wrap"><div class="tt" style="--tt-n:' + m.teachers.length + ';--tt-hour:' + (60 * TT_PX) + 'px">' + head + times + cols + '</div></div>';
  }
  /** スマホ幅：先生を縦に並べ、1 人を横 1 本の帯に（表示範囲を 0〜100%。予約＝色つきの区間、出勤の外＝灰色、空き＝白）。上に時刻の目盛り。行を押すとその先生の 1 日へ */
  function ttBars(m) {
    var span = m.to - m.from, pc = function (min) { return (min / span * 100).toFixed(2) + '%'; };
    var seg = function (cls, a, b) { return '<i class="' + cls + '" style="left:' + pc(a - m.from) + ';width:' + pc(b - a) + '"></i>'; };
    var step = span > 720 ? 120 : 60, ticks = '';
    for (var h = m.from; h <= m.to; h += step) ticks += '<span style="left:' + pc(h - m.from) + '">' + (h / 60) + '</span>';
    return '<div class="ttm" style="--ttm-step:' + pc(60) + '"><div class="ttm-scale">' + ticks + '</div>' + m.teachers.map(function (t) {
      return '<button type="button" class="ttm-row' + (t.off ? ' off' : '') + '" data-t="' + esc(t.id) + '"><span class="ttm-top"><b>' + esc(t.name) + (t.active ? '' : '（無効）') + '</b><span class="tt-sum">' + esc(ttSum(t)) + '</span></span>' +
        '<span class="ttm-bar">' + t.on.map(function (s) { return seg('on', s.start, s.end); }).join('') + t.other.map(function (s) { return seg('other', s.start, s.end); }).join('') +
        t.bookings.map(function (b) { return seg('bk ' + ttCls(b), b.start, b.end); }).join('') + (t.off && !t.bookings.length ? '<em>お休み</em>' : '') + '</span>' +
        (m.cand ? ttBarCand(m, t) : '') + '</button>';
    }).join('') + '</div>';
  }
  /** スマホ幅の帯の下：候補の時刻を時間帯ごとに 1 行の札で（黒＝画面に出る、白＝画面に出ない時刻＝上限の外か、画面に出す刻みの間）。虫食いで出さない時刻は数だけ。時刻は押した先の 1 日で見られる */
  function ttBarCand(m, t) {
    var cd = t.cand || [], seen = cd.filter(function (x) { return x.k !== 'g'; });
    var gaps = function (l) { var n = l.filter(function (x) { return x.k === 'g'; }).length; return n ? '<small>出さない ' + n + ' 件</small>' : ''; };
    if (!seen.length) return '<span class="ttm-cl"><span class="ttm-cb none">候補なし' + (cd.length ? '（虫食いで出さない ' + cd.length + ' 件）' : '') + '</span></span>';
    return '<span class="ttm-cl">' + m.cand.bands.map(function (b) {
      var l = cd.filter(function (x) { return x.start >= b.start && x.start < b.end; });
      if (!l.length) return '';
      return '<span class="ttm-cb"><em>' + esc(b.name) + '</em>' + l.filter(function (x) { return x.k !== 'g'; }).map(function (x) { return '<i class="' + x.k + '" title="' + esc(ttCandTip(m, x)) + '">' + hm(x.start) + '</i>'; }).join('') + gaps(l) + '</span>';
    }).join('') + '</span>';
  }
  /** 先生 1 人の 1 日：1 行目に出勤と「最初から最後まで」、その下に予約と空きを時間順の札で */
  function ttDay(m, t) {
    var back = '<button type="button" class="btn sub small" id="ttback">‹ 先生の一覧へ</button>';
    if (!t) return '<div class="ttd-head">' + back + '</div><div class="card muted">この日は、この先生の出勤も予約もありません</div>';
    var on = t.off ? 'お休み' + (t.offNote ? '（' + t.offNote + '）' : '') : t.on.length ? '出勤 ' + t.on.map(function (s) { return hm(s.start) + '〜' + hm(s.end) + (m.store ? '' : '（' + (s.store || 'どこでも') + '）'); }).join('、') : '出勤なし';
    var other = t.other.length ? '・ほかの店舗 ' + t.other.map(function (s) { return hm(s.start) + '〜' + hm(s.end) + '（' + s.store + '）'; }).join('、') : '';
    var items = t.bookings.map(function (b) { return { start: b.start, b: b }; }).concat(t.free.map(function (f) { return { start: f.start, f: f }; })).sort(function (a, b) { return a.start - b.start; });
    return '<div class="ttd-head">' + back + '<b>' + esc(t.name) + '先生</b><span class="tt-sum">' + esc(ttSum(t)) + '</span></div>' +
      '<div class="ttd-info">' + esc(on + other + (t.first !== null ? '・最初から最後まで ' + ttDur(t.last - t.first) : '')) + '</div><div class="ttd">' +
      (items.length ? items.map(function (x) {
        if (x.f) {
          var cd = (t.cand || []).filter(function (c) { return c.start >= x.f.start && c.start < x.f.end; });
          var row = function (k, label) { var l = cd.filter(function (c) { return c.k === k; }); return l.length ? '<span class="ttd-cd ' + k + '"><em>' + label + '</em>' + l.map(function (c) { return hm(c.start); }).join('・') + '</span>' : ''; };
          return '<div class="ttd-it free"><span class="ttd-time">' + hm(x.f.start) + '〜' + hm(x.f.end) + '</span><span class="ttd-main">空き' +
            (m.cand ? (cd.length ? row('s', '画面に出る') + row('m', ttMoreText(m.cand, true)) + row('g', '虫食いで出さない') : '<span class="ttd-cd g"><em>候補なし</em></span>') : '') + '</span></div>';
        }
        var b = x.b;
        return '<button type="button" class="ttd-it tt-open ' + ttCls(b) + '" data-id="' + esc(b.id) + '"><span class="ttd-time">' + hm(b.start) + '〜' + hm(b.end) + '</span><span class="ttd-main"><b>' + esc(b.label) + ttMemo(b) + '</b><span class="tt-c">' + esc(b.course) + '／' + esc(b.store) + '</span></span>' +
          '<span class="ttd-kind">' + esc(b.kind) + ttMarks(b) + '</span></button>';
      }).join('') : '<div class="card muted">予約も空きもありません</div>') + '</div>';
  }
  function ttLegend(m) {
    return '<div class="legend tt-legend"><span><i class="k-fixed"></i>固定</span><span><i class="k-once"></i>そのつどの予約</span><span><i class="k-class"></i>クラス</span><span><i class="lg-free"></i>空き（30 分以上）</span><span><i class="lg-off"></i>出勤なし・お休み</span>' +
      (m.store ? '<span><i class="lg-other"></i>ほかの店舗で出勤</span>' : '') + '<span><span class="tt-mk ab">欠席</span> 期限後欠席</span>' +
      (m.cand ? '<span><span class="tt-cd lg s">13:00</span> 候補：画面に出る</span>' + (m.cand.limit || m.cand.showStep ? '<span><span class="tt-cd lg m">13:15</span> ' + esc(ttMoreText(m.cand)) + '</span>' : '') + (m.cand.noGaps ? '<span><span class="tt-cd lg g">13:00</span> 虫食いで出さない</span>' : '') : '') + '</div>';
  }
  // ----- 週・月の表示（2026-12-14 段階 2。API は timetable.range を 1 回。見るだけ） -----
  var TT_VIEWS = [['month', '月'], ['week', '週'], ['day', '日']];
  /** その日を含む週の月曜（週は月曜はじまり。この画面の曜日の並び WD と同じ） */
  function ttMonday(ymd) { return addDays(ymd, -WD.indexOf(wdOf(ymd))); }
  /** 読む期間：週＝月曜〜日曜、月＝1 日を含む週の月曜〜末日を含む週の日曜（4〜6 週。最大 42 日） */
  function ttSpan(view, date) {
    if (view === 'week') { var mon = ttMonday(date); return { from: mon, to: addDays(mon, 6) }; }
    var ym = date.substring(0, 7);
    return { from: ttMonday(ym + '-01'), to: addDays(ttMonday(ym + '-' + p2(lastDay(ym))), 6) };
  }
  /** 「前・次」で動かす先：月＝前後の月の同じ日（その月にない日は末日）、週＝7 日、日＝1 日 */
  function ttMove(view, date, n) {
    if (view === 'week') return addDays(date, 7 * n);
    if (view !== 'month') return addDays(date, n);
    var ym = addMonths(date.substring(0, 7), n);
    return ym + '-' + p2(Math.min(+date.substring(8), lastDay(ym)));
  }
  function ttDates(from, to) { var out = []; for (var d = from; d <= to; d = addDays(d, 1)) out.push(d); return out; }
  function ttWdCls(d) { var w = wdOf(d); return w === '土' ? ' sat' : w === '日' ? ' sun' : ''; }
  /** timetable.range の応答から、先生×日のマス（出勤・ほかの店舗での出勤・予約・空き・本数）と、帯に使う時間の範囲（期間の中のいちばん早い開始〜いちばん遅い終了を 1 時間に丸める。なければ 10:00〜21:00）を出す */
  function ttRange(r) {
    var lo = null, hi = null, dayOf = {};
    r.days.forEach(function (d) { dayOf[d.date] = d; });
    var teachers = r.teachers.map(function (t) {
      var days = {}, count = 0;
      Object.keys(t.days || {}).forEach(function (d) {   // 日ごとの数だけを頼んだとき（summaryOnly）は days がない
        var x = t.days[d], on = x.slots.filter(function (s) { return s.here; }), other = x.slots.filter(function (s) { return !s.here; });
        x.slots.concat(x.bookings).forEach(function (s) { if (lo === null || s.start < lo) lo = s.start; if (hi === null || s.end > hi) hi = s.end; });
        var live = x.bookings.filter(function (b) { return b.state === '予約中'; });
        days[d] = { off: x.off, offNote: x.offNote || '', on: on, other: other, bookings: x.bookings, free: ttFree(on, x.bookings), count: live.length, absent: x.bookings.length - live.length };
        count += live.length;
      });
      return { id: t.id, name: t.name, active: t.active, days: days, count: count };
    });
    if (lo === null) { lo = 600; hi = 1260; }
    return { from: r.from, to: r.to, today: r.today, store: r.store || '', lo: Math.floor(lo / 60) * 60, hi: Math.ceil(hi / 60) * 60, days: r.days, dayOf: dayOf, teachers: teachers };
  }
  /** 込み具合の段階（月のマスの色）：その日の出勤の分のうち、予約で埋まっている割合。0＝出勤なし、1＝25% 未満、2＝50% 未満、3＝75% 未満、4＝75% 以上 */
  function ttLevel(d) { if (!d || !d.workMin) return 0; var r = d.busyMin / d.workMin; return r < 0.25 ? 1 : r < 0.5 ? 2 : r < 0.75 ? 3 : 4; }
  function ttDaySum(d) { return d ? d.count + ' 本' + (d.working ? '・空き ' + d.free + ' 人' : '') : ''; }
  function ttTipR(b) { return hm(b.start) + '〜' + hm(b.end) + (b.label ? '　' + b.label : '') + '　' + (b.kind === 'そのつど' ? 'そのつどの予約' : b.kind) + '／' + b.store + (b.online ? '・オンライン' : '') + (b.state === '期限後欠席' ? '・期限後欠席' : ''); }
  /** 小さな帯（日の表示のスマホの帯 ttBars と同じ描き方：m.lo〜m.hi を 0〜100%。出勤＝白、予約＝色、出勤の外＝灰色）。c＝先生×日のマス（その日に出ない先生は undefined＝全部灰色）。tips＝予約にふきだし */
  function ttMini(m, c, cls, tips) {
    var span = m.hi - m.lo, pc = function (min) { return (min / span * 100).toFixed(2) + '%'; };
    var seg = function (k, a, b, tip) { return '<i class="' + k + '" style="left:' + pc(a - m.lo) + ';width:' + pc(b - a) + '"' + (tip ? ' title="' + esc(tip) + '"' : '') + '></i>'; };
    if (!c) return '<span class="ttm-bar ' + cls + '"></span>';
    return '<span class="ttm-bar ' + cls + '">' + c.on.map(function (s) { return seg('on', s.start, s.end); }).join('') + c.other.map(function (s) { return seg('other', s.start, s.end); }).join('') +
      c.bookings.map(function (b) { return seg('bk ' + ttCls(b), b.start, b.end, tips ? ttTipR(b) : ''); }).join('') + (c.off && !c.bookings.length ? '<em>' + (cls ? '休' : 'お休み') + '</em>' : '') + '</span>';
  }
  /** 週・パソコン幅：先生を縦・月〜日を横。マス＝小さな帯と「○ 本・空き ○」。マスと日付の見出しを押すとその日の「日」の表示へ、先生の名前を押すとその先生だけの週へ */
  function ttWeekGrid(m, dates) {
    var head = '<div class="ttw-corner">先生</div>' + dates.map(function (d) {
      return '<button type="button" class="ttw-dh tt-goday' + ttWdCls(d) + (d === m.today ? ' today' : '') + '" data-d="' + d + '"><b>' + fmtD(d) + '</b><span class="tt-sum">' + esc(ttDaySum(m.dayOf[d])) + '</span></button>';
    }).join('');
    var rows = m.teachers.map(function (t) {
      return '<button type="button" class="ttw-th tt-pick" data-t="' + esc(t.id) + '" title="この先生だけを見る"><b>' + esc(t.name) + (t.active ? '' : '（無効）') + '</b><span class="tt-sum">この週 ' + t.count + ' 本</span></button>' +
        dates.map(function (d) {
          var c = t.days[d];
          return '<button type="button" class="ttw-cell tt-goday' + (c && !c.off ? '' : ' off') + (d === m.today ? ' today' : '') + '" data-d="' + d + '"' + (c && c.offNote ? ' title="' + esc(c.offNote) + '"' : '') + '>' + ttMini(m, c, 'mini') + '<span class="tt-sum">' + esc(c ? ttSum(c) : '') + '</span></button>';
        }).join('');
    }).join('');
    return '<div class="ttw-wrap"><div class="ttw">' + head + rows + '</div></div>';
  }
  /** 週・スマホ幅（先生を選んでいないとき）：先生ごとに、7 日分の小さな帯を 1 行で。行を押すとその先生だけの週へ、上の日付を押すとその日の「日」の表示へ */
  function ttWeekList(m, dates) {
    return '<div class="ttwl"><div class="ttwl-head">' + dates.map(function (d) {
      return '<button type="button" class="tt-goday' + ttWdCls(d) + (d === m.today ? ' today' : '') + '" data-d="' + d + '">' + wdOf(d) + '<b>' + (+d.substring(8)) + '</b></button>';
    }).join('') + '</div>' + m.teachers.map(function (t) {
      return '<button type="button" class="ttm-row tt-pick" data-t="' + esc(t.id) + '"><span class="ttm-top"><b>' + esc(t.name) + (t.active ? '' : '（無効）') + '</b><span class="tt-sum">この週 ' + t.count + ' 本</span></span>' +
        '<span class="ttwl-bars">' + dates.map(function (d) { return ttMini(m, t.days[d], 'mini'); }).join('') + '</span></button>';
    }).join('') + '</div>';
  }
  /** 週・先生 1 人（パソコン幅もスマホ幅も同じ形）：7 日を縦に並べ、1 日を横 1 本の帯＋本数。行を押すと、その日のこの先生の 1 日へ */
  function ttWeekOne(m, dates, t) {
    var span = m.hi - m.lo, pc = function (min) { return (min / span * 100).toFixed(2) + '%'; }, step = span > 720 ? 120 : 60, ticks = '';
    for (var h = m.lo; h <= m.hi; h += step) ticks += '<span style="left:' + pc(h - m.lo) + '">' + (h / 60) + '</span>';
    return '<div class="ttd-head"><button type="button" class="btn sub small" id="ttback">‹ 先生の一覧へ</button><b>' + esc(t.name) + '先生</b><span class="tt-sum">この週 ' + t.count + ' 本</span></div>' +
      '<div class="ttm ttw1" style="--ttm-step:' + pc(60) + '"><div class="ttm-scale">' + ticks + '</div>' + dates.map(function (d) {
        var c = t.days[d];
        return '<button type="button" class="ttm-row tt-goday' + (c && !c.off ? '' : ' off') + (d === m.today ? ' today' : '') + '" data-d="' + d + '"><span class="ttm-top"><b class="' + ttWdCls(d).trim() + '">' + fmtD(d) + '</b><span class="tt-sum">' + esc(c ? ttSum(c) : '出勤なし') + '</span></span>' + ttMini(m, c, '', true) + '</button>';
      }).join('') + '</div>';
  }
  /**
   * 月：月曜はじまりのカレンダー。マスを押すとその日の「日」の表示へ
   * - 先生を絞らないとき：日付・予約の本数（パソコン幅は 固定／そのつど／クラスの内訳と「空きのある先生 ○ 人」も）と、込み具合の色（ttLevel。出勤 0 の日は灰色）。スマホ幅は日付・本数・色だけ
   * - 先生 1 人（one）：その先生のその日の予約の開始時刻を小さく並べる（パソコン幅 8 つ・スマホ幅 3 つまで。多ければ「ほか n」）。色はその先生の込み具合
   */
  function ttMonth(m, dates, ym, one) {
    var head = WD.map(function (w) { return '<div class="ttc-wd' + (w === '土' ? ' sat' : w === '日' ? ' sun' : '') + '">' + w + '</div>'; }).join('');
    var cells = dates.map(function (d) {
      var s = m.dayOf[d] || {}, inm = d.substring(0, 7) === ym, inner = '', tip = fmtD(d) + '　';
      if (one) {
        var c = one.days[d], bs = c ? c.bookings : [];
        inner = (c && c.off ? '<span class="ttc-off">お休み</span>' : '') + (bs.length ? '<span class="ttc-times">' + bs.slice(0, 8).map(function (b, i) {
          return '<i class="' + ttCls(b) + (i >= 3 ? ' x3' : '') + '" title="' + esc(ttTipR(b)) + '">' + hm(b.start).replace(/^0/, '') + '</i>';
        }).join('') + (bs.length > 8 ? '<em class="ttc-pc">ほか ' + (bs.length - 8) + '</em>' : '') + (bs.length > 3 ? '<em class="ttc-sp">ほか ' + (bs.length - 3) + '</em>' : '') + '</span>' : '');
        tip += c ? ttSum(c) : '出勤なし';
      } else {
        if (s.count || s.working) inner = '<span class="ttc-n"><span class="ttc-pc">予約 </span><b>' + (s.count || 0) + '</b><span class="ttc-pc"> 本</span></span>' +
          '<span class="ttc-k ttc-pc">' + [['k-fixed', s.fixed], ['k-once', s.once], ['k-class', s.klass]].map(function (k) { return k[1] ? '<i class="' + k[0] + '">' + k[1] + '</i>' : ''; }).join('') + '</span>' +
          (s.working ? '<span class="ttc-f ttc-pc">空きのある先生 ' + s.free + ' 人</span>' : '');
        tip += s.working || s.count ? '予約 ' + (s.count || 0) + ' 本（固定 ' + (s.fixed || 0) + '・そのつど ' + (s.once || 0) + '・クラス ' + (s.klass || 0) + '）' + (s.absent ? '・期限後欠席 ' + s.absent : '') + '・出勤の先生 ' + (s.working || 0) + ' 人・空きのある先生 ' + (s.free || 0) + ' 人' : '出勤なし';
      }
      return '<button type="button" class="ttc-day tt-goday lv' + ttLevel(s) + (inm ? '' : ' out') + (d === m.today ? ' today' : '') + ttWdCls(d) + '" data-d="' + d + '" title="' + esc(tip) + '"><b class="ttc-d">' + (inm ? '' : (+d.substring(5, 7)) + '/') + (+d.substring(8)) + '</b>' + inner + '</button>';
    }).join('');
    return '<div class="ttc' + (one ? ' one' : '') + '">' + head + cells + '</div>';
  }
  /** 週・月の凡例。週＝帯の色（濃い色）と帯の両端の時刻、月＝込み具合の 4 段階と（内訳・時刻の札が出るときは）区分の色 */
  function ttLegendRange(m, view, one) {
    var kinds = '<span><i class="k-fixed"></i>固定</span><span><i class="k-once"></i>そのつどの予約</span><span><i class="k-class"></i>クラス</span>';
    if (view === 'week') return '<div class="legend tt-legend bars">' + kinds + '<span><i class="lg-on"></i>出勤（予約なし）</span><span><i class="lg-off"></i>出勤なし・お休み</span>' +
      (m.store ? '<span><i class="lg-other"></i>ほかの店舗で出勤</span>' : '') + '<span>帯の左端 ' + hm(m.lo) + '・右端 ' + hm(m.hi) + '</span></div>';
    return '<div class="legend tt-legend chips"><span>込み具合：<i class="lv1"></i><i class="lv2"></i><i class="lv3"></i><i class="lv4"></i>（左がすいている・右が混んでいる）</span><span><i class="lg-off"></i>出勤なし・お休み</span>' +
      (one ? kinds : '<span class="ttc-pc ttc-lgk">' + kinds + '</span>') + '</div>';
  }
  function pageTimetable() {
    var q = S.query, view = q.view === 'month' || q.view === 'week' ? q.view : 'day', unit = view === 'month' ? '月' : view === 'week' ? '週' : '日';
    var date = /^\d{4}-\d{2}-\d{2}$/.test(q.date || '') ? q.date : today(), store = q.store || '', tsel = q.t || '';
    // 候補（日の表示だけ）：URL の c にコース名。週・月に切り替えても持ち回り、日に戻ると出る
    var candCourses = S.me.courses.filter(function (x) { return x.active && x.name.indexOf('クラス') !== 0; }).map(function (x) { return x.name; });
    var csel = candCourses.indexOf(q.c || '') >= 0 ? q.c : '';
    // スマホ幅の日の表示を「表」（パソコン幅と同じ ttGrid）で見るか。URL の g=1。パソコン幅では使わない（いつも表）
    var gsel = q.g === '1';
    var span = view === 'day' ? null : ttSpan(view, date);
    var key = span ? view + '|' + span.from + '|' + span.to + '|' + store + '|' + tsel : date + '|' + store + '|' + csel;
    // keep＝同じ日・同じ店舗の中で、先生の 1 日を開く／一覧へ戻るとき。読み直さず、手元の応答で描く
    var keep = S.ttKeep && S.tt && S.tt.key === key; S.ttKeep = false;
    // 表示（月・週・日）は URL の view に持つ。日が既定なので、日のときは付けない（段階 1 の URL のまま）
    var go = function (d, st, t, k, vw) { vw = vw || view; S.ttKeep = !!k; location.hash = '#timetable?' + (vw === 'day' ? '' : 'view=' + vw + '&') + 'date=' + d + (st ? '&store=' + encodeURIComponent(st) : '') + (t ? '&t=' + encodeURIComponent(t) : '') + (csel ? '&c=' + encodeURIComponent(csel) : '') + (gsel ? '&g=1' : ''); };
    var covers = function (t, st) { return !st || !(t.stores || []).length || t.stores.indexOf(st) >= 0; };
    var sub = view === 'month' ? '日ごとの予約の本数と込み具合。マスを押すと、その日の表示に移ります' : view === 'week' ? '先生ごとの 1 週間の出勤と予約。マスを押すと、その日の表示に移ります' : 'その日の先生ごとの出勤と予約。予約の札を押すと、日時変更・キャンセルなどができます';
    var label = view === 'month' ? date.substring(0, 4) + '年' + (+date.substring(5, 7)) + '月' : view === 'week' ? fmtD(span.from) + '〜' + fmtD(span.to) : fmtD(date);
    var v = shell('<h2>時間割 <span class="sub">' + sub + '</span></h2>' +
      '<div class="toolbar"><div class="tabs tt-views">' + TT_VIEWS.map(function (x) { return '<button type="button" class="' + (x[0] === view ? 'on' : '') + '" data-v="' + x[0] + '">' + x[1] + '</button>'; }).join('') + '</div>' +
      '<button type="button" class="btn sub small" id="prev">‹ 前の' + unit + '</button><input type="date" id="date" value="' + esc(date) + '"><button type="button" class="btn sub small" id="next">次の' + unit + ' ›</button><button type="button" class="btn sub small" id="tod">今日</button>' +
      '<select id="store"><option value="">店舗：すべて</option>' + opts(S.me.stores.filter(function (s) { return s.active || s.name === store; }).map(function (s) { return s.name; }), store) + '</select>' +
      '<select id="tsel"><option value="">先生：すべて</option>' + opts(S.me.teachers.filter(function (t) { return (t.active && covers(t, store)) || t.id === tsel; }), tsel, function (t) { return t.name + (t.active ? '' : '（無効）'); }, function (t) { return t.id; }) + '</select>' +
      (view === 'day' ? '<select id="csel"><option value="">候補：出さない</option>' + opts(candCourses, csel, function (x) { return '候補：' + x; }) + '</select>' : '') +
      '<b class="tt-date">' + esc(label) + '</b></div><div id="tt" class="loading">読み込み中…</div>');
    $$('.tt-views button', v).forEach(function (b) { b.onclick = function () { go(date, store, tsel, false, b.dataset.v); }; });
    $('#prev').onclick = function () { go(ttMove(view, date, -1), store, tsel); }; $('#next').onclick = function () { go(ttMove(view, date, 1), store, tsel); };
    $('#tod').onclick = function () { go(today(), store, tsel); };
    $('#date').onchange = function () { if ($('#date').value) go($('#date').value, store, tsel); };
    // 店舗を変えたとき：日の表示は先生の絞りを外す（段階 1 のまま）。週・月は、その先生が新しい店舗の担当なら絞ったまま
    $('#store').onchange = function () { var st = $('#store').value, t = S.me.teachers.find(function (x) { return x.id === tsel; }); go(date, st, span && t && covers(t, st) ? tsel : ''); };
    $('#tsel').onchange = function () { go(date, store, $('#tsel').value, !span); };
    if ($('#csel')) $('#csel').onchange = function () { csel = $('#csel').value; go(date, store, tsel); };

    // ----- 週・月 -----
    var drawRange = function (r) {
      var box = $('#tt'), m = ttRange(r), dates = ttDates(m.from, m.to), total = 0;
      var one = tsel ? m.teachers.find(function (t) { return t.id === tsel; }) || { id: tsel, name: teacherName(tsel), active: true, days: {}, count: 0 } : null;
      box.className = '';
      if (view === 'month') {
        var ym = date.substring(0, 7);
        m.days.forEach(function (d) { if (d.date.substring(0, 7) === ym) total += d.count; });
        box.innerHTML = (one ? '<div class="ttd-head"><button type="button" class="btn sub small" id="ttback">‹ すべての先生へ</button><b>' + esc(one.name) + '先生</b></div>' : '') + ttMonth(m, dates, ym, one) + ttLegendRange(m, view, one) +
          '<div class="muted small">' + (+ym.substring(5)) + '月の予約 ' + total + ' 本。色は、出勤の時間のうち予約で埋まっている割合です' + (one ? '。札の時刻は予約の開始です' : '') + '</div>';
      } else if (one) box.innerHTML = ttWeekOne(m, dates, one) + ttLegendRange(m, view, one);
      else if (!m.teachers.length) box.innerHTML = '<div class="card muted">この週は、' + esc(store ? store + 'の' : '') + '出勤も予約もありません</div>';
      else {
        m.days.forEach(function (d) { total += d.count; });
        box.innerHTML = '<div class="tt-pc">' + ttWeekGrid(m, dates) + '</div><div class="tt-sp">' + ttWeekList(m, dates) + '</div>' + ttLegendRange(m, view, one) + '<div class="muted small">先生 ' + m.teachers.length + ' 人・この週の予約 ' + total + ' 本</div>';
      }
      // マス・日の行を押す → その日の「日」の表示へ（先生を絞っていれば、その先生の 1 日）。先生の名前・行を押す → その先生だけに絞る
      $$('.tt-goday', box).forEach(function (el) { el.onclick = function () { go(el.dataset.d, store, tsel, false, 'day'); }; });
      $$('.tt-pick', box).forEach(function (el) { el.onclick = function () { go(date, store, el.dataset.t); }; });
      if ($('#ttback')) $('#ttback').onclick = function () { go(date, store, ''); };
    };
    if (span) {
      // 月で先生を絞らないときは、日ごとの数だけを頼む（先生×日の中身は使わないので、応答を小さく）
      api('timetable.range', { from: span.from, to: span.to, store: store, teacherId: tsel, summaryOnly: view === 'month' && !tsel }).then(function (r) {
        if (!v.isConnected) return;   // 別の画面・別の期間に移ったあとに届いた応答は捨てる
        if (!r.ok) { $('#tt').className = ''; $('#tt').innerHTML = '<div class="msg err">' + esc(r.error) + '</div>'; return; }
        drawRange(r);
      });
      return;
    }

    // ----- 日（段階 1 のまま） -----
    var draw = function (r, c) {
      var box = $('#tt'), m = ttCalc(r, c), all = [], old = $('.tt-wrap', box), sx = old ? old.scrollLeft : 0, sy = old ? old.scrollTop : 0;
      m.teachers.forEach(function (t) { all = all.concat(t.bookings); });
      box.className = '';
      if (tsel) box.innerHTML = ttCandNote(m) + ttDay(m, m.teachers.find(function (t) { return t.id === tsel; })) + (m.cand ? ttLegend(m) : '');
      else if (!m.teachers.length) box.innerHTML = '<div class="card muted">この日は、' + esc(store ? store + 'の' : '') + '出勤も予約もありません</div>';
      else {
        // スマホ幅だけに出る切り替え「一覧｜表」。表を選んだときは、パソコン幅と同じ表を横にスクロールして見る
        var sw = '<div class="tabs tt-spsw">' + [['', '一覧'], ['1', '表']].map(function (x) { return '<button type="button" class="' + ((x[0] === '1') === gsel ? 'on' : '') + '" data-g="' + x[0] + '">' + x[1] + '</button>'; }).join('') + '</div>';
        box.innerHTML = ttCandNote(m) + sw + (gsel ? '<div class="tt-spgrid">' + ttGrid(m) + '</div>' : '<div class="tt-pc">' + ttGrid(m) + '</div><div class="tt-sp">' + ttBars(m) + '</div>') + ttLegend(m) + '<div class="muted small">先生 ' + m.teachers.length + ' 人・予約 ' + all.length + ' 本</div>';
      }
      $$('.tt-spsw button', box).forEach(function (el) { el.onclick = function () { gsel = el.dataset.g === '1'; go(date, store, '', true); }; });
      if ($('.tt-wrap', box)) { $('.tt-wrap', box).scrollLeft = sx; $('.tt-wrap', box).scrollTop = sy; }   // 読み直しても、表の中の見ていた位置のまま
      // 札を押す → 予約の窓（予約の一覧の行と同じ操作）。済んだら読み直す。空きは押しても何もしない（予約の追加は段階 3）
      $$('.tt-open', box).forEach(function (el) { el.onclick = function () { bookingDialog(all.find(function (b) { return b.id === el.dataset.id; }), load); }; });
      $$('.ttm-row', box).forEach(function (el) { el.onclick = function () { go(date, store, el.dataset.t, true); }; });
      if ($('#ttback')) $('#ttback').onclick = function () { go(date, store, '', true); };
    };
    var load = function () {
      // 候補を出すときは、予約と候補を一緒に読む（予約を直したあとの読み直しでも、候補を読み直す）
      Promise.all([api('timetable.day', { date: date, store: store }), csel ? api('timetable.candidates', { date: date, store: store, course: csel }) : null]).then(function (rs) {
        var r = rs[0], c = rs[1];
        if (!v.isConnected) return;   // 別の画面・別の日に移ったあとに届いた応答は捨てる
        var bad = !r.ok ? r : c && !c.ok ? c : null;
        if (bad) { $('#tt').className = ''; $('#tt').innerHTML = '<div class="msg err">' + esc(bad.error) + '</div>'; return; }
        S.tt = { key: key, data: r, cand: c }; draw(r, c);
      });
    };
    if (keep) draw(S.tt.data, S.tt.cand); else load();
  }

  // ---------- 実績一覧（仕様書 12章）と Excel（設計書 12章：まとめ＋先生ごとのシート） ----------
  function pageResults() {
    var month = /^\d{4}-\d{2}$/.test(S.query.month || '') ? S.query.month : today().substring(0, 7);
    var v = shell('<h2>実績 <span class="sub">先生ごとの件数と明細。実施＝予約中で今日より前。休講は学校都合（当日欠席にも期限内キャンセルにも数えません）</span></h2>' +
      '<div class="toolbar"><button type="button" class="btn sub small" id="prev">‹ 前の月</button><b id="mlabel" style="font-size:16px">' + month.substring(0, 4) + '年' + (+month.substring(5)) + '月</b><button type="button" class="btn sub small" id="next">次の月 ›</button><span class="grow"></span><button type="button" class="btn" id="xlsx">Excel に出す（まとめ＋先生ごと）</button></div><div id="body" class="loading">読み込み中…</div>');
    $('#prev').onclick = function () { location.hash = '#results?month=' + addMonths(month, -1); }; $('#next').onclick = function () { location.hash = '#results?month=' + addMonths(month, 1); };
    api('results.month', { month: month }).then(function (r) {
      if (!v.isConnected) return;
      if (!r.ok) { $('#body').innerHTML = '<div class="msg err">' + esc(r.error) + '</div>'; return; }
      var kc = { '実施': 'green', '期限後欠席': 'red', '期限内キャンセル': '', '休講': 'yellow', '予定': 'blue' };
      $('#body').innerHTML = '<div class="card"><h3 style="margin-top:0">先生別の件数</h3><table class="tbl"><thead><tr><th>先生</th><th>実施</th><th>期限後欠席（当日欠席）</th><th>うち回数戻し</th><th>期限内キャンセル</th><th>休講</th><th>予定（今日以降）</th></tr></thead><tbody>' +
        r.summary.map(function (x) { return '<tr' + (x.active ? '' : ' class="dim"') + '><td class="nowrap">' + esc(x.teacherName) + '</td><td class="num">' + x.done + '</td><td class="num">' + x.absent + '</td><td class="num">' + x.refunded + '</td><td class="num">' + x.cancelled + '</td><td class="num">' + x.closed + '</td><td class="num muted">' + x.planned + '</td></tr>'; }).join('') + '</tbody></table>' +
        '<div class="muted small" style="margin-top:6px">先生には、この画面を直接見せません（ほかの先生の生徒名が載るため）。Excel の先生ごとのシートは、その1枚だけを切り出して渡せます。金額は出しません。</div></div>' +
        '<div class="card"><h3 style="margin-top:0">明細（日付順）</h3>' + (r.detail.length ? '<table class="tbl"><thead><tr><th>日付</th><th>時間</th><th>分</th><th>先生</th><th>生徒</th><th>コース</th><th>オンライン</th><th>区分</th><th>回数戻し</th><th>予約ID</th></tr></thead><tbody>' +
        r.detail.map(function (b) { return '<tr class="' + (b.kind === '予定' ? 'dim' : '') + '"><td class="nowrap">' + fmtD(b.date) + '</td><td class="nowrap">' + hm(b.start) + '〜' + hm(b.end) + '</td><td class="nowrap">' + b.minutes + (b.lengthChanged ? ' <span class="tag orange">変更</span>' : '') + '</td><td class="nowrap">' + esc(b.teacherName) + '</td><td class="nowrap">' + esc(b.studentName) + '</td><td class="nowrap">' + esc(b.course) + '</td><td>' + (b.online ? '<span class="tag blue">オンライン</span>' : '') + '</td><td><span class="tag ' + (kc[b.kind] || '') + '">' + esc(b.kind) + '</span></td><td class="small">' + (b.refundedAt ? '戻した：' + esc(b.refundReason) : '') + '</td><td class="small">' + esc(b.id) + '</td></tr>'; }).join('') + '</tbody></table>' : '<div class="muted">この月の予約はありません</div>') + '</div>';
      $('#xlsx').onclick = function () {
        var at = fmtNow();
        var summary = [['対象月', month], ['出力日時', at], ['実施＝予約中で今日より前。期限後欠席＝当日欠席（50%）。休講＝学校都合（数えない）。金額は出しません'], [], ['先生', '実施', '期限後欠席（当日欠席）', 'うち回数戻し', '期限内キャンセル', '休講', '予定（今日以降）']]
          .concat(r.summary.map(function (x) { return [x.teacherName, x.done, x.absent, x.refunded, x.cancelled, x.closed, x.planned]; }));
        var sheets = [{ name: 'まとめ', rows: summary }];
        r.summary.forEach(function (x) {
          var mine = r.detail.filter(function (b) { return b.teacherId === x.teacherId; });
          sheets.push({ name: x.teacherName, rows: [['先生', x.teacherName, '対象月', month, '出力日時', at], ['実施', x.done, '期限後欠席', x.absent, 'うち回数戻し', x.refunded, '期限内キャンセル', x.cancelled, '休講', x.closed], [], ['日付', '曜日', '開始', '終了', '分', '生徒', 'コース', 'オンライン', '区分', '回数戻し理由', '予約ID']]
            .concat(mine.map(function (b) { return [b.date, b.weekday, hm(b.start), hm(b.end), b.minutes, b.studentName, b.course, b.online ? 'オンライン' : '', b.kind, b.refundedAt ? b.refundReason : '', b.id]; })) });
        });
        xlsx('ビヨンド_実績_' + month + '.xlsx', sheets, '実績一覧', r.detail.length, month);
      };
    });
  }

  // ---------- ログ（処理ログ・操作ログ。⑥） ----------
  function pageLogs() {
    var kind = S.query.kind === 'audit' ? 'audit' : 'proc', att = S.query.attention === '1';
    var v = shell('<h2>ログ <span class="sub">処理ログ（自動の処理の記録）と操作ログ（だれが何をしたか）。ID は名簿と突き合わせて名前を添えます</span></h2>' +
      '<div class="tabs"><button type="button" class="' + (kind === 'proc' ? 'on' : '') + '" id="tab-proc">処理ログ</button><button type="button" class="' + (kind === 'audit' ? 'on' : '') + '" id="tab-audit">操作ログ</button>' +
      (kind === 'proc' ? '<label style="margin-left:12px"><input type="checkbox" id="att"' + (att ? ' checked' : '') + '> 対応が要るものだけ</label>' : '') + '</div><div id="list" class="loading">読み込み中…</div>');
    $('#tab-proc').onclick = function () { location.hash = '#logs?kind=proc'; }; $('#tab-audit').onclick = function () { location.hash = '#logs?kind=audit'; };
    if ($('#att')) $('#att').onchange = function () { location.hash = '#logs?kind=proc' + ($('#att').checked ? '&attention=1' : ''); };
    api('logs.list', { kind: kind, limit: 300, attention: att ? '1' : '' }).then(function (r) {
      if (!v.isConnected) return;
      if (!r.ok) { $('#list').innerHTML = '<div class="msg err">' + esc(r.error) + '</div>'; return; }
      var nm = function (id) { var t = r.names || { students: {}, bookings: {} }; return String(id || '').split(/[,→]/).map(function (x) { x = x.trim(); var n = t.bookings[x] || t.students[x]; return n ? esc(x) + ' <span class="muted small">' + esc(n) + '</span>' : esc(x); }).join('<span class="muted">, </span>'); };
      if (kind === 'audit') {
        $('#list').innerHTML = '<table class="tbl"><thead><tr><th>日時</th><th>だれが</th><th>操作</th><th>対象</th><th>内容</th></tr></thead><tbody>' + r.rows.map(function (a) {
          var who = a.actorType === 'student' ? '生徒 ' + nm(a.actor) : a.actorType === 'system' ? '自動（' + esc(a.actor) + '）' : esc(a.actor);
          return '<tr><td class="nowrap">' + fmtDT(a.at) + '</td><td class="nowrap small">' + who + '</td><td class="nowrap">' + esc(a.action) + '</td><td class="small">' + esc(a.targetType) + ' ' + nm(a.targetId) + '</td><td class="small">' + esc(Object.keys(a.detail || {}).map(function (k) { return k + '：' + (Array.isArray(a.detail[k]) ? a.detail[k].join('、') : JSON.stringify(a.detail[k]).replace(/^"|"$/g, '')); }).join('　')) + '</td></tr>';
        }).join('') + '</tbody></table>';
      } else {
        $('#list').innerHTML = '<table class="tbl"><thead><tr><th>日時</th><th>処理</th><th>対象</th><th>内容</th><th></th></tr></thead><tbody>' + r.rows.map(function (a) {
          return '<tr><td class="nowrap">' + fmtDT(a.at) + '</td><td class="nowrap">' + esc(a.job) + '</td><td class="small">' + nm(a.target) + '</td><td class="small">' + esc(a.message).replace(/S\d{4}/g, function (m) { return nm(m); }) + '</td><td>' + (a.attention ? '<span class="tag red">要対応</span>' : '') + '</td></tr>';
        }).join('') + '</tbody></table>';
      }
    });
  }

  // ---------- スタッフ（許可リスト。登録は admin だけ） ----------
  function pageStaff() {
    var me = S.me, isAdmin = me.staff.role === 'admin';
    var v = shell('<h2>スタッフ <span class="sub">運営の画面にログインできる Google アカウントと、確認待ちの通知を受け取る LINE。登録・変更は管理者だけ</span></h2><div id="list" class="loading">読み込み中…</div>' +
      (isAdmin ? '<div class="card"><h3 style="margin-top:0">登録・変更</h3><div class="muted small" style="margin-bottom:8px">変更するときは、上の一覧のメールを押すと、ここに入ります。役割や状態を選び直して「保存」を押してください。</div><form class="form" id="sf"><div class="field"><label>Google アカウント（メール）</label><input type="email" name="email"></div><div class="field"><label>名前</label><input type="text" name="name"></div><div class="field"><label>役割</label><select name="role"><option value="staff">スタッフ</option><option value="admin">管理者（スタッフの登録ができる）</option></select></div><div class="field"><label>状態</label><select name="active"><option value="true">有効</option><option value="false">無効（ログインできない）</option></select></div></form><button type="button" class="btn" id="save">保存</button><div class="muted small" style="margin-top:6px">同じメールを入れると上書きです。無効にしたアカウントは、ログインできても「登録されていません」になります。</div></div>' : '<div class="muted">あなたは「スタッフ」の役割です。登録・変更は管理者にお願いしてください。</div>'));
    var load = function () {
      api('staff.list').then(function (r) {
        if (!v.isConnected) return;
        if (!r.ok) { $('#list').innerHTML = '<div class="msg err">' + esc(r.error) + '</div>'; return; }
        // LINE の列（2026-10-19 B-4 (a)）：確認待ちの通知を受け取る LINE。自分の行に「LINE を紐付ける」、外すのは自分かまたは管理者
        var lineCell = function (x) {
          var mine = x.email === me.staff.email;
          var st = x.lineLinked ? '<span class="tag green">紐付け済み</span> <span class="small">' + fmtDT(x.lineLinkedAt) + (x.lineName ? '（' + esc(x.lineName) + '）' : '') + '</span>' : '<span class="muted small">未</span>';
          var btn = (mine && !x.lineLinked ? ' <button type="button" class="btn small sub lcode">LINE を紐付ける</button>' : '') + (x.lineLinked && (mine || isAdmin) ? ' <button type="button" class="btn small ghost lunlink" data-email="' + esc(x.email) + '">外す</button>' : '');
          return st + btn;
        };
        $('#list').innerHTML = '<table class="tbl"><thead><tr><th>メール</th><th>名前</th><th>役割</th><th>状態</th><th>LINE（確認待ちの通知）</th><th>登録</th></tr></thead><tbody>' + r.staff.map(function (x) { return '<tr class="' + (x.active ? '' : 'dim') + '" data-email="' + esc(x.email) + '" data-name="' + esc(x.name) + '" data-role="' + esc(x.role) + '" data-active="' + x.active + '"><td>' + esc(x.email) + (x.email === me.staff.email ? ' <span class="tag blue">あなた</span>' : '') + '</td><td>' + esc(x.name) + '</td><td>' + (x.role === 'admin' ? '管理者' : 'スタッフ') + '</td><td>' + (x.active ? '有効' : '無効') + '</td><td>' + lineCell(x) + '</td><td class="nowrap small">' + fmtDT(x.createdAt) + '</td></tr>'; }).join('') + '</tbody></table>' +
          '<div class="muted small" style="margin-top:6px">生徒さんの LINE の初回登録が「確認待ち」になると、「紐付け済み」の人の LINE に「確認待ちが 1 件あります」と届きます（送信元は設定の「運営通知_送信元」の公式アカウント。先にその公式アカウントを友だち追加しておきます）。</div>';
        if (isAdmin) $$('tr[data-email] td:first-child', $('#list')).forEach(function (td) { td.style.cursor = 'pointer'; td.style.textDecoration = 'underline'; td.title = '押すと、下の「登録・変更」の欄に入ります'; td.onclick = function () { var tr = td.parentNode, f = $('#sf'); f.email.value = tr.dataset.email; f.name.value = tr.dataset.name; f.role.value = tr.dataset.role; f.active.value = tr.dataset.active; f.scrollIntoView({ block: 'center' }); }; });
        $$('.lcode', $('#list')).forEach(function (b) { b.onclick = function () {
          if (!CFG.liffUrl) { toast('LINE の紐付けは、まだ準備中です（生徒さんの画面の準備ができてから使えます）', 'err'); return; }   // 本番の LIFF ができるまで（2026-12-02）
          busy(b, true);
          api('staff.lineCode').then(function (x) {
            busy(b, false); if (!x.ok) { toast(x.error, 'err'); return; }
            var link = (CFG.liffUrl || '') + '?staff=' + x.code;
            openModal({ title: '自分の LINE を紐付ける', size: 'narrow', sticky: true,
              body: '<ol style="margin:0 0 8px 18px;padding:0;line-height:1.8"><li>LINE で、スクールの公式アカウント（設定の「運営通知_送信元」のもの）を<b>友だち追加</b>しておく</li><li><b>自分のスマホで</b>、下の「LINE で開いて紐付ける」を押す（パソコンのときは、リンクをコピーして自分だけのトーク〔Keep メモ〕に貼り、スマホの LINE で押す）</li><li>「○○ さんの LINE として紐付けました」と出れば完了。この表に「紐付け済み」と出ます</li></ol><a class="btn" style="display:block;text-align:center;margin:10px 0" href="' + esc(link) + '" target="_blank" rel="noopener">LINE で開いて紐付ける</a>' +
                '<div class="field"><label>リンク（10分有効。合言葉 ' + esc(x.code) + '）</label><input type="text" id="llink" value="' + esc(link) + '" readonly onclick="this.select()"></div><button type="button" class="btn sub" id="lcopy">リンクをコピー</button><div class="muted small" style="margin-top:8px">このリンクは本人の LINE で開いてください（開いた LINE が紐付きます）。10分を過ぎたら、もう一度「LINE を紐付ける」から出し直します。</div>',
              onOpen: function (bg) { $('#lcopy', bg).onclick = function () { var el = $('#llink', bg); el.select(); try { navigator.clipboard.writeText(el.value); toast('コピーしました'); } catch (e) { document.execCommand('copy'); toast('コピーしました'); } }; } });
          });
        }; });
        $$('.lunlink', $('#list')).forEach(function (b) { b.onclick = function () {
          confirmBox('LINE の紐付けを外す', b.dataset.email + ' の LINE の紐付けを外します。確認待ちの通知は届かなくなります。', '外す', true).then(function (yes) { if (yes) api('staff.lineUnlink', { email: b.dataset.email }).then(function (x) { toast(x.ok ? x.message : x.error, x.ok ? '' : 'err'); if (x.ok) load(); }); });
        }; });
      });
    };
    if (isAdmin) $('#save').onclick = function () { var d = formData($('#sf')); d.active = d.active === 'true'; busy($('#save'), true); api('staff.save', d).then(function (r) { busy($('#save'), false); toast(r.ok ? r.message : r.error, r.ok ? '' : 'err'); if (r.ok) { $('#sf').reset(); load(); } }); };   // 保存できたら入力欄を空に戻す（2026-12-02）
    load();
  }

  // ---------- Excel（ブラウザで組み立てる。設計書 8章）と写真の縮小 ----------
  function fmtNow() { var d = new Date(); return d.getFullYear() + '/' + (d.getMonth() + 1) + '/' + d.getDate() + ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes()); }
  function xlsx(filename, sheets, logKind, count, note) {
    if (!window.XLSX) { toast('Excel の部品（SheetJS）が読み込めていません。ページを開き直してください', 'err'); return; }
    var wb = XLSX.utils.book_new(), used = {};
    sheets.forEach(function (sh) {
      var ws = XLSX.utils.aoa_to_sheet(sh.rows);
      var widths = []; sh.rows.forEach(function (r) { r.forEach(function (c, i) { var l = String(c === undefined || c === null ? '' : c).replace(/[^\x01-\x7E]/g, 'xx').length; if (!widths[i] || l > widths[i]) widths[i] = l; }); });
      ws['!cols'] = widths.map(function (w) { return { wch: Math.min(48, Math.max(6, w + 2)) }; });
      var name = String(sh.name || 'Sheet').replace(/[\\\/\?\*\[\]:]/g, '_').slice(0, 31) || 'Sheet'; var base = name, k = 2; while (used[name]) { name = (base.slice(0, 28) + '(' + k + ')'); k++; } used[name] = true;
      XLSX.utils.book_append_sheet(wb, ws, name);
    });
    var done = function () { api('export.log', { kind: logKind, count: count, note: note || '' }); toast(filename + ' を出しました'); };
    // スマホ幅：共有の窓を出す（LINE で送る・「ファイル」に保存する、を選べる）。使えないブラウザでは、これまでどおりダウンロード
    if (isNarrow() && navigator.canShare && window.File) {
      try {
        var file = new File([XLSX.write(wb, { type: 'array', bookType: 'xlsx' })], filename, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
        if (navigator.canShare({ files: [file] })) {
          navigator.share({ files: [file] }).then(done, function (e) { if (e && e.name === 'AbortError') return; XLSX.writeFile(wb, filename); done(); });
          return;
        }
      } catch (e) { /* 下のダウンロードへ */ }
    }
    XLSX.writeFile(wb, filename); done();
  }
  function shrinkImage(file, max) {
    return new Promise(function (resolve, reject) {
      var img = new Image(), url = URL.createObjectURL(file);
      img.onload = function () {
        var w = img.naturalWidth, h = img.naturalHeight, r = Math.min(1, max / Math.max(w, h));
        var c = document.createElement('canvas'); c.width = Math.round(w * r); c.height = Math.round(h * r);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
        resolve(c.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('画像として開けません')); };
      img.src = url;
    });
  }

  // ---------- 設定 ----------
  function pageSettings() {
    var me = S.me;
    var v = shell('<h2>設定 <span class="sub">上の段はすぐに効きます。下の段は次の月の1日から効きます（すでに入っている予約は変わりません）。項目名は変えられません</span></h2><div id="items" class="loading">読み込み中…</div><div class="grid2"><div class="card" id="courses"></div><div class="card" id="stores"></div></div>');
    var loadItems = function () {
      api('settings.list').then(function (r) {
        if (!v.isConnected) return;
        if (!r.ok) { $('#items').innerHTML = '<div class="msg err">' + esc(r.error) + '</div>'; return; }
        var fromLabel = r.nextFromLabel;
        var pendingLabel = function (s) { return s.pendingValue === null || s.pendingValue === undefined ? '' : '<div class="msg warn small" style="margin-top:4px">' + esc((Number(String(s.pendingFrom || '').substring(5)) || '') + '月1日から「' + (s.pendingValue === '' ? '空欄' : s.pendingValue) + '」になります') + ' <button type="button" class="btn small sub cancelp" data-key="' + esc(s.key) + '">取り消す</button></div>'; };
        var row = function (s) {
          var input = s.kind === 'onoff' ? '<select data-key="' + esc(s.key) + '"><option' + (s.value === 'ON' ? ' selected' : '') + '>ON</option><option' + (s.value === 'OFF' ? ' selected' : '') + '>OFF</option></select>'
            : s.kind === 'text' ? '<textarea data-key="' + esc(s.key) + '" style="width:100%;min-height:56px">' + esc(s.value) + '</textarea>'
            : '<input type="text" data-key="' + esc(s.key) + '" value="' + esc(s.value) + '" style="width:120px">';
          return '<tr><td class="nowrap">' + esc(s.key) + '</td><td>' + input + pendingLabel(s) + '</td><td class="small muted">' + esc(s.note) + (s.effect ? '<div style="margin-top:4px">' + esc(s.effect) + '</div>' : '') + '</td><td class="actions"><button type="button" class="btn small sub save" data-key="' + esc(s.key) + '" data-tier="' + s.tier + '">保存</button></td></tr>';
        };
        var table = function (title, list, note) { return '<div class="card"><h3 style="margin-top:0">' + esc(title) + '</h3>' + (note ? '<div class="muted small" style="margin-bottom:6px">' + esc(note) + '</div>' : '') + '<table class="tbl"><thead><tr><th>項目</th><th style="width:320px">値</th><th>説明</th><th></th></tr></thead><tbody>' + list.map(row).join('') + '</tbody></table></div>'; };
        $('#items').innerHTML = table('すぐに効く設定', r.settings.filter(function (s) { return s.tier !== 2; }), '文面や送り方の設定。保存するとその場で効きます。') +
          table('次の月の1日から効く設定', r.settings.filter(function (s) { return s.tier === 2; }), '受付の決まり。保存すると「' + fromLabel + 'から」の予約になり、それまでは今の値のままです。すでに入っている予約は変わりません（振替・キャンセルの期限は、予約を入れた時点のものが予約ごとに残ります）。');
        $$('.save', $('#items')).forEach(function (btn) { btn.onclick = function () {
          var el = $('[data-key="' + btn.dataset.key.replace(/"/g, '\\"') + '"]', $('#items'));
          var go = function () { busy(btn, true); api('settings.save', { key: btn.dataset.key, value: el.value }).then(function (r) { busy(btn, false); toast(r.ok ? r.message : r.error, r.ok ? '' : 'err'); if (r.ok) loadItems(); }); };
          var s = r.settings.find(function (x) { return x.key === btn.dataset.key; });
          // すぐ効く設定のうち、確かめの要るもの（移動時間。2026-12-27）：前と後の値と、何が変わるかを見せてから保存する
          if (btn.dataset.tier !== '2' && s && s.confirm) {
            if (s.value === el.value) { toast('変更はありません'); return; }
            confirmBox('設定の変更：' + btn.dataset.key, '「' + s.value + '」→「' + el.value + '」\n\n' + s.effect + '\n\nこの変更は操作ログに残ります。', 'すぐに変える').then(function (yes) { if (yes) go(); else loadItems(); });
            return;
          }
          if (btn.dataset.tier !== '2') { go(); return; }
          if (s && s.value === el.value && (s.pendingValue === null || s.pendingValue === undefined)) { toast('変更はありません'); return; }
          confirmBox('設定の変更：' + btn.dataset.key, '「' + (s ? (s.value === '' ? '空欄' : s.value) : '') + '」→「' + (el.value === '' ? '空欄' : el.value) + '」\n\nいつから：' + fromLabel + 'から。それまでは今の値のままです。\n\n' + (s ? s.effect : '') + '\n\nこの変更は操作ログに残ります。', fromLabel + 'から変える').then(function (yes) { if (yes) go(); else loadItems(); });
        }; });
        $$('.cancelp', $('#items')).forEach(function (btn) { btn.onclick = function () {
          confirmBox('予約した値を取り消す', btn.dataset.key + ' の「次の月から」の変更を取り消し、今の値のままにします。', '取り消す').then(function (yes) { if (!yes) return; api('settings.save', { key: btn.dataset.key, cancelPending: true }).then(function (r) { toast(r.ok ? r.message : r.error, r.ok ? '' : 'err'); loadItems(); }); });
        }; });
      });
    };
    var drawDefs = function () {
      $('#courses').innerHTML = '<h3 style="margin-top:0">コース</h3><table class="tbl"><thead><tr><th>コース名</th><th>時間（分）</th><th>月の回数</th><th>並び</th><th>有効</th><th></th></tr></thead><tbody>' + me.courses.map(function (c) {
        return '<tr><td>' + esc(c.name) + '</td><td><input type="number" data-f="minutes" value="' + c.minutes + '" style="width:70px"></td><td><input type="number" data-f="monthlyCount" value="' + c.monthlyCount + '" style="width:70px"></td><td><input type="number" data-f="sort" value="' + c.sort + '" style="width:60px"></td><td><input type="checkbox" data-f="active"' + (c.active ? ' checked' : '') + '></td><td class="actions"><button type="button" class="btn small sub csave" data-name="' + esc(c.name) + '">保存</button></td></tr>';
      }).join('') + '<tr><td><input type="text" id="cname" placeholder="新しいコース名" style="width:150px"></td><td><input type="number" id="cmin" value="45" style="width:70px"></td><td><input type="number" id="ccount" value="4" style="width:70px"></td><td><input type="number" id="csort" value="9" style="width:60px"></td><td><input type="checkbox" id="cactive" checked></td><td class="actions"><button type="button" class="btn small" id="cadd">追加</button></td></tr></tbody></table><div class="muted small">名前は変えられません（予約・先生・名簿が名前で参照しているため）。使わなくなったコースは「有効」を外します。</div>';
      $('#stores').innerHTML = '<h3 style="margin-top:0">店舗</h3><table class="tbl"><thead><tr><th>店舗名</th><th>並び</th><th>解禁日</th><th>解禁時刻</th><th>LINE の送信元</th><th>教室の数</th><th>全体カレンダー</th><th>有効</th><th></th></tr></thead><tbody>' + me.stores.map(function (s) {
        var pend = s.pendingFrom ? '<div class="msg warn small" style="margin-top:4px">' + esc((Number(String(s.pendingFrom).substring(5)) || '') + '月1日から「' + (s.pendingReleaseDay === null ? '共通' : s.pendingReleaseDay + '日') + '・' + (s.pendingReleaseTime || '共通') + '」になります') + ' <button type="button" class="btn small sub scancel" data-name="' + esc(s.name) + '">取り消す</button></div>' : '';
        return '<tr><td>' + esc(s.name) + '</td><td><input type="number" data-f="sort" value="' + s.sort + '" style="width:60px"></td><td><input type="text" data-f="releaseDay" value="' + esc(s.releaseDay === null ? '' : s.releaseDay) + '" style="width:50px" placeholder="共通"></td><td><input type="text" data-f="releaseTime" value="' + esc(s.releaseTime) + '" style="width:70px" placeholder="共通">' + pend + '</td><td><input type="text" data-f="lineChannel" value="' + esc(s.lineChannel || '') + '" style="width:110px" placeholder="共通"></td><td><input type="number" min="1" max="99" data-f="rooms" value="' + (s.rooms === null || s.rooms === undefined ? '' : s.rooms) + '" style="width:70px" placeholder="なし"></td><td>' + (s.hasCalendar ? '作成済' : '<span class="tag yellow">未作成</span>') + '</td><td><input type="checkbox" data-f="active"' + (s.active ? ' checked' : '') + '></td><td class="actions"><button type="button" class="btn small sub ssave" data-name="' + esc(s.name) + '">保存</button></td></tr>';
      }).join('') + '<tr><td><input type="text" id="sname" placeholder="新しい店舗名" style="width:120px"></td><td><input type="number" id="ssort" value="9" style="width:60px"></td><td></td><td></td><td></td><td></td><td></td><td><input type="checkbox" id="sactive" checked></td><td class="actions"><button type="button" class="btn small" id="sadd">追加</button></td></tr></tbody></table><div class="muted small">解禁日・解禁時刻は、店舗ごとに解禁をずらすときだけ入れます（空欄＝設定の「予約解禁日」「予約解禁時刻」）。変えると次の月の1日から効きます（並び・教室の数・有効はすぐ）。「教室の数」は、同じ時刻に教室で行えるレッスンの数です（空欄＝上限なし）。いっぱいの時刻は、生徒さんの画面に出なくなります。運営の画面からは、注意が出ますが入れられます。「LINE の送信元」は、リマインドをどの公式アカウントから送るかの鍵（例：akishima・international。空欄＝共通）。鍵ごとのトークンは MonoSuke が置きます。全体カレンダーは、先生の画面の「カレンダーを作成・共有」で作られます。</div>';
      var rowVals = function (btn) { var o = {}; $$('[data-f]', btn.closest('tr')).forEach(function (el) { o[el.dataset.f] = el.type === 'checkbox' ? el.checked : el.value; }); return o; };
      var after = function (r) { toast(r.ok ? r.message : r.error, r.ok ? '' : 'err'); if (r.ok) api('me').then(function (m) { if (m.ok) { S.me = me = m; drawDefs(); } }); };
      $$('.csave', v).forEach(function (btn) { btn.onclick = function () { var o = rowVals(btn); o.name = btn.dataset.name; api('courses.save', o).then(after); }; });
      $$('.ssave', v).forEach(function (btn) { btn.onclick = function () {
        var o = rowVals(btn); o.name = btn.dataset.name;
        var s = me.stores.find(function (x) { return x.name === o.name; });
        var changed = s && (String(s.releaseDay === null ? '' : s.releaseDay) !== String(o.releaseDay).trim() || s.releaseTime !== String(o.releaseTime).trim());
        if (!changed) { api('stores.save', o).then(after); return; }
        var show = function (d, t) { return (String(d).trim() === '' ? '共通' : String(d).trim() + '日') + '・' + (String(t).trim() === '' ? '共通' : String(t).trim()); };
        confirmBox('店舗の解禁日・時刻の変更：' + o.name, '「' + show(s.releaseDay === null ? '' : s.releaseDay, s.releaseTime) + '」→「' + show(o.releaseDay, o.releaseTime) + '」\n\nいつから：次の月の1日から。それまでは今の値のままで、今の月の解禁（受付）は変わりません。\n\nこの変更は操作ログに残ります。', '次の月から変える').then(function (yes) { if (yes) api('stores.save', o).then(after); else drawDefs(); });
      }; });
      $$('.scancel', v).forEach(function (btn) { btn.onclick = function () {
        confirmBox('予約した値を取り消す', btn.dataset.name + ' の解禁日・時刻の「次の月から」の変更を取り消し、今の値のままにします。', '取り消す').then(function (yes) { if (!yes) return; var s = me.stores.find(function (x) { return x.name === btn.dataset.name; }); api('stores.save', { name: s.name, sort: s.sort, active: s.active, releaseDay: s.releaseDay === null ? '' : s.releaseDay, releaseTime: s.releaseTime, cancelPending: true }).then(after); });
      }; });
      $('#cadd').onclick = function () { api('courses.save', { name: $('#cname').value, minutes: $('#cmin').value, monthlyCount: $('#ccount').value, sort: $('#csort').value, active: $('#cactive').checked }).then(after); };
      $('#sadd').onclick = function () { api('stores.save', { name: $('#sname').value, sort: $('#ssort').value, active: $('#sactive').checked, releaseDay: '', releaseTime: '' }).then(after); };
    };
    loadItems(); drawDefs();
  }
})();
