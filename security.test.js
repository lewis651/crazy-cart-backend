import assert from 'node:assert/strict'
import test from 'node:test'
import { requireAdmin } from './security.js'

test('only users with an admin role can pass admin authorization', () => {
  let nextCalled = false
  const authorized = requireAdmin(
    { authUser: { role: 'admin' } },
    { status() { return this }, json() { throw new Error('Authorized users must not receive an error.') } },
    () => { nextCalled = true },
  )
  assert.equal(authorized, undefined)
  assert.equal(nextCalled, true)

  let status
  let responseBody
  nextCalled = false
  requireAdmin(
    { authUser: { role: 'customer' } },
    {
      status(code) { status = code; return this },
      json(body) { responseBody = body },
    },
    () => { nextCalled = true },
  )
  assert.equal(status, 403)
  assert.equal(responseBody.error, 'Administrator access is required.')
  assert.equal(nextCalled, false)
})

test('users without an authenticated account are denied admin access', () => {
  let status
  requireAdmin(
    {},
    { status(code) { status = code; return this }, json() {} },
    () => { throw new Error('Unauthenticated users must not be authorized.') },
  )
  assert.equal(status, 403)
})
