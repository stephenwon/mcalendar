const SENSITIVE_KEY = /password|token|cookie|authorization|secret|hash|email/i;

// 가리는 것은 마지막 방어선이다. 이메일, 이름, 제목, 요청 메시지, 토큰은 처음부터 넘기지 않는다 (원칙 5.16)
export function logEvent(event, data) {
  console.log(JSON.stringify({ event, ...data }, (key, value) => (SENSITIVE_KEY.test(key) ? '***' : value)));
}
