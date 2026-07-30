import { eq, and } from 'drizzle-orm'
import { db } from '../db/client.js'
import { conversations, messages, type Conversation } from '../db/schema.js'
import type { Channel } from '../channels/types.js'

export const conversationService = {
  async findOrCreate(channel: Channel, externalUserId: string): Promise<Conversation> {
    const existing = await db
      .select()
      .from(conversations)
      .where(and(eq(conversations.channel, channel), eq(conversations.externalUserId, externalUserId)))
      .limit(1)

    if (existing[0]) return existing[0]

    const [created] = await db.insert(conversations).values({ channel, externalUserId }).returning()
    return created
  },

  async touch(conversationId: string): Promise<void> {
    await db.update(conversations).set({ lastActivityAt: new Date() }).where(eq(conversations.id, conversationId))
  },

  async appendMessage(params: {
    conversationId: string
    role: 'user' | 'assistant' | 'system'
    content: string
    tokensIn?: number
    tokensOut?: number
  }) {
    const [saved] = await db.insert(messages).values(params).returning()
    return saved
  },
}
