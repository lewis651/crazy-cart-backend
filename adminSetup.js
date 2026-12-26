import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { pool } from './db.js'

const scrypt = promisify(scryptCallback)
const passwordKeyLength = 64
const scryptOptions = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }

export async function initializeAdminAccount() {
  const name = process.env.ADMIN_NAME?.trim()
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase()
  const password = process.env.ADMIN_PASSWORD
  if (!email && !password) {
    await pool.query("UPDATE users SET role = 'customer' WHERE role = 'admin'")
    return
  }
  if (!email || !password) {
    throw new Error('Set ADMIN_NAME, ADMIN_EMAIL, and ADMIN_PASSWORD together in backend/.env.')
  }
  const adminName = name || 'Khalifa'
  if (adminName.length > 100 || /[\u0000-\u001f\u007f]/.test(adminName)) {
    throw new Error('ADMIN_NAME must be between 1 and 100 printable characters.')
  }
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('ADMIN_EMAIL must be a valid email address.')
  }
  if (password.length < 12 || password.length > 128) {
    throw new Error('ADMIN_PASSWORD must be between 12 and 128 characters.')
  }

  await pool.query("UPDATE users SET role = 'customer' WHERE role = 'admin' AND email <> $1", [email])
  const existing = await pool.query(
    'SELECT id, name, role, password_hash, password_salt FROM users WHERE email = $1',
    [email],
  )
  const existingUser = existing.rows[0]
  if (existingUser?.name === adminName && existingUser.role === 'admin') {
    const existingSalt = Buffer.from(existingUser.password_salt, 'base64url')
    const existingHash = Buffer.from(existingUser.password_hash, 'base64url')
    if (existingSalt.length === 16 && existingHash.length === passwordKeyLength) {
      const candidateHash = await scrypt(password, existingSalt, passwordKeyLength, scryptOptions)
      if (timingSafeEqual(candidateHash, existingHash)) return
    }
  }
  const salt = randomBytes(16)
  const hash = await scrypt(password, salt, passwordKeyLength, scryptOptions)
  const result = await pool.query(
    `INSERT INTO users (name, email, password_hash, password_salt, role)
     VALUES ($1, $2, $3, $4, 'admin')
     ON CONFLICT (email) DO UPDATE SET
       name = EXCLUDED.name,
       password_hash = EXCLUDED.password_hash,
       password_salt = EXCLUDED.password_salt,
       role = 'admin'
     RETURNING id`,
    [adminName, email, hash.toString('base64url'), salt.toString('base64url')],
  )
  await pool.query('DELETE FROM auth_sessions WHERE user_id = $1', [result.rows[0].id])
}
