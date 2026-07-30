import { pgTable, uuid, text, timestamp, jsonb, integer, index, pgEnum, uniqueIndex } from 'drizzle-orm/pg-core'

// 'messenger' e 'instagram' ya están acá aunque todavía no tengan adaptador
// (Fase 6 del plan) — evita una migración de esquema cuando se agreguen.
export const channelEnum = pgEnum('channel', ['whatsapp', 'messenger', 'instagram'])
export const messageRoleEnum = pgEnum('message_role', ['user', 'assistant', 'system'])

export const conversations = pgTable(
  'conversations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    channel: channelEnum('channel').notNull(),
    // Identificador del usuario en el canal de origen: número de teléfono en
    // WhatsApp, PSID en Messenger/Instagram. La sesión se identifica por
    // (channel, externalUserId), no solo por teléfono — ver Fase 1/6 del plan.
    externalUserId: text('external_user_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    lastActivityAt: timestamp('last_activity_at', { withTimezone: true }).notNull().defaultNow(),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().default({}).notNull(),
  },
  (t) => ({
    channelUserUniq: uniqueIndex('conversations_channel_user_uniq').on(t.channel, t.externalUserId),
  }),
)

export const messages = pgTable(
  'messages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    role: messageRoleEnum('role').notNull(),
    content: text('content').notNull(),
    tokensIn: integer('tokens_in'),
    tokensOut: integer('tokens_out'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({ conversationIdx: index('messages_conversation_idx').on(t.conversationId, t.createdAt) }),
)

export type Conversation = typeof conversations.$inferSelect
export type NewConversation = typeof conversations.$inferInsert
export type Message = typeof messages.$inferSelect
export type NewMessage = typeof messages.$inferInsert
