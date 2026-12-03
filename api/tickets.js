// The signed-in client's support requests.
//   GET  /api/tickets  -> { tickets: [...] } newest first
//   POST /api/tickets  { topic, shipmentId, message }
const crypto = require('crypto');
const { route, str, check } = require('./_lib/app');
const { TICKET_TOPICS } = require('./_lib/catalog');

const shape = t => ({
  id: t.id, topic: t.topic, shipmentId: t.shipment_id || '', message: t.message, status: t.status, at: Number(t.created_at),
  reply: t.reply || '', repliedAt: t.replied_at ? Number(t.replied_at) : null, // from TAC (admin panel)
});

module.exports = route({
  GET: {
    run: async ({ db, userId }) => ({
      tickets: (await db('SELECT * FROM tickets WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50', [userId])).map(shape),
    }),
  },
  POST: {
    run: async ({ db, userId, body }) => {
      const message = str(body, 'message', 1000);
      check({ msg: message.length < 10 ? 'Tell us a little more (at least 10 characters)' : '' });
      const topic = TICKET_TOPICS.includes(body.topic) ? body.topic : 'Other';
      // Only link a shipment that belongs to this client.
      const sid = str(body, 'shipmentId', 20);
      const owned = sid ? await db('SELECT id FROM bookings WHERE id = $1 AND user_id = $2', [sid, userId]) : [];
      const now = Date.now();
      for (let i = 0; i < 5; i++) {
        const id = 'S' + crypto.randomInt(100000, 1000000);
        const rows = await db(
          `INSERT INTO tickets (id, user_id, topic, shipment_id, message, status, created_at)
           VALUES ($1, $2, $3, $4, $5, 'open', $6) ON CONFLICT (id) DO NOTHING RETURNING *`,
          [id, userId, topic, owned.length ? sid : null, message, now],
        );
        if (rows.length) return [201, { ticket: shape(rows[0]) }];
      }
      throw new Error('Could not create a ticket id');
    },
  },
});
