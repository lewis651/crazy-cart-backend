import 'dotenv/config'
import pg from 'pg'

const { Pool } = pg

export const pool = process.env.DATABASE_URL
  ? new Pool({
      connectionString: process.env.DATABASE_URL,
      max: 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 5000,
    })
  : null

export async function initializeDatabase() {
  if (!pool) return

  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      name VARCHAR(100) NOT NULL,
      email VARCHAR(254) NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      role VARCHAR(16) NOT NULL DEFAULT 'customer' CHECK (role IN ('customer', 'admin')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await pool.query(`
    ALTER TABLE users ADD COLUMN IF NOT EXISTS role VARCHAR(16) NOT NULL DEFAULT 'customer'
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS auth_sessions (
      id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash CHAR(64) NOT NULL UNIQUE,
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)

  await pool.query(`
    CREATE INDEX IF NOT EXISTS auth_sessions_user_id_idx
    ON auth_sessions (user_id)
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS auth_sessions_expires_at_idx
    ON auth_sessions (expires_at)
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS orders (
      id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      user_id BIGINT NOT NULL REFERENCES users(id),
      request_id UUID NOT NULL,
      payload_hash CHAR(64) NOT NULL,
      contact_name VARCHAR(100) NOT NULL,
      contact_email VARCHAR(254) NOT NULL,
      phone VARCHAR(25) NOT NULL,
      address_line1 VARCHAR(200) NOT NULL,
      address_line2 VARCHAR(100),
      city VARCHAR(100) NOT NULL,
      region VARCHAR(100) NOT NULL,
      postal_code VARCHAR(20) NOT NULL,
      country VARCHAR(100) NOT NULL,
      payment_plan VARCHAR(16) NOT NULL CHECK (payment_plan IN ('full', 'reserve')),
      payment_method VARCHAR(16) NOT NULL CHECK (payment_method IN ('apple_pay', 'bitcoin', 'chime')),
      subtotal_cents BIGINT NOT NULL CHECK (subtotal_cents > 0),
      amount_due_cents BIGINT NOT NULL CHECK (amount_due_cents > 0),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (user_id, request_id)
    )
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS order_items (
      id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      order_id BIGINT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      product_slug VARCHAR(180) NOT NULL,
      product_name VARCHAR(200) NOT NULL,
      quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 99),
      unit_price_cents BIGINT NOT NULL CHECK (unit_price_cents > 0)
    )
  `)

  await pool.query(`
    CREATE INDEX IF NOT EXISTS orders_user_id_created_at_idx
    ON orders (user_id, created_at DESC)
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS customization_requests (
      id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      order_id BIGINT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      user_id BIGINT NOT NULL REFERENCES users(id),
      selected_cart_slugs TEXT[] NOT NULL,
      design_description TEXT NOT NULL,
      design_image BYTEA NOT NULL,
      image_content_type VARCHAR(32) NOT NULL CHECK (image_content_type IN ('image/jpeg', 'image/png', 'image/webp')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS customization_requests_created_at_idx
    ON customization_requests (created_at DESC)
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS contact_submissions (
      id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      name VARCHAR(100) NOT NULL,
      email VARCHAR(254) NOT NULL,
      order_reference VARCHAR(100),
      message TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS contact_submissions_created_at_idx
    ON contact_submissions (created_at DESC)
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS chat_conversations (
      id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (user_id)
    )
  `)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS chat_messages (
      id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      conversation_id BIGINT NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
      sender_role VARCHAR(16) NOT NULL CHECK (sender_role IN ('customer', 'admin')),
      sender_name VARCHAR(100) NOT NULL,
      body VARCHAR(2000) NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS chat_messages_conversation_id_created_at_idx
    ON chat_messages (conversation_id, created_at)
  `)
}
