import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { z } from 'zod';
import { env } from './env.js';
import { assertDatabaseConnection, pool } from './db.js';

const app = express();
const PORT = env.PORT || Number(process.env.PORT) || 3001;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: false }));

const allowedOrigins = (process.env.FRONTEND_ORIGIN || 'http://localhost:5173')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

const publicDir = path.resolve(__dirname, '../public');
if (fs.existsSync(publicDir)) {
  app.use(express.static(publicDir));
  app.use((req, res, next) => {
    if (req.method === 'GET' && !req.path.startsWith('/api')) {
      return res.sendFile(path.join(publicDir, 'index.html'));
    }
    next();
  });
}





app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error('Origen no permitido por CORS'));
    },
  })
);

app.use(
  '/api',
  rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 200,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Demasiadas peticiones, intenta en unos minutos.' },
  })
);

app.use(express.json({ limit: '1mb' }));

const PRIORITIES = ['BAJA', 'MEDIA', 'ALTA', 'CRITICA'];
const STATUSES = ['ABIERTO', 'EN_PROGRESO', 'ESPERANDO_INFO', 'RESUELTO', 'CERRADO'];
const CLOSED_OR_RESOLVED = new Set(['RESUELTO', 'CERRADO']);

// =========================
// Esquemas de validación Zod
// =========================

const createTicketSchema = z.object({
  categoryId: z.coerce.number().int().positive(),
  requesterName: z.string().trim().min(2).max(120),
  requesterContact: z.string().trim().max(120).optional().nullable(),
  title: z.string().trim().min(3).max(160),
  description: z.string().trim().min(5).max(4000),
  priority: z.enum(PRIORITIES).optional(),
});

const updateTicketSchema = z
  .object({
    status: z.enum(STATUSES).optional(),
    priority: z.enum(PRIORITIES).optional(),
    assignedTo: z.string().trim().max(120).optional().nullable(),
    actorName: z.string().trim().min(2).max(120).default('Agente Soporte'),
    actorRole: z.enum(['USER', 'SUPPORT', 'SYSTEM']).default('SUPPORT'),
    comment: z.string().trim().min(2).max(2000),
  })
  .refine(
    (data) =>
      data.status !== undefined ||
      data.priority !== undefined ||
      data.assignedTo !== undefined,
    { message: 'Debes enviar al menos un cambio (status, priority o assignedTo)' }
  );

// HU-07: Comentario de seguimiento independiente sin cambiar estado ni prioridad
const createCommentSchema = z.object({
  actorName: z.string().trim().min(2).max(120).default('Agente Soporte'),
  actorRole: z.enum(['USER', 'SUPPORT', 'SYSTEM']).default('SUPPORT'),
  comment: z.string().trim().min(2).max(2000),
});

// HU-09: Alta y edición de categorías operativas
const createCategorySchema = z.object({
  name: z.string().trim().min(2).max(80),
  slug: z.string().trim().min(2).max(50).optional(),
  defaultPriority: z.enum(PRIORITIES).default('MEDIA'),
});

const updateCategorySchema = z
  .object({
    name: z.string().trim().min(2).max(80).optional(),
    defaultPriority: z.enum(PRIORITIES).optional(),
    isActive: z.boolean().optional(),
  })
  .refine(
    (data) =>
      data.name !== undefined ||
      data.defaultPriority !== undefined ||
      data.isActive !== undefined,
    { message: 'Debes enviar al menos un campo (name, defaultPriority o isActive)' }
  );

function slugify(value) {
  return String(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50);
}

function mapPgError(err) {
  if (err?.code === '23505') {
    return {
      httpStatus: 409,
      error: 'Conflicto de registro duplicado (folio, nombre o clave única ya existente)',
    };
  }
  if (err?.code === '23503') {
    return { httpStatus: 400, error: 'Referencia inválida en clave foránea' };
  }
  if (err?.code === '23514' || err?.code === '22P02') {
    return { httpStatus: 400, error: 'Datos inválidos según reglas o tipos de la base de datos' };
  }
  return null;
}

// =========================
// HU-01: Salud de la API
// =========================
app.get('/api/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({
      ok: true,
      service: 'helpdesk-api',
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    res.status(503).json({
      ok: false,
      error: 'Base de datos no disponible',
      detail: err.message,
    });
  }
});

