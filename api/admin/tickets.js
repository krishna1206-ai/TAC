// Support requests from clients, for the signed-in admin.
//   GET    /api/admin/tickets                       -> { tickets: [...] } newest first
//   PATCH  /api/admin/tickets  { id, reply?, status? }  reply to it and/or open/close it
//   DELETE /api/admin/tickets?id=S123456
// The client sees the reply and status under Help & support, and gets a notification.
const { route, fail, str, check } = require('../_lib/app');

const SELECT = `SELECT t.*, u.name AS client_name, u.company AS client_company, u.login AS client_login
  FROM tickets t LEFT JOIN users u ON u.id = t.user_id`;

const shape = t => ({
  id: t.id,
  userId: t.user_id,
  client: t.client_company || t.client_name || 'Deleted client',
  contact: t.client_login || '',
  topic: t.topic,
  shipmentId: t.shipment_id || '',
  message: t.message,
  status: t.status,
  reply: t.reply || '',
  repliedAt: t.replied_at ? Number(t.replied_at) : null,
  at: Number(t.created_at),
});

async function one(db, id) {
  const [t] = await db(`${SELECT} WHERE t.id = $1`, [id]);
  return t ? shape(t) : fail(404, 'not_found');
}

module.exports = route({
  GET: {
    auth: 'admin',
    run: async ({ db }) => ({ tickets: (await db(`${SELECT} ORDER BY t.created_at DESC LIMIT 500`)).map(shape) }),
  },

  PATCH: {
    auth: 'admin',
    run: async ({ db, body }) => {
      const t = await one(db, str(body, 'id', 20));
      if (body.reply !== undefined) {
        const reply = str(body, 'reply', 1000);
        check({ reply: reply.length < 2 ? 'Write a reply' : '' });
        await db('UPDATE tickets SET reply = $1, replied_at = $2 WHERE id = $3', [reply, Date.now(), t.id]);
      }
      if (body.status !== undefined) {
        if (!['open', 'closed'].includes(body.status)) fail(400, 'bad_request', { field: 'status' });
        await db('UPDATE tickets SET status = $1 WHERE id = $2', [body.status, t.id]);
      }
      return { ticket: await one(db, t.id) };
    },
  },

  DELETE: {
    auth: 'admin',
    owner: true,
    run: async ({ db, query }) => {
      const t = await one(db, String(query.id || ''));
      await db('DELETE FROM tickets WHERE id = $1', [t.id]);
      return { deleted: t.id };
    },
  },
});
