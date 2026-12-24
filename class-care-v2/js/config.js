/* 수업관리 (Class Care) v2.0.1 — 배포 설정 (Supabase)
 * ─────────────────────────────────────────────────────────────
 * ① supabaseUrl      : Supabase Dashboard → Project Settings → API → Project URL
 * ② supabaseAnonKey  : 같은 화면의 anon / publishable key  (공개용 키)
 *                      ※ service_role (secret) 키는 절대 넣지 마세요!
 * ③ appUrl           : 배포 주소 (비워 두면 지금 열린 주소를 그대로 씁니다)
 *
 * 두 값이 비어 있으면 앱을 열었을 때 "Supabase 연결 설정" 안내 화면이 나오고,
 * 그 화면에서 값을 입력해 이 브라우저에만 저장한 뒤 바로 시작할 수도 있습니다.
 */
window.CC = window.CC || {};
CC.config = {
  appVersion: '2.0.1',
  supabaseUrl: 'https://jwazsvbaxnpnjyknvcrk.supabase.co',
  supabaseAnonKey: 'sb_publishable_d4mAW9bcWiqdIm46mRRozQ_jvBNLhLq',
  appUrl: 'https://anisolco.github.io/class-care-v2/'
};
