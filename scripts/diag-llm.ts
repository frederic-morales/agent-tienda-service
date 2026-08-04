// Fase 1 del plan: validar que Anthropic responde bien y que el prompt
// caching funciona, antes de invertir tiempo en el resto del proyecto.
//
// Uso: npm run diag:llm
// Requiere solo ANTHROPIC_API_KEY en .env — no depende de WhatsApp ni DB.
import 'dotenv/config'
import Anthropic from '@anthropic-ai/sdk'

const apiKey = process.env.ANTHROPIC_API_KEY
if (!apiKey) {
  console.error('Falta ANTHROPIC_API_KEY en .env (copiá .env.example a .env y completá la key)')
  process.exit(1)
}

const client = new Anthropic({ apiKey })
const model = process.env.ANTHROPIC_MODEL || 'claude-haiku-4-5'

// System prompt "grande" simulando el catálogo embebido de la Fase 3 —
// tiene que superar el mínimo cacheable del modelo (~4096 tokens en
// Haiku/Opus) para que el segundo request muestre cache_read_input_tokens > 0.
const SYSTEM_PROMPT = `Sos Flowy, el asistente de ventas de una tienda online de playeras y tazas personalizadas.
Tu tono es cercano, directo y servicial — nunca insistente ni de venta agresiva.

${'Catálogo de ejemplo (relleno para superar el mínimo cacheable del modelo — en la Fase 3 esto va a ser el catálogo real):\n'.repeat(1) +
  Array.from({ length: 160 }, (_, i) => `- Producto ${i + 1}: playera modelo básica, tallas S-XL, colores negro/blanco/gris, precio Q80.`).join('\n')}

Reglas:
- Respondé siempre en español, de forma breve y clara.
- Si no sabés algo del catálogo, decilo — no inventes precios ni stock.
- Si el cliente quiere hablar con una persona, ofrecé escalar a un humano.`

async function main() {
  console.log(`\n[1/3] Probando respuesta básica con ${model}...`)
  const r1 = await client.messages.create({
    model,
    max_tokens: 512,
    system: [{ type: 'text', text: SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: '¿Tienen playeras negras talla M?' }],
  })
  const text1 = r1.content.find((b) => b.type === 'text')
  console.log('Respuesta:', text1 && 'text' in text1 ? text1.text : '(sin texto)')
  console.log('Uso (request 1 — escribe el cache):', r1.usage)

  console.log(`\n[2/3] Repitiendo el mismo system prompt para verificar prompt caching...`)
  const r2 = await client.messages.create({
    model,
    max_tokens: 512,
    system: [{ type: 'text', text: SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: '¿Y tazas de cerámica tienen?' }],
  })
  const text2 = r2.content.find((b) => b.type === 'text')
  console.log('Respuesta:', text2 && 'text' in text2 ? text2.text : '(sin texto)')
  console.log('Uso (request 2 — debería leer del cache):', r2.usage)

  const cacheHit = (r2.usage.cache_read_input_tokens ?? 0) > 0
  console.log(`\n[3/3] Prompt caching ${cacheHit ? '✅ funcionando' : '❌ NO detectado (cache_read_input_tokens = 0)'}`)
  if (!cacheHit) {
    console.log('   Posibles causas: el system prompt es muy corto (< mínimo cacheable), o pasó más de 5 min entre requests.')
  }
}

main().catch((err) => {
  console.error('Error llamando a Anthropic:', err)
  process.exit(1)
})
