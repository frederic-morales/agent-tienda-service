import Fastify from 'fastify'
import cors from '@fastify/cors'
import { env } from './config/env.js'
import { logger } from './config/logger.js'
import { registerHealthRoutes } from './routes/health.js'
import { registerWhatsAppWebhook } from './channels/whatsapp/webhook.js'
import { queryClient } from './db/client.js'

async function buildApp() {
  // No pasamos la instancia de `logger` (config/logger.ts) directamente acá:
  // el tipo de pino y el que espera Fastify no calzan 1:1 entre versiones.
  // Fastify arma su propio logger interno con la misma config; `logger.ts`
  // se usa aparte, en código que no corre dentro de un request (services, etc).
  const app = Fastify({
    logger: { level: env.LOG_LEVEL },
    disableRequestLogging: env.NODE_ENV === 'production',
  })

  await app.register(cors, { origin: true })

  // Content-type parser custom: guardamos el body crudo (rawBody) para poder
  // validar la firma X-Hub-Signature-256 de Meta antes de confiar en el JSON.
  app.addContentTypeParser('application/json', { parseAs: 'buffer' }, (req, body, done) => {
    req.rawBody = body as Buffer
    try {
      const json = body.length ? JSON.parse(body.toString('utf8')) : {}
      done(null, json)
    } catch (err) {
      done(err as Error, undefined)
    }
  })

  await registerHealthRoutes(app)
  await registerWhatsAppWebhook(app)

  return app
}

async function start(): Promise<void> {
  const app = await buildApp()

  try {
    await app.listen({ host: env.HOST, port: env.PORT })
    logger.info({ port: env.PORT, host: env.HOST }, 'agent-tienda-service escuchando')
  } catch (err) {
    logger.error({ err }, 'fallo al iniciar el servidor')
    process.exit(1)
  }

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, 'apagando servidor')
    try {
      await app.close()
      await queryClient.end({ timeout: 5 })
    } catch (err) {
      logger.error({ err }, 'error durante el apagado')
    } finally {
      process.exit(0)
    }
  }

  process.on('SIGTERM', () => void shutdown('SIGTERM'))
  process.on('SIGINT', () => void shutdown('SIGINT'))
}

void start()
