const { Pool } = require('pg');
require('dotenv').config();

const isProduction = process.env.NODE_ENV === 'production';

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: isProduction ? { rejectUnauthorized: process.env.PGSSL_REJECT_UNAUTHORIZED !== 'false' } : false,
  max: Number(process.env.PG_POOL_MAX || (process.env.AWS_LAMBDA_FUNCTION_NAME ? 1 : 10))
});

pool.on('connect', () => {
  console.log('⚡ [Fligo DB] Conexión establecida con PostgreSQL.');
});

pool.on('error', (err) => {
  console.error('❌ [Fligo DB Error] Error inesperado en el pool de conexión:', err);
});

module.exports = {
  query: (text, params) => pool.query(text, params),
  pool
};