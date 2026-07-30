import 'dotenv/config'
import postgres from 'postgres'
import { drizzle } from 'drizzle-orm/postgres-js'
import { migrate } from 'drizzle-orm/postgres-js/migrator'

async function main() {
  const databaseUrl = process.env.DATABASE_URL
  if (!databaseUrl) {
    console.error('Falta DATABASE_URL en .env')
    process.exit(1)
  }

  const sql = postgres(databaseUrl, { max: 1 })
  const db = drizzle(sql)

  console.log('Aplicando migraciones...')
  await migrate(db, { migrationsFolder: './drizzle' })
  console.log('Listo.')

  await sql.end()
}

main().catch((err) => {
  console.error('Error aplicando migraciones:', err)
  process.exit(1)
})