// =========================
// HU-02 y HU-09: Catálogo de categorías
// =========================
app.get('/api/categories', async (req, res, next) => {
  try {
    const includeAll = String(req.query.all) === 'true';

    if (includeAll) {
      const { rows } = await pool.query(`
        SELECT
          c.id,
          c.slug,
          c.name,
          c.default_priority,
          c.is_active,
          c.created_at,
          COUNT(t.id)::int AS ticket_count
        FROM categories c
        LEFT JOIN tickets t ON t.category_id = c.id
        GROUP BY c.id
        ORDER BY c.is_active DESC, c.id ASC
      `);
      return res.json({ categories: rows });
    }

    const { rows } = await pool.query(`
      SELECT id, slug, name, default_priority, is_active
      FROM categories
      WHERE is_active = TRUE
      ORDER BY id ASC
    `);
    res.json({ categories: rows });
  } catch (err) {
    next(err);
  }
});

app.post('/api/categories', async (req, res, next) => {
  const parsed = createCategorySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: 'Datos de categoría inválidos',
      details: parsed.error.flatten(),
    });
  }

  const data = parsed.data;
  const computedSlug = slugify(data.slug || data.name);
  if (!computedSlug || computedSlug.length < 2) {
    return res.status(400).json({
      error: 'No se pudo generar un identificador (slug) válido para la categoría',
    });
  }

  try {
    const { rows } = await pool.query(
      `INSERT INTO categories (slug, name, default_priority, is_active)
       VALUES ($1, $2, $3, TRUE)
       RETURNING id, slug, name, default_priority, is_active, created_at`,
      [computedSlug, data.name, data.defaultPriority]
    );
    res.status(201).json({ category: { ...rows[0], ticket_count: 0 } });
  } catch (err) {
    next(err);
  }
});

app.patch('/api/categories/:id', async (req, res, next) => {
  const categoryId = Number(req.params.id);
  if (!Number.isInteger(categoryId) || categoryId <= 0) {
    return res.status(400).json({ error: 'ID de categoría inválido' });
  }

  const parsed = updateCategorySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: 'Datos de actualización de categoría inválidos',
      details: parsed.error.flatten(),
    });
  }

  const data = parsed.data;
  try {
    const currentRes = await pool.query('SELECT * FROM categories WHERE id = $1', [categoryId]);
    if (currentRes.rowCount === 0) {
      return res.status(404).json({ error: 'Categoría no encontrada' });
    }

    const current = currentRes.rows[0];
    const nextName = data.name ?? current.name;
    const nextPriority = data.defaultPriority ?? current.default_priority;
    const nextIsActive = data.isActive !== undefined ? data.isActive : current.is_active;

    const updatedRes = await pool.query(
      `UPDATE categories
       SET name = $1,
           default_priority = $2,
           is_active = $3
       WHERE id = $4
       RETURNING id, slug, name, default_priority, is_active, created_at`,
      [nextName, nextPriority, nextIsActive, categoryId]
    );

    res.json({ category: updatedRes.rows[0] });
  } catch (err) {
    next(err);
  }
});

// =========================
// HU-03, HU-06 y HU-08: Listado, filtros, responsables y KPIs
// =========================
app.get('/api/tickets', async (req, res, next) => {
  try {
    const { status, priority, categoryId, assigned, q } = req.query;
    const conditions = [];
    const params = [];

    if (status && STATUSES.includes(String(status))) {
      params.push(String(status));
      conditions.push(`t.status = $${params.length}`);
    }
    if (priority && PRIORITIES.includes(String(priority))) {
      params.push(String(priority));
      conditions.push(`t.priority = $${params.length}`);
    }
    if (categoryId && Number.isInteger(Number(categoryId)) && Number(categoryId) > 0) {
      params.push(Number(categoryId));
      conditions.push(`t.category_id = $${params.length}`);
    }
    // HU-08: Filtro de cola por responsable o tickets sin asignar
    if (assigned && String(assigned).trim().length > 0) {
      const assignedValue = String(assigned).trim();
      if (assignedValue === 'unassigned') {
        conditions.push(`(t.assigned_to IS NULL OR BTRIM(t.assigned_to) = '')`);
      } else {
        params.push(assignedValue);
        conditions.push(`LOWER(BTRIM(t.assigned_to)) = LOWER($${params.length})`);
      }
    }
    if (q && String(q).trim().length > 0) {
      params.push(`%${String(q).trim()}%`);
      const idx = params.length;
      conditions.push(
        `(t.folio ILIKE $${idx} OR t.title ILIKE $${idx} OR t.requester_name ILIKE $${idx} OR COALESCE(t.assigned_to, '') ILIKE $${idx})`
      );
    }

    const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const ticketsQuery = `
      SELECT
        t.id,
        t.folio,
        t.category_id,
        c.name AS category_name,
        c.slug AS category_slug,
        t.requester_name,
        t.requester_contact,
        t.title,
        t.description,
        t.priority,
        t.status,
        t.assigned_to,
        t.resolved_at,
        t.created_at,
        t.updated_at
      FROM tickets t
      INNER JOIN categories c ON c.id = t.category_id
      ${whereSql}
      ORDER BY
        CASE t.priority
          WHEN 'CRITICA' THEN 1
          WHEN 'ALTA' THEN 2
          WHEN 'MEDIA' THEN 3
          ELSE 4
        END ASC,
        t.created_at DESC
    `;

    const kpisQuery = `
      SELECT
        COUNT(*) FILTER (WHERE status = 'ABIERTO')::int AS open_count,
        COUNT(*) FILTER (WHERE status IN ('EN_PROGRESO', 'ESPERANDO_INFO'))::int AS in_progress_count,
        COUNT(*) FILTER (WHERE priority IN ('ALTA', 'CRITICA') AND status NOT IN ('RESUELTO', 'CERRADO'))::int AS urgent_count,
        COUNT(*) FILTER (WHERE status IN ('RESUELTO', 'CERRADO'))::int AS resolved_count,
        COUNT(*) FILTER (WHERE (assigned_to IS NULL OR BTRIM(assigned_to) = '') AND status NOT IN ('RESUELTO', 'CERRADO'))::int AS unassigned_count
      FROM tickets
    `;

    const assigneesQuery = `
      SELECT DISTINCT BTRIM(assigned_to) AS name
      FROM tickets
      WHERE assigned_to IS NOT NULL AND BTRIM(assigned_to) <> ''
      ORDER BY name ASC
    `;

    const [ticketsRes, kpisRes, assigneesRes] = await Promise.all([
      pool.query(ticketsQuery, params),
      pool.query(kpisQuery),
      pool.query(assigneesQuery),
    ]);

    res.json({
      tickets: ticketsRes.rows,
      kpis: kpisRes.rows[0],
      assignees: assigneesRes.rows.map((r) => r.name),
    });
  } catch (err) {
    next(err);
  }
});

