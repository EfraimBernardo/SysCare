'use strict';

const { config, validateEnv } = require('./config/env');
const { checkConnection } = require('./config/db');
const { createApp } = require('./app');

async function start() {
  const { errors, warnings } = validateEnv();

  for (const w of warnings) {
    console.warn(`[SysCare Env Warning] ${w}`);
  }
  if (errors.length > 0) {
    console.error('[SysCare Env Error] Arranque abortado por configuração insegura:');
    for (const e of errors) console.error(`  - ${e}`);
    process.exit(1);
  }

  try {
    await checkConnection();
    console.log('[SysCare DB] Ligação MySQL verificada com sucesso.');
  } catch (err) {
    console.error('[SysCare DB] Falha na ligação ao MySQL:', err.message);
    if (config.isProd) process.exit(1);
  }

  const app = createApp();
  const server = app.listen(config.port, () => {
    console.log(`[SysCare API] Servidor ativo em modo "${config.env}" na porta ${config.port}`);
  });

  const shutdown = (signal) => {
    console.log(`[SysCare API] Sinal ${signal} recebido. A encerrar com segurança...`);
    server.close(() => process.exit(0));
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

start();
