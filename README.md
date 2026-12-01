# AI Drag Racing

Send the same prompt to several language models and compare time to first token, completion time, and token throughput. Each model gets its own lane with its streamed response. It's meant for quick comparisons rather than controlled benchmarks.

[Live site](https://ai-dragrace.jonathanrreed.com/)

## Run locally

Requires Node.js 24 LTS (`.node-version` pins 24.22.3; 24.11.0+ and Node 26 also work) and Bun 1.4.4 and your own provider API keys. See [package.json](package.json) for dependencies and versions.

```bash
bun install --frozen-lockfile
bun run dev
```

Open `http://localhost:3000`. To test a production build:

```bash
bun run build
bun run start
```

The app uses Next.js, React, TypeScript, Tailwind CSS, and Chart.js. The Pages build statically exports the existing UI and bundles the three existing Fetch API handlers into an application-owned native `_worker.js`. See [the Pages build contract](docs/native-pages.md).

## Run a race

In the sidebar's Racers list, click Add for a provider, enter its API key, and save. The app fetches that provider's available models. Select models, then turn on Enable for race for each provider you want to include.

Choose a mode in Race Settings:

| Mode | Finish condition |
| --- | --- |
| Drag Race | First model to finish wins |
| Chunk Sprint | Receive a fixed number of content chunks (stream events, not tokenizer tokens) |
| Time Trial | Generate as much as possible within a time limit |
| Free Run | Watch completions without an explicit race limit |

Chunk Sprint keeps the legacy internal `token_limit` mode ID and whole-chunk stopping behavior. Chunk sizes vary by provider. A client-limited lane shows chunk counts and browser-synthetic timing; it does not claim edge timing or token throughput. Natural early completions retain their edge metrics.

Set temperature, max tokens, and top-p as needed. The app passes these settings to models that accept them. Current OpenAI, Claude, Gemini, and Kimi models reject or ignore temperature and top-p, so those lanes send max tokens only. Each ready model takes a lane on the strip at the top of the page. Enter a prompt and click Start race. A starting-tree countdown precedes the streaming requests; reduced-motion mode skips it. Starting-tree sound is off until you turn it on from the strip's bar.

During a race the strip shows each lane's progress, a scoreboard, and live standings; Telemetry switches the strip to a pace chart. A finished race prints a timeslip with each lane's timing and output count. Responses shows what each model wrote, with errors and per-lane measurements. Hide failed lanes or collapse responses to compare runs. Charts compares completed runs. Reset clears the race state.

To try the interface without a key, click Run a demo race. Demo timings are simulated and are never saved.

## Providers

You can race OpenAI, Groq, Fireworks, Together, Anthropic, Google Gemini, OpenRouter, Cohere, Mistral, Cerebras, Moonshot AI, and Z.AI. The registry also lists Azure, AWS Bedrock, Perplexity, xAI, DeepSeek, and AI21, but they cannot race yet. Provider capabilities and model availability differ; see [utils/providers.ts](utils/providers.ts).

## Keys and stored settings

API keys live in tab-scoped `sessionStorage`. The app sends them through its Cloudflare edge route when you run or configure that provider. Closing the tab clears them. Current builds also remove keys that older versions left in `localStorage`.

Model and provider selections persist in `localStorage`. No API keys are hard-coded in the repository.

## What the edge routes allow

The `/api` routes serve this site's own pages. Two of them relay a request that carries your key to a provider, and the third returns a fixed list of Bedrock model names. They hold no provider keys, so the server never adds a credential of its own. A made-up key still costs one request to the provider, and the caller gets back what that provider gives anyone without an account: a rejection, or a public list of model names. Requests only go to the provider hosts fixed in the code, never to a URL the caller supplies, and a redirect from a provider is treated as an error.

A POST has to carry this site's `Origin`, which keeps other websites and header-less scripts off the routes. A script can forge that header, so it isn't authentication.

There is no rate limit in the code. Cloudflare Pages has no rate limiting binding, and a counter kept in the worker's memory was tried on a preview deployment. It caught requests that reused one connection and missed the rest: seventy requests on fresh connections all got through. The limit belongs in a Cloudflare rate limiting rule on `/api/`. That rule only covers the custom domain, so the `pages.dev` hostnames need closing off as well.

## Add a provider

Implement a `ProviderService`, register the provider and its `PROVIDERS` configuration, then add an `/api/providers/{id}/completions` route.

| File | Role |
| --- | --- |
| [utils/providers.ts](utils/providers.ts) | Provider registry |
| [utils/providerService.ts](utils/providerService.ts) | Provider interface |
| [utils/apiClient.ts](utils/apiClient.ts) | Client streaming |
| [components/sidebar/ProviderList.tsx](components/sidebar/ProviderList.tsx) | Provider settings UI |
| [pages/index.tsx](pages/index.tsx) | Main page and reducer |

## Credits and license

Built by Jonathan Reed for hello.world consulting. Icons from Lobe Icons and simple-icons. Type: Nebula Sans, JetBrains Mono, Archivo (display, subset), and DSEG7 (scoreboard digits, subset); Archivo and DSEG7 are under the SIL Open Font License, with license files beside the fonts in `public/fonts`.

Licensed under the Functional Source License, Version 1.1, MIT Future License. The source converts to MIT two years after each version is made available. See [LICENSE](LICENSE).
