import type { FastifyInstance } from 'fastify'
import { sql } from 'drizzle-orm'
import { db } from '../db/client.js'

export async function registerHealthRoutes(app: FastifyInstance): Promise<void> {
  app.get('/health', async () => ({ status: 'ok', service: 'agent-tienda-service' }))

  app.get('/health/db', async (_req, reply) => {
    try {
      await db.execute(sql`select 1 as ok`)
      return { status: 'ok', db: 'reachable' }
    } catch (err) {
      reply.code(503)
      return { status: 'error', db: 'unreachable', message: (err as Error).message }
    }
  })
}
