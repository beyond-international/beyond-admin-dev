// 同意の画面（2026-12-16。docs/ai-uketsuke.md）。社長の Claude（claude.ai のコネクタ「ビヨンド 予約の操作」）をつなぐとき、
// Supabase Auth の OAuth サーバーが ?authorization_id=… を付けてこのページを開く。
// - ログインしていなければ「Google でログイン」（運営の画面と同じ）。戻ってきたら authorization_id を引き継ぐ（URL と sessionStorage）
// - 相手のアプリの名前と戻り先を見せる。戻り先が claude.ai か claude.com（https・完全一致）でなければ、赤い注意を出して進めない
// - 「許可する」→ approveAuthorization、「やめる」→ denyAuthorization。返ってきた redirect_url にも同じ確かめをしてから進む
// - 運営に登録がないメールは、つないだあと入口（Edge Function ai）が断る。ここではログイン中のメールを見せるだけ
// - 外から来た値は textContent で入れる（innerHTML に入れない）
(function (root) {
  'use strict';
  var OK_HOSTS = ['claude.ai', 'claude.com'];

  /** 戻り先が Claude のものか（https・ホストが claude.ai か claude.com と完全一致・ポートなし・ユーザー名なし） */
  function redirectOk(url) {
    try {
      var u = new URL(String(url));
      return u.protocol === 'https:' && OK_HOSTS.indexOf(u.hostname) >= 0 && u.port === '' && !u.username && !u.password;
    } catch (e) {
      return false;
    }
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = { redirectOk: redirectOk, OK_HOSTS: OK_HOSTS };
  if (typeof document === 'undefined' || !root.BEYOND_ADMIN) return;

  var CFG = root.BEYOND_ADMIN;
  var sb = root.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey);
  var KEY = 'beyond-connect-authorization-id';
  var box = document.getElementById('connect');

  (function markEnv() {   // 開発用の印（app.js と同じ）
    if (!CFG.envLabel) return;
    document.body.classList.add('is-dev');
    document.title = '【' + CFG.envLabel + '】' + document.title;
    var bar = document.createElement('div');
    bar.className = 'devbar';
    bar.textContent = 'これは' + CFG.envLabel + '（練習用）の画面です。ここで入れた内容は、本番には入りません。';
    document.body.insertBefore(bar, document.body.firstChild);
  })();

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = String(text);
    return e;
  }
  function clear() { var h = box.querySelector('h1'); while (h && h.nextSibling) box.removeChild(h.nextSibling); }
  function msg(kind, text) { var m = el('div', 'msg ' + kind, text); box.appendChild(m); return m; }
  function button(label, cls, onclick) { var b = el('button', 'btn ' + (cls || ''), label); b.type = 'button'; b.onclick = onclick; return b; }

  var q = new URLSearchParams(location.search);
  var id = q.get('authorization_id') || '';
  if (id) { try { sessionStorage.setItem(KEY, id); } catch (e) { /* 使えなくても続ける */ } }
  else { try { id = sessionStorage.getItem(KEY) || ''; } catch (e) { id = ''; } }

  function done() { try { sessionStorage.removeItem(KEY); } catch (e) { /* なし */ } }
  function go(url) {
    if (!redirectOk(url)) { clear(); msg('err', '戻り先が Claude（claude.ai・claude.com）ではないため、進みませんでした。この画面を閉じて、MonoSuke 蒲澤へご連絡ください。'); return; }
    done();
    location.href = url;
  }
  function login() {
    var back = location.origin + location.pathname + '?authorization_id=' + encodeURIComponent(id);
    sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: back, queryParams: { prompt: 'select_account' } } });
  }
  function switchAccount() { sb.auth.signOut().then(login, login); }

  function intro() {
    var c = el('div', 'card');
    c.appendChild(el('div', '', 'つなぐと、Claude から次のことを頼めるようになります（中身は運営の画面と同じ処理です）。'));
    var ul = el('ul');
    ['予約の追加・日時変更・キャンセル・期限後欠席', '先生の休み・臨時出勤を入れる・消す', '残り回数の調整'].forEach(function (t) { ul.appendChild(el('li', '', t)); });
    c.appendChild(ul);
    c.appendChild(el('div', '', 'Claude は、実行の前に必ず試して、内容を見せてから「はい」を聞きます。'));
    return c;
  }

  function renderLogin() {
    clear();
    box.appendChild(intro());
    msg('info', 'はじめに、運営の画面と同じ Google アカウントでログインしてください。');
    var row = el('div', 'row');
    row.appendChild(button('Google でログイン', 'google', login));
    box.appendChild(row);
  }

  function renderDetails(session, d) {
    clear();
    var client = d.client || {};
    var appName = client.name || client.client_name || d.client_name || '（名前のないアプリ）';
    var redirect = d.redirect_uri || d.redirect_url || '';
    var c = el('div', 'card');
    var head = el('div', '');
    head.appendChild(el('span', 'app', appName));
    head.appendChild(el('span', '', ' が、ビヨンドの予約システムにつなごうとしています。'));
    c.appendChild(head);
    c.appendChild(el('div', 'small', '戻り先：' + redirect));
    box.appendChild(c);
    box.appendChild(intro());
    var email = session && session.user && session.user.email ? session.user.email : '';
    var who = el('div', 'who', 'ログイン中：' + email + '　');
    var sw = el('a', '', '別のアカウントに変える');
    sw.href = '#'; sw.onclick = function (ev) { ev.preventDefault(); switchAccount(); };
    who.appendChild(sw);
    box.appendChild(who);
    if (!redirectOk(redirect)) {
      msg('err', '戻り先が Claude（claude.ai・claude.com）ではありません。許可しないでください。この画面を閉じて、MonoSuke 蒲澤へご連絡ください。');
      return;
    }
    var row = el('div', 'row');
    var yes = button('Claude に、予約の操作を許可する', '', function () {
      yes.disabled = true; no.disabled = true;
      sb.auth.oauth.approveAuthorization(id, { skipBrowserRedirect: true }).then(function (r) {
        if (r.error) { yes.disabled = false; no.disabled = false; msg('err', '許可できませんでした：' + (r.error.message || r.error)); return; }
        go(r.data && (r.data.redirect_url || r.data.redirect_to));
      });
    });
    var no = button('やめる', 'sub', function () {
      yes.disabled = true; no.disabled = true;
      sb.auth.oauth.denyAuthorization(id, { skipBrowserRedirect: true }).then(function (r) {
        if (r.error) { yes.disabled = false; no.disabled = false; msg('err', 'うまくいきませんでした：' + (r.error.message || r.error)); return; }
        go(r.data && (r.data.redirect_url || r.data.redirect_to));
      });
    });
    row.appendChild(yes); row.appendChild(no);
    box.appendChild(row);
  }

  function load(session) {
    if (!sb.auth.oauth || typeof sb.auth.oauth.getAuthorizationDetails !== 'function') { clear(); msg('err', 'この画面の部品が古いため、つなげません。MonoSuke 蒲澤へご連絡ください。'); return; }
    sb.auth.oauth.getAuthorizationDetails(id).then(function (r) {
      if (r.error) { clear(); msg('err', 'つなぐ手続きを読めませんでした（時間がたって切れたかもしれません）。Claude の画面から、もう一度つなぎ直してください。'); return; }
      var d = r.data || {};
      if (d.redirect_url && !d.client && !d.redirect_uri) { go(d.redirect_url); return; }   // すでに許可済み
      renderDetails(session, d);
    });
  }

  var loading = document.getElementById('loading');
  if (loading) loading.parentNode.removeChild(loading);
  if (!id) { msg('err', 'この画面は、Claude からつなぐときに開く画面です。Claude の「コネクタ」の画面から、もう一度つないでください。'); return; }
  sb.auth.getSession().then(function (r) {
    var session = r && r.data ? r.data.session : null;
    if (!session) renderLogin(); else load(session);
  });
})(typeof window !== 'undefined' ? window : this);
