'use strict';

const mysql = require('mysql2/promise');
const { config } = require('./env');

let pool = null;

function getPool() {
  if (!pool) {
    const poolOptions = {
      host: config.db.host,
      port: config.db.port,
      user: config.db.user,
      password: config.db.password,
      database: config.db.name,
      waitForConnections: true,
      connectionLimit: config.db.connectionLimit,
      queueLimit: 0,
      timezone: 'Z',
      multipleStatements: false, // Proteção adicional contra SQL injection empilhada
      namedPlaceholders: false,
      charset: 'utf8mb4',
    };
    if (config.db.ssl) {
      poolOptions.ssl = { rejectUnauthorized: true };
    }
    pool = mysql.createPool(poolOptions);
  }
  return pool;
}

// Permite injeção de pool mock apenas em testes automatizados (NODE_ENV=test)
function setTestPool(mockPool) {
  if (!config.isTest) {
    throw new Error('setTestPool só é permitido em NODE_ENV=test.');
  }
  pool = mockPool;
}

async function query(sql, params = []) {
  const [rows] = await getPool().execute(sql, params);
  return rows;
}

async function withTransaction(fn) {
  const conn = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

async function checkConnection() {
  const [rows] = await getPool().query('SELECT 1 AS ok');
  return rows && rows[0] && rows[0].ok === 1;
}

module.exports = {
  getPool,
  setTestPool,
  query,
  withTransaction,
  checkConnection,
};
