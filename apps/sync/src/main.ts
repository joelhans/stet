import { syncServer } from './server.ts'

const token = process.env.STET_SYNC_TOKEN ?? ''
const db = process.env.STET_SYNC_DB ?? './stet-sync.db'
const port = Number(process.env.PORT ?? 8080)

const server = syncServer({ db, token })
server.listen(port, () => console.log(`Stet Sync listening on :${port}, storing ${db}`))
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => server.close(() => process.exit(0)))
