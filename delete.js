// 계정 삭제 페이지 화면 연결. 로직은 logic.js, 문구는 명세 v140 행 144 초안 그대로다.
(function () {
  var L = window.ColorfulDeleteLogic;
  var cfg = window.COLORFUL_CONFIG;
  var lang = document.documentElement.lang === 'en' ? 'en' : 'ko';

  var T = {
    ko: {
      checking: '확인하고 있어요',
      deleting: '삭제하고 있어요',
      signInFailedTitle: '로그인하지 못했어요',
      doneNote: '페이지를 닫아도 돼요. Google 계정 설정에서 colorful 연결을 끊을 수 있어요.',
      intro: ['colorful 계정과 서버의 카드를 지워요.', 'Google 로그인으로 본인을 확인해요.', '앱이 설치된 기기에 저장된 카드는 그대로 남아요.'],
      signIn: '로그인',
      confirmTitle: '계정을 삭제할까요?',
      confirmBody: '계정과 동기화한 카드가 모두 지워져요.',
      cancel: '취소',
      del: '삭제',
      doneTitle: '계정을 삭제했어요',
      doneBody: '서버의 계정과 카드를 지웠어요.',
      failTitle: '계정을 삭제하지 못했어요',
      failBody: '잠시 뒤 다시 시도할 수 있어요.',
      retry: '다시 시도',
      cancelledTitle: '로그인을 취소했어요',
      cancelledBody: '계정은 그대로예요. 다시 로그인할 수 있어요.',
    },
    en: {
      checking: 'Checking…',
      deleting: 'Deleting…',
      signInFailedTitle: "Couldn't sign in",
      doneNote: 'You can close this page. You can remove colorful in your Google Account settings.',
      intro: ['This deletes your colorful account and the cards saved on our server.', "Sign in with Google to confirm it's you.", 'Cards saved in the app on your devices stay there.'],
      signIn: 'Sign in',
      confirmTitle: 'Delete account?',
      confirmBody: 'Your account and the cards synced to it will be deleted.',
      cancel: 'Cancel',
      del: 'Delete',
      doneTitle: 'Account deleted',
      doneBody: 'Your account and server cards have been deleted.',
      failTitle: "Couldn't delete your account",
      failBody: 'You can try again in a moment.',
      retry: 'Try again',
      cancelledTitle: 'Sign-in cancelled',
      cancelledBody: 'Your account is unchanged. You can sign in again.',
    },
  }[lang];

  var el = function (id) { return document.getElementById(id); };
  var state = L.INITIAL;
  var client = null;

  function setText(id, text) { el(id).textContent = text; }

  function render() {
    var s = state.status;
    var show = {
      intro: s === 'signedOut' || s === 'signedIn' || s === 'deleting',
      signInBtn: s === 'signedOut' || s === 'cancelled' || s === 'signInFailed',
      status: s === 'checking' || s === 'deleting',
      confirm: s === 'signedIn' || s === 'deleting',
      result: s === 'done' || s === 'failed' || s === 'cancelled' || s === 'signInFailed',
      resultNote: s === 'done',
      resultBody: s !== 'signInFailed',
      retryBtn: s === 'failed',
    };
    Object.keys(show).forEach(function (id) { el(id).hidden = !show[id]; });
    if (s === 'checking') setText('status', T.checking);
    if (s === 'deleting') setText('status', T.deleting);
    el('cancelBtn').disabled = s === 'deleting';
    el('deleteBtn').disabled = s === 'deleting';
    el('retryBtn').disabled = s === 'deleting';
    if (s === 'done') { setText('resultTitle', T.doneTitle); setText('resultBody', T.doneBody); }
    if (s === 'failed') { setText('resultTitle', T.failTitle); setText('resultBody', T.failBody); }
    if (s === 'done') setText('resultNote', T.doneNote);
    if (s === 'signInFailed') { setText('resultTitle', T.signInFailedTitle); setText('resultBody', ''); }
    if (s === 'cancelled') { setText('resultTitle', T.cancelledTitle); setText('resultBody', T.cancelledBody); }
  }

  function dispatch(event) {
    state = L.reduce(state, event);
    render();
  }

  async function onDelete() {
    var before = state.status;
    dispatch({ type: 'DELETE_CLICK' });
    if (state.status !== 'deleting' || before === 'deleting') return; // 이중 클릭 방지
    var r = await L.runDelete(client);
    dispatch({ type: r.status === 'done' ? 'DELETE_OK' : 'DELETE_FAIL' });
  }

  async function onSignIn() {
    dispatch({ type: 'SIGN_IN_START' });
    var r = await L.startSignIn(client, window.location.href);
    if (!r.ok) dispatch({ type: 'SIGN_IN_FAILED' });
  }

  async function onCancel() {
    dispatch({ type: 'CANCEL' });
    try { await client.auth.signOut(); } catch (e) { /* 무시 */ }
  }

  async function init() {
    setText('intro', T.intro.join('\n'));
    setText('signInBtn', T.signIn);
    setText('confirmTitle', T.confirmTitle);
    setText('confirmBody', T.confirmBody);
    setText('cancelBtn', T.cancel);
    setText('deleteBtn', T.del);
    setText('retryBtn', T.retry);
    el('signInBtn').addEventListener('click', onSignIn);
    el('deleteBtn').addEventListener('click', onDelete);
    el('retryBtn').addEventListener('click', onDelete);
    el('cancelBtn').addEventListener('click', onCancel);

    var back = L.parseAuthReturn(window.location.search, window.location.hash);
    if (back.cancelled || back.otherError) {
      // 주소의 error를 지워 새로고침 때 다시 처리하지 않는다. code는 교환이 끝난 뒤에 지운다.
      window.history.replaceState(null, '', window.location.pathname);
    }
    if (back.cancelled) { dispatch({ type: 'SIGN_IN_CANCELLED' }); return; }
    if (back.otherError) { dispatch({ type: 'SIGN_IN_FAILED' }); return; }

    client = window.supabase.createClient(cfg.supabaseUrl, cfg.supabasePublishableKey, {
      auth: { flowType: 'pkce', detectSessionInUrl: true, persistSession: true, autoRefreshToken: true },
    });
    var result = await L.resolveSession(client, back, function () {
      window.history.replaceState(null, '', window.location.pathname); // 교환이 끝난 뒤에 code를 지운다
    });
    if (result === 'signInFailed') dispatch({ type: 'SIGN_IN_FAILED' });
    else dispatch({ type: 'SESSION', hasSession: result === 'signedIn' });
  }

  render();
  init();
})();
