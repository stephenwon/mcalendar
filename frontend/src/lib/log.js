const SENSITIVE_KEY = /password|token|cookie|authorization|secret|hash|email/i;

// 화면 로그는 개발 모드에서만 남긴다. 호출은 api.js와 캘린더의 드래그에서만 하고 본문, 이메일, 메시지는 넘기지 않는다 (원칙 5.16)
export function logEvent(event, data) {
  if (!import.meta.env.DEV) return;
  console.log(JSON.stringify({ event, ...data }, (key, value) => (SENSITIVE_KEY.test(key) ? '***' : value)));
}
