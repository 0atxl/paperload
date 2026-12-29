# Paperload

Photograph a diagram, check what Gemma 4 recognized, then experiment on the drawing itself. Paperload runs a local model of the system and compares a proposed change under the same load.

## Run locally

Use Node.js 22.12+ and npm. The project has also been built with Node 26.

1. Run `npm ci`.
2. For recognition and diagnosis, create a private local `.dev.vars` file in the project root containing `GEMMA_API_KEY=your_google_api_key`. Add that filename to `.git/info/exclude` in a new clone **before** creating it. Never commit a key or expose it through a Vite variable.
3. Run `npm run build`, then `npm run preview`. Open the local URL printed by Wrangler. Restart preview after changing secrets.

Examples, editing and local repair comparisons work without a key. For hot reload, keep preview running on port 8787 and run `npm run dev` in another terminal. Vite proxies API calls to that Worker.

## Try one experiment

Choose Systems and select **Try example**. At 700 requests per second, Redis serves 80% of reads. Tap Redis to disable it. With fail-open enabled, Postgres now receives all 700 requests per second against a capacity of 250. After its buffer fills, about 64.3% of requests drop.

Select **Diagnose** for Gemma's explanation, or the gauge for a local comparison. Preview tripling Postgres capacity. Apply it and watch the queue drain. Undo restores the previous snapshot.

- **Systems** models read traffic, cache-aside and serial caching, load balancing, finite buffers and failure. Open Edit sketch to inspect assumptions, move nodes or correct connections.
- **Queues** measures people per simulated minute. Try closing a checkout. Fractional values represent aggregate flow.
- **Physics** uses the small-angle pendulum approximation with adjustable length and gravity. The drawing is schematic.
- **Free sketch** preserves other subjects as editable objects and arrows. Ask questions about the drawing without assigning it invented physics.

## How it works

The browser resizes the photo and sends a JPEG to a Cloudflare Worker. The Worker calls Gemma 4 through Google's API using @google/genai. It validates boxes, component types and edges before review. The configured models are gemma-4-31b-it and gemma-4-26b-a4b-it. Availability depends on the Google project.

Diagnosis sends the graph, current readings and recent changes. Follow-up questions also include the resized image when available. Use sketches you are comfortable sending to Google. The app does not persist uploads. The Worker uses a rate limiter and returns uncached responses.

The local simulation advances in fixed 0.1-unit steps. Animated envelopes represent sampled traffic. Comparisons use two copies of the same state, two units of warm-up and ten measured units. Only an approved, supported change can modify the live run. These are educational estimates, not production benchmarks.

## Cloudflare

Review the account and Worker name in wrangler.jsonc before deployment. Configure GEMMA_API_KEY as an encrypted Worker secret, then use `npm run deploy` to build and publish. Verify a fresh upload on the deployed origin and set an appropriate API budget before sharing.
