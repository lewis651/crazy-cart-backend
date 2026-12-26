import 'dotenv/config'
import express from 'express'
import helmet from 'helmet'
import adminRouter from './admin.js'
import { initializeAdminAccount } from './adminSetup.js'
import authRouter from './auth.js'
import chatRouter from './chat.js'
import contactRouter from './contact.js'
import ordersRouter from './orders.js'
import { initializeDatabase, pool } from './db.js'

const app = express()
const port = Number(process.env.PORT || 3001)

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error(`Invalid PORT value: ${process.env.PORT}`)
}

app.use(helmet())
app.use(express.json({ limit: '8mb' }))

app.get('/api/health', (_request, response) => {
  response.json({ status: 'ok', databaseConfigured: Boolean(pool) })
})

app.use('/api/auth', authRouter)
app.use('/api/orders', ordersRouter)
app.use('/api/admin', adminRouter)
app.use('/api/contact', contactRouter)
app.use('/api/chat', chatRouter)

app.use('/api', (request, response) => {
  response.status(404).json({
    error: `API route not found: ${request.method} ${request.path}`,
  })
})

app.use((error, _request, response, next) => {
  if (response.headersSent) {
    next(error)
    return
  }

  console.error(error)
  const status = Number.isInteger(error.status) ? error.status : 500
  const message = status >= 400 && status < 500 ? error.message : 'Internal server error'
  response.status(status).json({ error: message })
})

async function start() {
  if (pool) {
    await initializeDatabase()
    await initializeAdminAccount()
  }
  app.listen(port, () => {
    console.log(`CrazyCart API listening on http://localhost:${port}`)
  })
}

start().catch((error) => {
  console.error('Could not start the CrazyCart API.', error)
  process.exitCode = 1
})
