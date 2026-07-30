import { env } from '../../config/env.js'
import { logger } from '../../config/logger.js'

const GRAPH_BASE = `https://graph.facebook.com/${env.WHATSAPP_API_VERSION}`

// Envía un mensaje de texto libre. Solo funciona dentro de la ventana de 24h
// desde el último mensaje del usuario — fuera de esa ventana, WhatsApp
// rechaza el envío y hay que usar una plantilla pre-aprobada (Fase 4 del plan).
export async function sendWhatsAppText(to: string, body: string): Promise<void> {
  const url = `${GRAPH_BASE}/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.WHATSAPP_ACCESS_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to,
      type: 'text',
      text: { body },
    }),
  })

  if (!res.ok) {
    const errBody = await res.text()
    logger.error({ status: res.status, errBody, to }, 'fallo al enviar mensaje de WhatsApp')
    throw new Error(`WhatsApp send failed: ${res.status} ${errBody}`)
  }
}
