import { DatabaseError } from 'pg';
import { AppError, invalidInput } from '../errors.js';

const UNIQUE_VIOLATIONS = {
  users_email_key: ['EMAIL_ALREADY_REGISTERED', 'email', '이미 가입된 이메일입니다.'],
  categories_owner_id_name_key: ['CATEGORY_NAME_DUPLICATED', 'name', '이미 있는 카테고리 이름입니다.'],
  share_requests_one_pending: ['SHARE_REQUEST_ALREADY_PENDING', 'ownerEmail', '이미 요청이 대기 중인 상대입니다.'],
};

function toAppError(error) {
  if (error instanceof AppError) return error;
  if (error.code === '23505' && UNIQUE_VIOLATIONS[error.constraint]) {
    const [code, field, message] = UNIQUE_VIOLATIONS[error.constraint];
    return new AppError(409, code, message, { fields: { [field]: message } });
  }
  // 깨진 JSON, 너무 큰 본문 등 Express가 거부한 요청. 명세에 있는 400으로 모은다
  if (error.status >= 400 && error.status < 500) {
    return invalidInput();
  }
  return new AppError(500, 'INTERNAL_ERROR', '서버 오류가 발생했습니다.');
}

// pg의 메시지에는 입력값이 들어갈 수 있으므로 SQLSTATE와 제약 이름만 남긴다 (원칙 5.16)
function safeStack(error) {
  if (!(error instanceof DatabaseError)) return error.stack;
  return error.stack.replace(error.message, () => `SQLSTATE ${error.code} ${error.constraint ?? ''}`);
}

export function errorHandler(error, req, res, next) {
  const { status, code, message, fields, details } = toAppError(error);
  if (status === 500) res.locals.stack = safeStack(error);
  // Express가 커넥션을 끊는다. 원래 오류를 넘기면 입력값까지 그대로 출력한다
  if (res.headersSent) return next(new Error('응답을 보내는 중에 실패했습니다.'));
  res.status(status).json({ error: { code, message, fields, details } });
}
