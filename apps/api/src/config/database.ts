// apps/api/src/config/database.ts
// Gerencia a conexão com o MongoDB Atlas via Mongoose.
// O servidor não sobe sem banco — se a conexão falhar, o processo encerra.

import mongoose from 'mongoose';
import { env } from './env';
import { describeErrorForLog } from '../utils/logSafety.utils';
import { logger } from '../utils/logger';

export async function connectDatabase(): Promise<void> {
  try {
    const conn = await mongoose.connect(env.MONGODB_URI, {
      // Reconexão automática habilitada por padrão no Mongoose 8+
      serverSelectionTimeoutMS: 10_000, // 10s para selecionar servidor
      socketTimeoutMS: 45_000,          // 45s para operações
    });

    logger.info('db/connection', `✅  MongoDB conectado: ${conn.connection.name} (${conn.connection.host})`);
  } catch (error) {
    logger.error('db/connection', '❌  Falha ao conectar com o MongoDB:', describeErrorForLog(error, { includeMessage: true }));
    process.exit(1);
  }

  // Eventos de conexão — úteis para monitorar drops em produção
  mongoose.connection.on('disconnected', () => {
    logger.warn('db/connection', '⚠️   MongoDB desconectado. Reconectando…');
  });

  mongoose.connection.on('reconnected', () => {
    logger.info('db/connection', '✅  MongoDB reconectado.');
  });

  mongoose.connection.on('error', err => {
    logger.error('db/connection', '❌  Erro na conexão MongoDB:', describeErrorForLog(err, { includeMessage: true }));
  });
}