// =========================
// HU-02: Creación atómica con folio secuencial
// =========================
app.post('/api/tickets', async (req, res, next) => {
  const parsed = createTicketSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Payload inválido', details: parsed.error.flatten() });
  }

  const data = parsed.data;
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const catRes = await client.query(
      'SELECT id, name, default_priority FROM categories WHERE id = $1 AND is_active = TRUE',
      [data.categoryId]
    );
    if (catRes.rowCount === 0) {
      await client.query('ROLLBACK');
      return res
        .status(400)
        .json({ error: 'La categoría seleccionada no existe o está inactiva' });
    }

    const finalPriority = data.priority ?? catRes.rows[0].default_priority;
    const seqRes = await client.query("SELECT nextval('ticket_folio_seq') AS seq_val");
    const folio = `TCK-${String(seqRes.rows[0].seq_val).padStart(4, '0')}`;

    const insertTicketRes = await client.query(
      `INSERT INTO tickets (
        folio, category_id, requester_name, requester_contact, title, description, priority, status
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, 'ABIERTO')
      RETURNING *`,
      [
        folio,
        data.categoryId,
        data.requesterName,
        data.requesterContact || null,
        data.title,
        data.description,
        finalPriority,
      ]
    );

    const ticket = insertTicketRes.rows[0];

    await client.query(
      `INSERT INTO ticket_events (
        ticket_id, event_type, new_status, new_priority, actor_name, actor_role, comment
      )
      VALUES ($1, 'CREATED', $2, $3, $4, 'USER', $5)`,
      [
        ticket.id,
        ticket.status,
        ticket.priority,
        ticket.requester_name,
        `Ticket ${ticket.folio} creado`,
      ]
    );

    await client.query('COMMIT');
    res.status(201).json({
      ticket: { ...ticket, category_name: catRes.rows[0].name },
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

// =========================
// HU-04: Bitácora cronológica de eventos
// =========================
app.get('/api/tickets/:id/events', async (req, res, next) => {
  const ticketId = Number(req.params.id);
  if (!Number.isInteger(ticketId) || ticketId <= 0) {
    return res.status(400).json({ error: 'ID de ticket inválido' });
  }

  try {
    const { rows } = await pool.query(
      `SELECT id, ticket_id, event_type, previous_status, new_status,
              previous_priority, new_priority, actor_name, actor_role, comment, created_at
       FROM ticket_events
       WHERE ticket_id = $1
       ORDER BY created_at ASC, id ASC`,
      [ticketId]
    );
    res.json({ events: rows });
  } catch (err) {
    next(err);
  }
});

// =========================
// HU-07: Comentarios de seguimiento independientes
// =========================
app.post('/api/tickets/:id/comments', async (req, res, next) => {
  const ticketId = Number(req.params.id);
  if (!Number.isInteger(ticketId) || ticketId <= 0) {
    return res.status(400).json({ error: 'ID de ticket inválido' });
  }

  const parsed = createCommentSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: 'Datos del comentario inválidos',
      details: parsed.error.flatten(),
    });
  }

  const data = parsed.data;
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const existsRes = await client.query('SELECT id FROM tickets WHERE id = $1 FOR UPDATE', [
      ticketId,
    ]);
    if (existsRes.rowCount === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Ticket no encontrado' });
    }

    const eventRes = await client.query(
      `INSERT INTO ticket_events (
        ticket_id, event_type, actor_name, actor_role, comment
      )
      VALUES ($1, 'COMMENT_ADDED', $2, $3, $4)
      RETURNING id, ticket_id, event_type, previous_status, new_status,
                previous_priority, new_priority, actor_name, actor_role, comment, created_at`,
      [ticketId, data.actorName, data.actorRole, data.comment]
    );

    const updatedTicketRes = await client.query(
      'UPDATE tickets SET updated_at = NOW() WHERE id = $1 RETURNING updated_at',
      [ticketId]
    );

    await client.query('COMMIT');
    res.status(201).json({
      event: eventRes.rows[0],
      updated_at: updatedTicketRes.rows[0].updated_at,
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

// =========================
// HU-05 y HU-08: Actualización con máquina de estados y asignación
// =========================
app.patch('/api/tickets/:id', async (req, res, next) => {
  const ticketId = Number(req.params.id);
  if (!Number.isInteger(ticketId) || ticketId <= 0) {
    return res.status(400).json({ error: 'ID de ticket inválido' });
  }

  const parsed = updateTicketSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: 'Datos de actualización inválidos',
      details: parsed.error.flatten(),
    });
  }

  const data = parsed.data;
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const currentRes = await client.query('SELECT * FROM tickets WHERE id = $1 FOR UPDATE', [
      ticketId,
    ]);
    if (currentRes.rowCount === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Ticket no encontrado' });
    }

    const current = currentRes.rows[0];
    const nextStatus = data.status ?? current.status;
    const nextPriority = data.priority ?? current.priority;
    const nextAssigned =
      data.assignedTo !== undefined
        ? data.assignedTo && data.assignedTo.trim() !== ''
          ? data.assignedTo.trim()
          : null
        : current.assigned_to;

    const statusChanged = nextStatus !== current.status;
    const priorityChanged = nextPriority !== current.priority;

    if (statusChanged) {
      const ruleRes = await client.query(
        'SELECT requires_comment FROM ticket_status_transitions WHERE from_status = $1 AND to_status = $2',
        [current.status, nextStatus]
      );
      if (ruleRes.rowCount === 0) {
        await client.query('ROLLBACK');
        return res.status(409).json({
          error: `Transición de estado no permitida: ${current.status} -> ${nextStatus}`,
        });
      }
    }

    const nextResolvedAt = CLOSED_OR_RESOLVED.has(nextStatus)
      ? (current.resolved_at ?? new Date().toISOString())
      : null;

    const updatedRes = await client.query(
      `UPDATE tickets
       SET status = $1,
           priority = $2,
           assigned_to = $3,
           resolved_at = $4
       WHERE id = $5
       RETURNING *`,
      [nextStatus, nextPriority, nextAssigned, nextResolvedAt, ticketId]
    );

    const eventType = statusChanged
      ? 'STATUS_CHANGED'
      : priorityChanged
        ? 'PRIORITY_CHANGED'
        : 'COMMENT_ADDED';

    await client.query(
      `INSERT INTO ticket_events (
        ticket_id, event_type, previous_status, new_status, previous_priority, new_priority, actor_name, actor_role, comment
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        ticketId,
        eventType,
        statusChanged ? current.status : null,
        statusChanged ? nextStatus : null,
        priorityChanged ? current.priority : null,
        priorityChanged ? nextPriority : null,
        data.actorName,
        data.actorRole,
        data.comment,
      ]
    );

    await client.query('COMMIT');
    res.json({ ticket: updatedRes.rows[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

// =========================
// Manejo centralizado de errores
// =========================
app.use((err, _req, res, _next) => {
  const mapped = mapPgError(err);
  if (mapped) {
    return res.status(mapped.httpStatus).json({ error: mapped.error });
  }
  console.error('Error no controlado:', err);
  res.status(500).json({ error: 'Error interno del servidor' });
});

assertDatabaseConnection()
  .then(() => {
  app.listen(PORT, '0.0.0.0', () => {
  console.log(`API corriendo en http://0.0.0.0:${PORT}`);
});
  })
  .catch((err) => {
    console.error('No se pudo conectar a Supabase:', err.message);
    process.exit(1);
  });
