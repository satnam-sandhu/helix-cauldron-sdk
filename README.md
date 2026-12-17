# @helix/cauldron

Helix Cauldron client for the browser and for Node. One file, no runtime dependencies.

## Install

```bash
npm install @helix/cauldron
```

## Usage

```ts
import { createClient } from "@helix/cauldron"

const client = createClient({
  key: process.env.CAULDRON_KEY!,
  host: process.env.CAULDRON_HOST,
})

client.track("project_created", { plan: "pro" })
client.identify("usr_123")
client.exposure("exp_1", "treatment")
```

`init` does not call the network. Events are batched and sent to `${host}/v1/collect`.
`host` overrides `CAULDRON_HOST` / `HELIX_CAULDRON_HOST`, which override the hosted
ingest default (`https://helix-cauldron-ingest.wekan.company`).

Personal-data property keys (email, phone, name, address, IP, password, token, etc.)
are dropped before anything is queued, and user ids that look like emails or phone
numbers are removed.

## Test

```bash
npm test
```
