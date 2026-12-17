export class AppError extends Error {
  constructor(status, code, message, { fields, details } = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
    this.details = details;
  }
}

export function notFound() {
  return new AppError(404, 'NOT_FOUND', '대상을 찾을 수 없습니다.');
}

export function invalidInput(fields) {
  return new AppError(400, 'VALIDATION_FAILED', '입력한 값을 확인하세요.', { fields });
}
