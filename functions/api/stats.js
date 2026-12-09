/**
 * 聚合统计 API：GET /api/stats
 * 一次返回所有内容的 { slug: { views, comments } }，
 * 供首页 / 列表页 / 专题页的内容卡片批量填充真实阅读数与留言数。
 * views 来自 content_stats（真实计数），comments 来自 comments 表 published 计数；
 * 从未被阅读的内容按 0 返回。
 */

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

export async function onRequestGet({ env }) {
  try {
    const { results } = await env.DB.prepare(
      `SELECT c.slug AS slug,
              COALESCE(s.views, 0) AS views,
              (SELECT COUNT(*) FROM comments cm
                WHERE cm.slug = c.slug AND cm.status = 'published') AS comments
       FROM contents c
       LEFT JOIN content_stats s ON s.slug = c.slug`,
    ).all();
    const map = {};
    for (const row of results ?? []) {
      map[row.slug] = { views: row.views, comments: row.comments };
    }
    return json(map);
  } catch {
    return json({ error: 'stats unavailable' }, 500);
  }
}
