// 본문, 헤더, 쿼리 문자열은 남기지 않는다 (원칙 5.16)
export function requestLog(req, res, next) {
  const { method, path } = req;
  const startedAt = performance.now();
  res.on('close', () => {
    console.log(JSON.stringify({
      method,
      path,
      status: res.statusCode,
      durationMs: Math.round(performance.now() - startedAt),
      userId: req.userId ?? null,
      stack: res.locals.stack,
    }));
  });
  next();
}
