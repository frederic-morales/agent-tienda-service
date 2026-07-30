// Contrato normalizado entre los adaptadores de canal (WhatsApp hoy;
// Messenger/Instagram en la Fase 6) y el resto de la app. Un adaptador nuevo
// solo tiene que producir/consumir esta forma — no tocar nada río abajo.
export type Channel = 'whatsapp' | 'messenger' | 'instagram'

export interface NormalizedIncomingMessage {
  channel: Channel
  externalUserId: string
  text: string
}
