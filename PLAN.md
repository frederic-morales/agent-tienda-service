# Plan — Agente de IA para tienda online (playeras, tazas, etc.)

## Objetivo

Un agente conversacional que atienda por **WhatsApp** (llegando desde anuncios de Meta) a clientes de una tienda online de merchandising (playeras, tazas, etc.), resuelva sus dudas usando la información del catálogo/PDF de la tienda, sostenga conversaciones largas de forma coherente, y **minimice el costo en tokens**. Nos basamos en los patrones aprendidos de `agent-marketplace-service` pero con un alcance mucho más chico: no hay CRM externo, no hay HITL complejo, no hay 8 nodos de un grafo de ventas — empezamos simple y crecemos.

Ubicación de este proyecto: `C:\Users\frederic-cashin\Desktop\proyectos\agent-tienda-service` (carpeta nueva e independiente).

---

## Decisiones tomadas

### 1. Canal: arquitectura multicanal, WhatsApp primero

La empresa quiere poder atender por **WhatsApp y también Messenger/Instagram DM** a futuro. Es viable diseñarlo así desde ya sin pagar mucho costo extra hoy: la idea es separar el **núcleo del agente** (grafo LangGraph, tools, sesión, catálogo) de un **adaptador por canal** que solo traduce el webhook de cada plataforma a un mensaje normalizado (`{channel, externalUserId, text}`) y de vuelta a la llamada de API correspondiente. Es el mismo rol que cumple `ws/chatGateway.ts` en el proyecto marketplace: es un "adaptador" delgado alrededor del mismo `sales/graph.ts` — el día que agreguemos un canal nuevo, no tocamos el agente, solo agregamos otro adaptador.

Meta además comparte bastante infraestructura entre **Messenger e Instagram DM** (ambos llegan como el mismo tipo de webhook "page"/"instagram" en la Graph API), así que agregarlos después de WhatsApp es relativamente barato. **WhatsApp Cloud API tiene un formato de webhook distinto** (objeto `whatsapp_business_account`), así que necesita su propio adaptador desde el principio.

**Decisión de alcance**: diseñamos la abstracción (adaptador de canal + sesión identificada por `(channel, externalUserId)` en vez de solo teléfono) desde la Fase 2, pero **implementamos y lanzamos solo el adaptador de WhatsApp primero** — es el canal principal para "click to WhatsApp ads" de Meta (mejor conversión para producto físico que Messenger/Instagram DM), y así validamos el agente end-to-end en un solo canal antes de multiplicar por tres el trabajo de integración. Messenger/Instagram quedan como adaptadores a agregar en la Fase 6, reusando el mismo núcleo.

Reglas de negocio importantes de WhatsApp a tener en cuenta desde el diseño:
- Fuera de una ventana de **24 horas** desde el último mensaje del usuario, solo podés enviar **plantillas pre-aprobadas** (no texto libre). Si el agente necesita reabrir conversación (ej. seguimiento), tiene que ser vía template.
- Hay que dar de alta un número de WhatsApp Business en Meta Business Manager y crear una app en Meta for Developers con el producto "WhatsApp" (se puede agregar Messenger e Instagram a la misma app más adelante).

### 2. Proveedor de LLM: Anthropic (API directa, sin Azure)

En `agent-marketplace-service` usan Claude vía **Azure AI Foundry** porque ya tenían infraestructura Azure corporativa. Para este proyecto nuevo y chico, ir directo contra la **API de Anthropic** es más simple: menos piezas que configurar (no hace falta un recurso de Azure AI Foundry), y el SDK oficial (`@anthropic-ai/sdk`) da acceso inmediato a *prompt caching*, que es la palanca más importante para "optimizar el uso de tokens" en conversaciones largas.

