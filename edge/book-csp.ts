/**
 * Lambda@Edge handler for the guest booking pages (`/book/...`) on CloudFront.
 *
 * On Vercel, `middleware.ts` gave every `/book/...` document a `frame-ancestors`
 * header built from the school's embed allowlist, so a school can put its booking
 * page in an iframe on its own site and nobody else can. CloudFront has no
 * middleware, so this does the same job at the edge, using the SAME module
 * (`src/lib/public-booking-csp.ts`), bundled in. One allowlist rule, not two.
 *
 * Two CloudFront events, one function:
 *   origin-request:  remember the real path, then ask S3 for the SPA shell.
 *   origin-response: look the allowlist up on the API and set the headers.
 *
 * Build (writes the file Terraform deploys, in the infra repo):
 *   npx esbuild edge/book-csp.ts --bundle --platform=node --target=node22 \
 *     --format=esm --outfile=../infra/prod/edge/book-csp/index.mjs
 */
import { bookFrameAncestorsHeader, CONSOLE_FRAME_ANCESTORS } from "../src/lib/public-booking-csp";

type Header = { key?: string; value: string }[];
type CfRequest = { uri: string; headers: Record<string, Header> };
type CfResponse = { status: string; headers: Record<string, Header> };
type CfEvent = {
  Records: { cf: { config: { eventType: string }; request: CfRequest; response?: CfResponse } }[];
};

const PATH_HEADER = "x-aer-book-path";
// Lambda@Edge has no environment variables, so the API origin is spelled out.
const ENV = { PUBLIC_BOOKING_API_ORIGIN: "https://api.aerscheduler.com" };

export async function handler(event: CfEvent): Promise<CfRequest | CfResponse> {
  const cf = event.Records[0].cf;
  const request = cf.request;

  if (cf.config.eventType === "origin-request") {
    request.headers[PATH_HEADER] = [{ key: "X-Aer-Book-Path", value: request.uri }];
    request.uri = "/index.html";
    return request;
  }

  const response = cf.response!;
  const path = request.headers[PATH_HEADER]?.[0]?.value || "/book";
  let csp: string | null = null;
  try {
    csp = await bookFrameAncestorsHeader(new Request(`https://app.aerscheduler.com${path}`), ENV);
  } catch {
    csp = CONSOLE_FRAME_ANCESTORS;
  }
  response.headers["content-security-policy"] = [
    { key: "Content-Security-Policy", value: csp || CONSOLE_FRAME_ANCESTORS },
  ];
  response.headers["cache-control"] = [{ key: "Cache-Control", value: "private, no-store" }];
  response.headers["referrer-policy"] = [{ key: "Referrer-Policy", value: "no-referrer" }];
  // The consent banner's country hint, as middleware.ts set it on every console
  // document. The /book behaviours forward CloudFront-Viewer-Country for this.
  const country = request.headers["cloudfront-viewer-country"]?.[0]?.value;
  if (country && /^[A-Za-z]{2}$/.test(country)) {
    response.headers["set-cookie"] = [
      {
        key: "Set-Cookie",
        value: `aer_country=${country.toUpperCase()}; Path=/; Max-Age=3600; SameSite=Lax; Secure`,
      },
    ];
  }
  return response;
}
