import { pool, withTransaction } from '../db.js';
import { parseApproval, parsePathId, parseShareRequest, parseShareRequestDirection } from '../domain/validation.js';
import { AppError, invalidInput, notFound } from '../errors.js';
import { logEvent } from '../log.js';
import { assertOwnedCategories } from './category-service.js';

const SHARE_REQUEST_SELECT = `
  SELECT r.id,
         json_build_object('id', q.id, 'email', q.email, 'name', q.name) AS requester,
         json_build_object('id', o.id, 'email', o.email, 'name', o.name) AS owner,
         r.message, r.status
  FROM share_requests r
  JOIN users q ON q.id = r.requester_id
  JOIN users o ON o.id = r.owner_id`;
// SQL에 이어 붙이는 컬럼 이름은 이 파일에 적은 값뿐이다 (원칙 5.12)
const DIRECTION_COLUMNS = { received: 'owner_id', sent: 'requester_id' };

const alreadyProcessed = () => new AppError(409, 'SHARE_REQUEST_ALREADY_PROCESSED', '이미 처리된 요청입니다.');

// BR-11, 12
export async function createShareRequest(userId, body) {
  const { ownerEmail, message } = parseShareRequest(body);
  const { rows: [owner] } = await pool.query('SELECT id FROM users WHERE email = $1', [ownerEmail]);
  if (!owner) {
    const text = '가입되지 않은 이메일입니다.';
    throw new AppError(404, 'USER_NOT_FOUND', text, { fields: { ownerEmail: text } });
  }
  if (owner.id === userId) throw invalidInput({ ownerEmail: '자신에게는 요청할 수 없습니다.' });

  const { rows: [created] } = await pool.query(
    'INSERT INTO share_requests (requester_id, owner_id, message) VALUES ($1, $2, $3) RETURNING id',
    [userId, owner.id, message],
  );
  logEvent('share_requested', { userId, shareRequestId: created.id, ownerId: owner.id, status: 'pending' });
  const { rows: [shareRequest] } = await pool.query(`${SHARE_REQUEST_SELECT} WHERE r.id = $1`, [created.id]);
  return shareRequest;
}

export async function listShareRequests(userId, query) {
  const column = DIRECTION_COLUMNS[parseShareRequestDirection(query)];
  const { rows } = await pool.query(`${SHARE_REQUEST_SELECT} WHERE r.${column} = $1 ORDER BY r.id DESC`, [userId]);
  return { shareRequests: rows };
}

// 4.2, BR-13
export async function approveShareRequest(userId, id, body) {
  const shareRequestId = parsePathId(id);
  const categoryIds = parseApproval(body);
  const requesterId = await withTransaction(async (client) => {
    const { rows: [shareRequest] } = await client.query(
      `SELECT requester_id AS "requesterId", status FROM share_requests
       WHERE id = $1 AND owner_id = $2
       FOR UPDATE`,
      [shareRequestId, userId],
    );
    if (!shareRequest) throw notFound();
    if (shareRequest.status !== 'pending') throw alreadyProcessed();
    await assertOwnedCategories(client, userId, categoryIds);
    const { rows: shared } = await client.query(
      `SELECT 1 FROM shares s
       JOIN share_requests r ON r.id = s.share_request_id
       WHERE r.requester_id = $1 AND r.owner_id = $2 AND s.status = 'active' AND s.category_id = ANY($3::int[])
       LIMIT 1`,
      [shareRequest.requesterId, userId, categoryIds],
    );
    if (shared.length > 0) {
      throw new AppError(409, 'CATEGORY_ALREADY_SHARED', '이미 공유 중인 카테고리가 있습니다.');
    }
    await client.query(`UPDATE share_requests SET status = 'approved' WHERE id = $1`, [shareRequestId]);
    await client.query(
      'INSERT INTO shares (share_request_id, category_id) SELECT $1, unnest($2::int[])',
      [shareRequestId, categoryIds],
    );
    return shareRequest.requesterId;
  });
  logEvent('share_request_approved', { userId, shareRequestId, requesterId, categoryIds, status: 'approved' });
}

// 4.2: 승인과 겹쳐도 최종 상태를 덮어쓰지 않게 조건을 UPDATE에 넣는다 (원칙 2.5)
export async function rejectShareRequest(userId, id) {
  const shareRequestId = parsePathId(id);
  const { rowCount } = await pool.query(
    `UPDATE share_requests SET status = 'rejected' WHERE id = $1 AND owner_id = $2 AND status = 'pending'`,
    [shareRequestId, userId],
  );
  if (rowCount === 0) {
    const { rows } = await pool.query(
      'SELECT 1 FROM share_requests WHERE id = $1 AND owner_id = $2',
      [shareRequestId, userId],
    );
    throw rows.length > 0 ? alreadyProcessed() : notFound();
  }
  logEvent('share_request_rejected', { userId, shareRequestId, status: 'rejected' });
}

async function findShares(userId, myColumn, partnerColumn, partnerKey) {
  const { rows } = await pool.query(
    `SELECT s.id, json_build_object('id', u.id, 'name', u.name) AS ${partnerKey},
            json_build_object('id', c.id, 'name', c.name) AS category, s.status
     FROM share_requests r
     JOIN shares s ON s.share_request_id = r.id
     JOIN users u ON u.id = r.${partnerColumn}
     JOIN categories c ON c.id = s.category_id
     WHERE r.${myColumn} = $1
     ORDER BY s.id DESC`,
    [userId],
  );
  return rows;
}

// W-09
export async function listShares(userId) {
  return {
    asOwner: await findShares(userId, 'owner_id', 'requester_id', 'viewer'),
    asViewer: await findShares(userId, 'requester_id', 'owner_id', 'owner'),
  };
}

// 4.3, BR-16
async function endShare(userId, id, myColumn, status) {
  const shareId = parsePathId(id);
  const { rowCount } = await pool.query(
    `UPDATE shares s SET status = $3 FROM share_requests r
     WHERE r.id = s.share_request_id AND s.id = $1 AND r.${myColumn} = $2 AND s.status = 'active'`,
    [shareId, userId, status],
  );
  if (rowCount === 0) {
    const { rows } = await pool.query(
      `SELECT 1 FROM shares s JOIN share_requests r ON r.id = s.share_request_id
       WHERE s.id = $1 AND r.${myColumn} = $2`,
      [shareId, userId],
    );
    throw rows.length > 0 ? new AppError(409, 'SHARE_ALREADY_ENDED', '이미 끝난 공유입니다.') : notFound();
  }
  logEvent(`share_${status}`, { userId, shareId, status });
}

export function cancelShare(userId, id) {
  return endShare(userId, id, 'requester_id', 'cancelled');
}

export function stopShare(userId, id) {
  return endShare(userId, id, 'owner_id', 'stopped');
}