**Comparativa rápida** (precios cacheados al 2026-06-24, confirmar en [platform.claude.com/docs/en/pricing](https://platform.claude.com/docs/en/pricing) antes de decidir presupuesto final):

| Modelo | Input / Output (por MTok) | Cuándo usarlo acá |
|---|---|---|
| **Claude Haiku 4.5** | $1 / $5 | Modelo por defecto: responde preguntas de catálogo, precios, envíos, tallas — la mayoría del tráfico de una tienda de playeras/tazas es esto. Rápido y barato. |
| **Claude Sonnet 5** | $2 / $10 (precio intro hasta 2026-08-31) | Escalar solo cuando la conversación se pone compleja (negociación, quejas, casos ambiguos) o si Haiku no da la calidad suficiente en pruebas. |

**Por qué no OpenAI u otro proveedor:** no es que esté descartado — OpenAI (gpt-4o-mini y similares) es una alternativa válida y de precio comparable. Se recomienda Anthropic acá principalmente por dos razones concretas y verificables hoy: (1) el *prompt caching* de Anthropic es el mecanismo más directo para el objetivo explícito de "optimizar tokens" en conversaciones largas, y (2) mantener el mismo proveedor/SDK que ya conocen de `agent-marketplace-service` reduce la curva de aprendizaje. Si más adelante quieren comparar costos reales, vale la pena correr el mismo set de conversaciones de prueba contra ambos proveedores.

### 3. Vector DB (fase final): Pinecone

Cambio de postura respecto a la primera versión de este plan (que proponía pgvector "porque el catálogo es chico"): dado que la idea es que la empresa crezca fuerte y que este proyecto se apoya en los patrones de `agent-marketplace-service`, **usamos Pinecone**, igual que el proyecto de referencia (`rag/pinecone.ts`, `embedder.ts`, `projectRetriever.ts`). Dos razones concretas:

1. **Escala sin migración futura**: Pinecone es un servicio gestionado que escala solo (ingesta y búsqueda) sin que tengamos que operar/tunear un índice de Postgres a medida que crece el catálogo y el volumen de consultas. Si la empresa efectivamente crece exponencialmente, evitamos migrar de motor vectorial en medio del crecimiento.
2. **Código de referencia real**: al usar el mismo servicio que el proyecto marketplace, podemos adaptar directamente sus patrones de embeddings + retrieval en vez de armar el equivalente en pgvector desde cero — menos curva de aprendizaje para este proyecto.

El costo extra (un servicio más, en vez de reusar el Postgres que ya vamos a tener para sesiones) se mantiene bajo mientras el catálogo es chico gracias al free tier de Pinecone, así que no hay urgencia de optimizar eso ahora.

---

## La estrategia de "optimizar tokens" (por qué importa cada pieza)

Esto es el hilo conductor de varias fases, así que lo dejamos explícito:

1. **Prompt caching**: el system prompt (instrucciones + tono de marca) y las definiciones de tools se marcan con `cache_control` para que Anthropic las cachee — en una conversación larga, cada turno nuevo solo paga tokens "frescos" por el mensaje nuevo del usuario, no por todo el contexto acumulado.
2. **RAG en vez de "stuffing"**: en lugar de meter el catálogo completo en cada prompt, el agente busca (`search_products`) solo los productos relevantes a la pregunta actual. Esto es justamente para lo que sirve la DB vectorial de la fase 5 — motivo extra para no saltarla aunque venga al final.
3. **Modelo por nivel (tiering)**: Haiku 4.5 por defecto, escalar a Sonnet 5 solo si hace falta.
4. **Recorte de historial**: en conversaciones muy largas, no reenviar el historial completo turno a turno — usar el checkpointer de LangGraph (persiste el estado del lado del servidor) y, si crece mucho, sumarizar turnos viejos en vez de mandarlos completos (patrón `historyTrim.ts` del proyecto marketplace).
5. **Medir**: loguear `usage.input_tokens` / `output_tokens` / `cache_read_input_tokens` de cada respuesta desde el día uno, para tener datos reales y no adivinar.

---

## Fases

### Fase 0 — Este documento ✅

Decisiones de canal, proveedor LLM y vector DB tomadas arriba.

### Fase 1 — Validar el proveedor LLM (spike corto) ✅ Completa

- [x] Crear cuenta en Anthropic Console, generar API key.
- [x] Script chico de prueba (`scripts/diag-llm.ts`, mismo espíritu que el del proyecto marketplace) que mande 2-3 mensajes de ejemplo con Haiku 4.5 y confirme que la respuesta y el tono son aceptables para atención al cliente. Resultado: respuestas correctas y honestas (cuando no sabía algo del catálogo, lo dijo y ofreció escalar a un humano en vez de inventar).
- [x] Probar *prompt caching* en ese mismo script: mandar el mismo system prompt dos veces y verificar `cache_read_input_tokens > 0` en la segunda. Resultado: confirmado — `cache_creation_input_tokens: 5607` en el primer request, `cache_read_input_tokens: 5607` en el segundo (con `input_tokens` bajando a 19). **Aprendizaje**: Haiku 4.5 necesita ~4096 tokens mínimo en el prompt para poder cachear algo — tenerlo en cuenta al armar el catálogo real en la Fase 3.
- [ ] Confirmar precios actuales en la Console (los de la tabla de arriba pueden haber cambiado).

### Fase 2 — Servidor base ("hello world" de WhatsApp)

Objetivo: un bot que recibe un mensaje de WhatsApp y contesta algo fijo, de punta a punta, antes de meterle inteligencia.

- [ ] `npm init` + TypeScript + Fastify (mismo stack que el otro proyecto: familiar y liviano).
- [ ] Dar de alta la app de Meta for Developers → producto WhatsApp → número de prueba.
- [ ] Endpoint `GET /webhooks/whatsapp` para la verificación del webhook (challenge de Meta).
- [ ] Endpoint `POST /webhooks/whatsapp` que recibe el mensaje entrante, valida la firma (`X-Hub-Signature-256`), y responde por la Graph API con un texto fijo ("Hola, recibí tu mensaje").
- [ ] Exponer el servidor local con `ngrok` (o similar) para que Meta pueda pegarle al webhook mientras desarrollan.
- [ ] Postgres (Neon, Supabase o cualquier Postgres gestionado con capa gratuita) + Drizzle ORM: tablas mínimas `conversations` (identificada por `channel` + `external_user_id`, no solo teléfono — para no tener que migrar el esquema cuando agreguemos Messenger/Instagram) y `messages`.
- [ ] Definir el "mensaje normalizado" (`{channel, externalUserId, text}`) que el adaptador de WhatsApp produce y que el core del agente consume — es el contrato que va a permitir agregar adaptadores nuevos sin tocar el agente.

**Criterio de éxito de esta fase**: le escribís al número de WhatsApp de prueba desde tu celular y el bot contesta.

### Fase 3 — Agente conversacional (sin RAG todavía)

- [ ] Definir el catálogo inicial "a mano" (JSON o markdown corto con los productos, precios, tallas, tiempos de envío) — como es chico, entra directo en el system prompt por ahora.
- [ ] Integrar LangGraph.js con un grafo simple: 1 nodo agente con tool-calling + checkpointer en Postgres (`@langchain/langgraph-checkpoint-postgres`, igual que el proyecto marketplace) para que la conversación persista entre mensajes.
- [ ] Tools mínimas: `get_product_info` (busca en el catálogo embebido), `escalate_to_human` (para casos que el bot no puede resolver).
- [ ] Aplicar `cache_control` al system prompt desde el principio (no esperar a que "haga falta").
- [ ] Loguear tokens de cada turno (tabla simple en Postgres o solo logs).

**Criterio de éxito**: conversación de varios turnos por WhatsApp donde el bot recuerda contexto previo y responde preguntas del catálogo.

### Fase 4 — Pulir integración de WhatsApp

- [ ] Manejar la ventana de 24 horas (detectar cuándo hay que usar template vs. texto libre).
- [ ] Soportar mensajes con imágenes/catálogo de productos (WhatsApp permite mandar tarjetas de producto).
- [ ] Idempotencia: Meta puede reintentar el webhook — evitar procesar el mismo mensaje dos veces.
- [ ] Rate limiting básico por número de teléfono.

### Fase 5 — PDF centralizado → base vectorial (RAG) — la que dejamos de último

- [ ] Preparar el PDF único con toda la info de la tienda (productos, precios, políticas de envío/devolución, tallas, FAQ).
- [ ] Crear índice en Pinecone (namespace propio para este proyecto).
- [ ] Pipeline de ingesta: extraer texto del PDF → chunkear → generar embeddings → subir a Pinecone con metadata (categoría, sección) — mismo patrón que `rag/embedder.ts` + `rag/pinecone.ts` del proyecto marketplace.
- [ ] Reemplazar el catálogo embebido del prompt (fase 3) por una tool `search_products` que hace búsqueda semántica sobre Pinecone y devuelve solo los chunks relevantes.
- [ ] Script de re-sync cuando el PDF se actualice (mismo patrón que `ragSyncService.ts` del proyecto marketplace, pero mucho más simple).

**Por qué de último tiene sentido**: para probar el flujo conversacional y de WhatsApp no hace falta RAG todavía — el catálogo chico cabe en el prompt. Construir RAG antes de tener el resto funcionando agrega complejidad sin poder validar nada end-to-end.

### Fase 6 — Extras (después de tener todo lo anterior funcionando)

- [ ] **Adaptadores de Messenger e Instagram DM**, reusando el mismo core del agente y el mismo esquema de sesión `(channel, externalUserId)` definido en la Fase 2 — no debería requerir tocar el grafo ni las tools.
- [ ] Handoff a humano cuando el bot no puede resolver (marcar conversación como "manual", notificar por algún canal).
- [ ] Métricas: mensajes por día, tokens gastados, tasa de escalamiento a humano.
- [ ] Deploy a un hosting real (Render, Railway, Fly.io — todos tienen capa gratuita/barata y HTTPS automático, lo que necesita el webhook de Meta).

---

## Próximo paso inmediato sugerido

Empezar por la **Fase 1** (spike de LLM, 30-60 min) y la **Fase 2** (servidor base + webhook de WhatsApp) — son cortas, dan una base real para iterar, y validan las dos piezas más riesgosas (¿el modelo responde bien? ¿el webhook de Meta funciona?) antes de invertir tiempo en el resto.
