import crypto from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import { env } from '../../config/env.js'
import { logger } from '../../config/logger.js'
import { conversationService } from '../../services/conversationService.js'
import { sendWhatsAppText } from './client.js'

interface WhatsAppMessage {
  from: string
  id: string
  type: string
  text?: { body: string }
}

interface WhatsAppWebhookBody {
  object?: string
  entry?: Array<{
    changes?: Array<{
      value?: {
        messages?: WhatsAppMessage[]
      }
      field?: string
    }>
  }>
}

function verifySignature(rawBody: Buffer | undefined, signatureHeader: string | undefined): boolean {
  if (!rawBody || !signatureHeader) return false
  const expected = 'sha256=' + crypto.createHmac('sha256', env.WHATSAPP_APP_SECRET).update(rawBody).digest('hex')
  const sigBuf = Buffer.from(signatureHeader)
  const expBuf = Buffer.from(expected)
  if (sigBuf.length !== expBuf.length) return false
  return crypto.timingSafeEqual(sigBuf, expBuf)
}

export async function registerWhatsAppWebhook(app: FastifyInstance): Promise<void> {
  // Meta llama este endpoint una vez, al configurar el webhook en el panel,
  // para verificar que sos el dueño de la URL.
  app.get('/webhooks/whatsapp', async (req, reply) => {
    const query = req.query as Record<string, string | undefined>
    const mode = query['hub.mode']
    const token = query['hub.verify_token']
    const challenge = query['hub.challenge']

    if (mode === 'subscribe' && token === env.WHATSAPP_VERIFY_TOKEN) {
      logger.info('webhook de WhatsApp verificado por Meta')
      reply.code(200).send(challenge)
      return
    }
    reply.code(403).send('verify_token inválido')
  })

  // Meta llama este endpoint por cada evento (mensaje entrante, cambio de
  // estado, etc). Tiene que responder rápido con 200 o Meta reintenta.
  app.post('/webhooks/whatsapp', async (req, reply) => {
    const signature = req.headers['x-hub-signature-256'] as string | undefined
    if (!verifySignature(req.rawBody, signature)) {
      logger.warn('firma de webhook de WhatsApp inválida — posible request falsificado')
      reply.code(401).send('invalid signature')
      return
    }

    const body = req.body as WhatsAppWebhookBody
    // Nota: no hay dedupe por message.id todavía — Meta puede reintentar el
    // webhook y procesaríamos el mensaje dos veces. Se resuelve en la Fase 4.
    const incomingMessages =
      body.entry?.flatMap((entry) => entry.changes?.flatMap((change) => change.value?.messages ?? []) ?? []) ?? []

    // Respondemos 200 ya — el procesamiento no debería bloquear el ack a Meta.
    reply.code(200).send('EVENT_RECEIVED')

    for (const msg of incomingMessages) {
      if (msg.type !== 'text' || !msg.text?.body) continue

      try {
        const conversation = await conversationService.findOrCreate('whatsapp', msg.from)
        await conversationService.appendMessage({
          conversationId: conversation.id,
          role: 'user',
          content: msg.text.body,
        })
        await conversationService.touch(conversation.id)

        // Fase 2: todavía sin agente — respuesta fija para validar el flujo
        // end-to-end. En la Fase 3 esto se reemplaza por el grafo de LangGraph.
        const reply = `Hola 👋 Recibí tu mensaje: "${msg.text.body}". Todavía estoy en construcción, ¡pronto voy a poder ayudarte de verdad!`
        await sendWhatsAppText(msg.from, reply)
        await conversationService.appendMessage({
          conversationId: conversation.id,
          role: 'assistant',
          content: reply,
        })
      } catch (err) {
        logger.error({ err, from: msg.from }, 'error procesando mensaje de WhatsApp')
      }
    }
  })
}
