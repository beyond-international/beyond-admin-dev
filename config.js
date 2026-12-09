// 公開されても問題のない値だけ置く（anon キーは公開用。データ API は閉じてあり、運営の API は Google ログイン＋許可リストを通らないと何も返さない）
// 2026-12-02：本番と開発用を、開いている URL で切り替える（同じファイルを 2 つのリポジトリに送る）
//   本番    … https://beyond-international.github.io/beyond-admin/
//   開発用  … https://beyond-international.github.io/beyond-admin-dev/ と、手元の localhost
(function () {
  var local = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  var isDev = local || location.pathname.indexOf('/beyond-admin-dev/') === 0;
  var DEV = {
    supabaseUrl: 'https://acmshulzlasrflbjsnhw.supabase.co',
    supabaseAnonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFjbXNodWx6bGFzcmZsYmpzbmh3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODk5ODIzMTAsImV4cCI6MjEwNTU1ODMxMH0.cuYpz5Cm5-X_4YJ_wW8zjlx2EfO5mVEo5CJstUX0K7Q',
    apiUrl: 'https://acmshulzlasrflbjsnhw.supabase.co/functions/v1/admin',
    schoolName: 'ビヨンド',
    liffUrl: 'https://liff.line.me/2011635422-YUCoskrr',   // 生徒の画面の LIFF の URL。スタッフの LINE の紐付けのリンクに使う（2026-10-19）
    envLabel: '開発用',   // これがあると、画面の上に「練習用」の帯が出て、上の帯の色が変わる（app.js の markEnv）
    // メール＋パスワードのログイン欄（手元の PC で開いたときだけ。Edge Function 側も ADMIN_ALLOW_PASSWORD がないと通さない）
    devLogin: local,
  };
  var PROD = {
    supabaseUrl: 'https://kuglcfwyvpksmczbeuyb.supabase.co',
    supabaseAnonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imt1Z2xjZnd5dnBrc21jemJldXliIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTAxNjcxODUsImV4cCI6MjEwNTc0MzE4NX0.9nz0L9EfpEMr9cNPOntYVQE1kCHhkLXqQ3bZ0sGNMQg',
    apiUrl: 'https://kuglcfwyvpksmczbeuyb.supabase.co/functions/v1/admin',
    schoolName: 'ビヨンド',
    liffUrl: 'https://liff.line.me/2013082677-1kOMULv8',   // 本番の LIFF「Beyond レッスン予約」（2026-12-09 作成）。スタッフの LINE の紐付けのリンクに使う
    envLabel: '',
    devLogin: false,
  };
  window.BEYOND_ADMIN = isDev ? DEV : PROD;
})();
