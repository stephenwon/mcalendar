import { pool } from '../db.js';
import { parseCategory } from '../domain/validation.js';
import { notFound } from '../errors.js';
import { logEvent } from '../log.js';

// BR-03
export async function createCategory(userId, body) {
  const { name } = parseCategory(body);
  const { rows: [category] } = await pool.query(
    'INSERT INTO categories (owner_id, name) VALUES ($1, $2) RETURNING id, name, is_default AS "isDefault"',
    [userId, name],
  );
  logEvent('category_created', { userId, categoryId: category.id });
  return { ...category, sharedWith: [] };
}

// W-13, D-06
export async function listCategories(userId) {
  const { rows: myCategories } = await pool.query(
    `SELECT c.id, c.name, c.is_default AS "isDefault",
            COALESCE((SELECT json_agg(json_build_object('id', u.id, 'name', u.name) ORDER BY u.id)
                      FROM shares sh
                      JOIN share_requests r ON r.id = sh.share_request_id
                      JOIN users u ON u.id = r.requester_id
                      WHERE sh.category_id = c.id AND sh.status = 'active'), '[]') AS "sharedWith"
     FROM categories c
     WHERE c.owner_id = $1
     ORDER BY c.id`,
    [userId],
  );
  const { rows: sharedCategories } = await pool.query(
    `SELECT c.id, c.name, json_build_object('id', o.id, 'name', o.name) AS owner
     FROM share_requests r
     JOIN shares sh ON sh.share_request_id = r.id AND sh.status = 'active'
     JOIN categories c ON c.id = sh.category_id
     JOIN users o ON o.id = c.owner_id
     WHERE r.requester_id = $1
     ORDER BY o.id, c.id`,
    [userId],
  );
  return { myCategories, sharedCategories };
}

// BR-02, 13: categoryIds에는 중복이 없어야 한다
export async function assertOwnedCategories(db, userId, categoryIds) {
  const { rows } = await db.query(
    'SELECT count(*)::int AS count FROM categories WHERE owner_id = $1 AND id = ANY($2::int[])',
    [userId, categoryIds],
  );
  if (rows[0].count !== categoryIds.length) throw notFound();
}
