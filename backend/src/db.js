import 'dotenv/config';
import pg from 'pg';

const { Pool } = pg;



if (!process.env.DATABASE_URL) {
  throw new Error('Falta DATABASE_URL en las variables de entorno');
}

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
});

export async function assertDatabaseConnection() {
  const client = await pool.connect();
  try {
    await client.query('SELECT 1');
  } finally {
    client.release();
  }
}
