// 공개 값만 둔다(서버 주소와 publishable key). service role 키와 비밀 값은 넣지 않는다.
// 이 파일은 자리표시만 둔다. 실제 값이 든 config.js는 저장소에 올리지 않고 배포 때 만든다.
window.COLORFUL_CONFIG = {
  supabaseUrl: "__SUPABASE_URL__",
  supabasePublishableKey: "__SUPABASE_PUBLISHABLE_KEY__"
};
