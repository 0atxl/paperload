# Paperload

**Photograph a system diagram and watch traffic move across your own handwriting.** Take a cache offline, ask Gemma 4 what happened, then test a repair under the same load before you apply it.

Paperload is a notebook for learning how systems fail. You can correct the drawing, change the assumptions and repeat the experiment. The simulation runs in your browser. The numbers are educational estimates.

## Try the Bookshop API without a key

1. Open the **Systems** example. Leave traffic at **700 requests per second** and **Fail-open** on.
2. Tap **Redis** to take it offline. Watch the queue at Postgres fill.
3. Open **Compare changes** with the gauge. Preview **2× capacity** for Postgres, then **3×**. Leave the first change unapplied so both previews start from the same outage.
4. Select **Apply change** on the 3× preview. Watch the queue drain. Select **Undo** to return to the outage.

When Redis serves 80% of reads, only 140 requests reach Postgres each second. With Redis offline, all 700 reach a database that can serve 250. Once the buffer fills, the difference becomes visible.

| Redis offline | Postgres capacity | Served per second | Lost per second | Drop rate |
| --- | ---: | ---: | ---: | ---: |
| Original | 250/s | 250 | 450 | 64.3% |
| Double | 500/s | 500 | 200 | 28.6% |
| Triple | 750/s | 700 | 0 | 0% |

Doubling capacity helps, but the bookshop still loses 200 requests every second. With a key configured, ask Gemma 4 for a diagnosis and compare its suggestion against these alternatives.

## Bring your own sketch

Choose **Clip your sketch** and upload a clear photo with legible labels and arrowheads. If you drop a file on the notebook, select **Send sketch to Gemma 4** to confirm. Gemma 4 reads the image into an editable graph of up to 24 components and 48 directed connections. Check the orientation, component types, connections and assumed capacities. Switch between **Photo** and **Doodle** to inspect the result, then select **Wake up**.

- **Systems** supports read traffic through load balancers, services, caches and databases. Try a cache failure with fail-open enabled, then repeat with it disabled.
- **Queues** models people per simulated minute. Close a checkout and watch the line grow. Fractional rates represent average flow.
- **Pendulum** uses the small-angle approximation. Change length or gravity to explore how the period changes.
- **Free sketch** keeps other drawings editable and supports questions about them. Only supported topologies get a numerical simulation.

## How a repair is tested

1. **Read and review.** The [Cloudflare Worker](worker/index.ts) sends the resized JPEG to Gemma 4 through Google's API and validates the response with Zod. You review the graph before running it.
2. **Run locally.** The [TypeScript engine](src/sim/index.ts) advances traffic in fixed steps. The [renderer](src/scene) draws sampled traffic from the engine's snapshots. No model call is needed for each frame.
3. **Diagnose.** Gemma receives the graph, readings, recent changes and a list of allowed repairs. It can suggest restoring a service or changing capacity. You can also choose a repair locally.
4. **Compare.** The engine copies the current state twice, applies the proposed change to one copy and runs both at the same input rate. After an adaptive warm-up it measures ten simulated seconds for systems or ten simulated minutes for queues. It checks throughput, drops and queue growth. Only **Apply change** alters the live run.

The app uses React, TypeScript and Vite. The Worker calls `gemma-4-31b-it` through `@google/genai`, with `gemma-4-26b-a4b-it` as a fallback for eligible transient failures. Model access depends on your Google project.

## Run locally

Use Node.js 22.19 or newer and npm. From a fresh Git clone, run

```sh
npm ci
npm run build
npm run preview
```

Open the local URL printed by Wrangler. The built-in examples, editing and local comparisons work without an API key.

For photo recognition, diagnosis and follow-up questions, first exclude local secrets from this clone.

```sh
printf '\n.dev.vars*\n' >> .git/info/exclude
```

Create a private `.dev.vars` in the project root with the following entry and restart preview.

```dotenv
GEMMA_API_KEY=your_google_api_key
```

Keep the key in the Worker. Never put it in a `VITE_` variable or commit it.

For hot reload, run `npm run preview -- --port 8787` and `npm run dev` in separate terminals. Vite proxies API requests to that local Worker. Run `npm run typecheck` to check types.

## Data and deployment

Use a sketch you are comfortable sharing with Google. Recognition sends a resized photo. Diagnosis sends structured graph and simulation data. Follow-up questions can include a smaller copy of the photo. Paperload does not persist uploads.

Cloudflare Pages serves the built notebook. Its `/api/*` Function calls the private [API Worker](wrangler.api.jsonc) through the [Pages service binding](wrangler.jsonc). Only the API Worker needs the Google key. It limits requests to 12 per minute per client IP at each Cloudflare location. Set a Google API budget before sharing the link.

For a first deployment, sign in to Cloudflare, check that the project and service names are available in your account, and run these commands from the project root. Enter the key at Wrangler's prompt.

```sh
npm run build
npx wrangler deploy --config wrangler.api.jsonc
npx wrangler secret put GEMMA_API_KEY --config wrangler.api.jsonc
npx wrangler pages project create paperload --production-branch main
npx wrangler pages deploy dist --project-name paperload --branch main
```

For subsequent releases, `npm run deploy` rebuilds the notebook and publishes both the Worker and Pages from the same checkout. Verify a fresh upload and a diagnosis on the deployed origin before sharing it.

Built by [AtulK](https://github.com/0atxl) for Hackcember ’26 at Parul University.
