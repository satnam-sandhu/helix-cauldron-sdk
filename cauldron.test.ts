import assert from "node:assert/strict"
import test from "node:test"

import {
  DEFAULT_INGEST_URL,
  collectBody,
  createClient,
  resolveIngestUrl,
  scrubProperties,
  scrubUserId,
} from "./cauldron.ts"

test("init does not call the network and exposure uses $exposure", async () => {
  const bodies: string[] = []
  const client = createClient({
    key: "hx_live_example",
    host: "http://ingest.test",
    anonymousId: "anon-test",
    flushMs: 60_000,
    transport: async (_url, init) => {
      bodies.push(init.body)
      return { status: 202, json: async () => ({}) }
    },
  })
  assert.equal(client.sends, 0)
  client.track("signup", { plan: "pro" })
  client.identify("user-9", { plan: "pro" })
  client.exposure("exp_1", "treatment")
  assert.equal(client.sends, 0)
  await client.flush()
  assert.equal(client.sends, 1)
  const body = JSON.parse(bodies[0])
  assert.equal(body.batch.length, 3)
  assert.equal(body.batch[0].type, "track")
  assert.equal(body.batch[0].event, "signup")
  assert.equal(body.batch[0].anonymous_id, "anon-test")
  assert.equal(body.batch[1].type, "identify")
  assert.equal(body.batch[1].user_id, "user-9")
  assert.equal(body.batch[2].event, "$exposure")
  assert.equal(body.batch[2].experiment_id, "exp_1")
  assert.equal(body.batch[2].variant, "treatment")
  assert.ok(body.sent_at)
  assert.deepEqual(JSON.parse(JSON.stringify(collectBody(body.batch, body.sent_at))), body)
})

test("a 429 waits for retry_after", async () => {
  let calls = 0
  const client = createClient({
    key: "hx_live_example",
    host: "http://ingest.test",
    anonymousId: "anon-test",
    flushMs: 60_000,
    transport: async () => {
      calls += 1
      if (calls === 1) return { status: 429, json: async () => ({ retry_after: 0 }) }
      return { status: 202, json: async () => ({}) }
    },
  })
  client.track("signup")
  await client.flush()
  assert.equal(calls, 2)
})

test("drops personal-data keys and keeps product facts", () => {
  const clean = scrubProperties({
    email: "founder@example.com",
    Phone: "+91 98765 43210",
    first_name: "Satnam",
    plan: "pro",
    seats: 4,
  })
  assert.deepEqual(clean, { plan: "pro", seats: 4 })
})

test("caps runaway values", () => {
  const long = "x".repeat(900)
  const clean = scrubProperties({ note: long })
  assert.equal(String(clean.note).length, 512)
})

test("a user id is never an email or a phone number", () => {
  assert.equal(scrubUserId("usr_123"), "usr_123")
  assert.equal(scrubUserId("  "), undefined)
  assert.equal(scrubUserId("founder@example.com"), undefined)
  assert.equal(scrubUserId("+91 98765 43210"), undefined)
  assert.equal(scrubUserId("9876543210"), undefined)
})

test("collect body is scrubbed on the way out", () => {
  const body = collectBody([
    {
      event_id: "e1",
      type: "identify",
      timestamp: "2026-01-01T00:00:00.000Z",
      anonymous_id: "anon",
      user_id: "founder@example.com",
      person_properties: { email: "founder@example.com", plan: "pro" },
    },
    {
      event_id: "e2",
      type: "track",
      timestamp: "2026-01-01T00:00:00.000Z",
      anonymous_id: "anon",
      event: "project_created",
      properties: { email: "founder@example.com", project_id: "p1" },
    },
  ])
  assert.equal(body.batch[0].user_id, undefined)
  assert.deepEqual(body.batch[0].person_properties, { plan: "pro" })
  assert.deepEqual(body.batch[1].properties, { project_id: "p1" })
})

function withHost(value: string | undefined, fn: () => unknown) {
  const previous = process.env.CAULDRON_HOST
  try {
    if (value === undefined) delete process.env.CAULDRON_HOST
    else process.env.CAULDRON_HOST = value
    return fn()
  } finally {
    if (previous === undefined) delete process.env.CAULDRON_HOST
    else process.env.CAULDRON_HOST = previous
  }
}

function recorder() {
  const calls: string[] = []
  return {
    calls,
    transport: async (url: string) => {
      calls.push(url)
      return { status: 202, json: async () => ({}) }
    },
  }
}

test("the installed SDK sends to cloud ingest with no host", () => {
  assert.equal(DEFAULT_INGEST_URL, "https://helix-cauldron-ingest.wekan.company")
  assert.equal(withHost(undefined, () => resolveIngestUrl()), DEFAULT_INGEST_URL)
})

test("no host and no environment sends events to the cloud endpoint", async () => {
  const { calls, transport } = recorder()
  await withHost(undefined, async () => {
    const client = createClient({ key: "hx_live_test", transport })
    client.track("project_created")
    await client.flush()
  })
  assert.deepEqual(calls, [`${DEFAULT_INGEST_URL}/v1/collect`])
})

test("createClient host is the override, and a trailing slash is dropped", async () => {
  const { calls, transport } = recorder()
  const client = createClient({ key: "hx_live_test", host: "http://localhost:8091/", transport })
  client.identify("usr_123")
  await client.flush()
  assert.deepEqual(calls, ["http://localhost:8091/v1/collect"])
})

test("CAULDRON_HOST overrides the cloud default when no host is passed", () => {
  assert.equal(
    withHost("https://cauldron.example.test/", () => resolveIngestUrl()),
    "https://cauldron.example.test",
  )
  assert.equal(
    withHost("https://cauldron.example.test", () => resolveIngestUrl("https://explicit.example.test")),
    "https://explicit.example.test",
  )
})
