import 'dotenv/config'
import { z } from 'zod'

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(8010),
  HOST: z.string().default('0.0.0.0'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),

  DATABASE_URL: z.string().url(),

  // Anthropic (API directa, sin Azure — ver Fase 1 del plan)
  ANTHROPIC_API_KEY: z.string().min(1),
  ANTHROPIC_MODEL: z.string().default('claude-haiku-4-5'),
  ANTHROPIC_MODEL_ESCALATION: z.string().default('claude-sonnet-5'),

  // WhatsApp Cloud API (adaptador de canal — ver Fase 2 del plan)
  WHATSAPP_VERIFY_TOKEN: z.string().min(1),
  WHATSAPP_ACCESS_TOKEN: z.string().min(1),
  WHATSAPP_PHONE_NUMBER_ID: z.string().min(1),
  WHATSAPP_APP_SECRET: z.string().min(1),
  WHATSAPP_API_VERSION: z.string().default('v21.0'),

  // Pinecone (RAG — recién se usa en Fase 5, opcional hasta entonces)
  PINECONE_API_KEY: z.string().optional(),
  PINECONE_INDEX: z.string().default('agent-tienda'),
  PINECONE_NAMESPACE: z.string().default('catalogo'),
})

const parsed = EnvSchema.safeParse(process.env)

if (!parsed.success) {
  console.error('Variables de entorno inválidas:', parsed.error.flatten().fieldErrors)
  process.exit(1)
}

export const env = parsed.data
export type Env = z.infer<typeof EnvSchema>

export const hasPinecone = Boolean(env.PINECONE_API_KEY)
