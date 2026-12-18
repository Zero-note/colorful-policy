// 계정 삭제 페이지의 시험 가능한 로직. 화면(DOM)과 supabase 객체를 직접 쓰지 않는다.
// 브라우저에서는 전역 ColorfulDeleteLogic, 시험(jest)에서는 require로 쓴다.
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ColorfulDeleteLogic = api;
})(typeof self !== 'undefined' ? self : this, function () {
  // 상태: checking(세션 확인 중), signedOut(로그인 전), cancelled(로그인 취소), signInFailed(로그인 오류),
  //       signedIn(로그인함, 확인 창), deleting(삭제 중), done(완료), failed(실패)
  var INITIAL = { status: 'checking' };

  function reduce(state, event) {
    var s = state.status;
    switch (event.type) {
      case 'SESSION':
        if (s !== 'checking') return state;
        return { status: event.hasSession ? 'signedIn' : 'signedOut' };
      case 'SIGN_IN_CANCELLED':
        if (s !== 'checking') return state;
        return { status: 'cancelled' };
      case 'SIGN_IN_FAILED':
        if (s !== 'checking') return state;
        return { status: 'signInFailed' };
      case 'DELETE_CLICK':
        // 이중 클릭 방지: 삭제 중이거나 이미 끝났으면 무시한다.
        if (s === 'signedIn' || s === 'failed') return { status: 'deleting' };
        return state;
      case 'DELETE_OK':
        return s === 'deleting' ? { status: 'done' } : state;
      case 'DELETE_FAIL':
        return s === 'deleting' ? { status: 'failed' } : state;
      case 'DELETE_REAUTH':
        // 다시 로그인해야 삭제된다(서버의 403, 또는 다시 로그인 창을 취소하고 돌아온 때)
        return s === 'deleting' || s === 'checking' ? { status: 'reauth' } : state;
      case 'OTHER_ACCOUNT':
        return s === 'checking' ? { status: 'otherAccount' } : state;
      case 'CANCEL':
        return s === 'signedIn' ? { status: 'signedOut' } : state;
      case 'SIGN_IN_START':
        return s === 'signedOut' || s === 'cancelled' || s === 'signInFailed' || s === 'reauth' || s === 'otherAccount' ? { status: 'checking' } : state;
      default:
        return state;
    }
  }

  // 상태별로 어떤 조각을 보이는지. 안내 3줄(intro)은 로그인 전(signedOut)에만 보인다.
  // 로그인 뒤 삭제 흐름(확인 창, 삭제 중, 완료, 실패)에서는 숨긴다.
  function visibleParts(status) {
    var s = status;
    return {
      intro: s === 'signedOut',
      signInBtn: s === 'signedOut' || s === 'cancelled' || s === 'signInFailed' || s === 'reauth' || s === 'otherAccount',
      status: s === 'checking' || s === 'deleting',
      confirm: s === 'signedIn',
      result: s === 'done' || s === 'failed' || s === 'cancelled' || s === 'signInFailed' || s === 'reauth' || s === 'otherAccount',
      resultBody: s !== 'signInFailed' && s !== 'reauth',
      retryBtn: s === 'failed',
    };
  }

  // 돌아온 주소에서 로그인 결과를 읽는다. 사용자가 Google 창을 닫거나 거절하면 access_denied가 온다.
  function parseAuthReturn(search, hash) {
    var q = new URLSearchParams(search || '');
    var h = new URLSearchParams((hash || '').replace(/^#/, ''));
    var error = q.get('error') || h.get('error');
    var hasCode = !!q.get('code');
    return {
      hasCode: hasCode,
      cancelled: error === 'access_denied',
      otherError: !!error && error !== 'access_denied',
    };
  }

  // delete-account 호출 결과를 성공/실패로 나눈다. 실패 이유는 쓰지 않는다(명세 행 144 5항).
  // 몸체를 보내지 않고 uid도 보내지 않는다(JWT는 supabase 클라이언트가 붙인다).
  async function deleteAccount(client) {
    try {
      var res = await client.functions.invoke('delete-account');
      if (res && res.error) {
        var status = res.error.context && res.error.context.status;
        return status === 403 ? { ok: false, reauth: true } : { ok: false };
      }
      return { ok: true };
    } catch (e) {
      return { ok: false };
    }
  }

  async function isAccountGone(client) {
    try {
      var res = await client.auth.getUser();
      return !!(res && res.error && res.error.code === 'user_not_found');
    } catch (e) {
      return false;
    }
  }

  // 한 번의 삭제 시도. 성공하면 signOut(실패해도 완료로 본다).
  async function runDelete(client) {
    var result = await deleteAccount(client);
    if (result.reauth) return { status: 'reauth' };
    if (!result.ok) {
      // 앞선 시도에서 이미 지워졌으면 완료다. 다시 로그인하게 두면 새 계정이 만들어진다.
      if (!(await isAccountGone(client))) return { status: 'failed' };
    }
    try {
      await client.auth.signOut();
    } catch (e) {
      /* 서버 계정은 이미 지워졌다. 로그아웃 실패는 완료를 막지 않는다. */
    }
    return { status: 'done' };
  }

  // 로그인 시작. redirectTo는 지금 페이지 주소(쿼리·해시 제외).
  async function startSignIn(client, pageUrl) {
    var redirectTo = String(pageUrl).split('#')[0].split('?')[0];
    var res = await client.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: redirectTo },
    });
    return { ok: !(res && res.error) };
  }

  // 돌아온 주소를 처리한다. code가 있으면 supabase가 주소의 code로 세션을 교환하므로,
  // 교환이 끝난(getSession이 돌아온) 뒤에 clearUrl을 부른다. 먼저 지우면 교환이 일어나지 않는다.
  // 반환: 'signedIn' | 'signedOut' | 'signInFailed'
  async function resolveSession(client, back, clearUrl) {
    var got = null;
    try {
      got = await client.auth.getSession(); // code가 있으면 여기서 교환이 끝난다
    } catch (e) {
      got = { error: e };
    }
    if (back && back.hasCode) clearUrl();
    var hasSession = !!(got && got.data && got.data.session);
    if (hasSession) return 'signedIn';
    if (back && back.hasCode) return 'signInFailed'; // code가 있었는데 세션이 없으면 교환 실패
    return 'signedOut';
  }

  return {
    INITIAL: INITIAL,
    resolveSession: resolveSession,
    reduce: reduce,
    visibleParts: visibleParts,
    parseAuthReturn: parseAuthReturn,
    deleteAccount: deleteAccount,
    runDelete: runDelete,
    startSignIn: startSignIn,
  };
});
