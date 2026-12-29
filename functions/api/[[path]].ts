import type { Fetcher, PagesFunction } from "@cloudflare/workers-types";

export const onRequest: PagesFunction<{ PAPERLOAD_API: Fetcher }> = ({
  request,
  env,
}) => env.PAPERLOAD_API.fetch(request);
