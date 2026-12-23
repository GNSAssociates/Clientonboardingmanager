import { fileURLToPath } from "node:url";
import path from "node:path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const isCpanelBuild = process.env.CPANEL_BUILD === "1";

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  eslint: { ignoreDuringBuilds: true },
  typescript: { ignoreBuildErrors: true },
  // Workspace packages are shipped as TypeScript source; Next compiles them.
  transpilePackages: ["@gns/config", "@gns/core", "@gns/db", "@gns/ai", "@gns/integrations"],
  // The cPanel standalone host has no `sharp`, so Next's image optimizer errors
  // on every <Image>. Serve images unoptimized — they still display, and this
  // clears the flood of "sharp is required" errors and any related 500s.
  images: { unoptimized: true },
  // Logos hardly ever change: let the browser keep them a day instead of asking again on every page.
  async headers() {
    return [{ source: "/logos/:path*", headers: [{ key: "Cache-Control", value: "public, max-age=86400" }] }];
  },
  // Self-contained server build (server.js + a pruned node_modules) for
  // non-Vercel Node.js hosts (e.g. cPanel). Only enabled for that build (via
  // CPANEL_BUILD=1) — Vercel has its own optimized output and this is left
  // off for it so the existing Vercel deploy is never affected.
  ...(isCpanelBuild ? { output: "standalone" } : {}),
  experimental: {
    // pino and the postgres driver are server-only; keep them out of the bundle.
    // @react-pdf/renderer must stay external so it can load its embedded font
    // metrics from node_modules at runtime (webpack bundling breaks this and
    // causes "Cannot read properties of undefined (reading 'unitsPerEm')").
    serverComponentsExternalPackages: ["pino", "postgres", "@react-pdf/renderer"],
    // cPanel account NPROC (max concurrent processes/threads) is capped at
    // 100 (keep builds well under 80); Next's default build parallelism (one
    // worker thread/process per detected CPU) can push the shared account
    // over that alongside Apache/Passenger/cron. Not applied to the Vercel
    // build, which runs in its own isolated sandbox with no such limit.
    ...(isCpanelBuild ? { cpus: 2, workerThreads: false } : {}),
    // Monorepo: trace from the workspace root so hoisted/workspace deps
    // (packages/db, packages/core, etc.) resolve and are included in the
    // standalone output. In Next 14 this lives under `experimental`.
    ...(isCpanelBuild
      ? {
          outputFileTracingRoot: path.join(__dirname, "../../"),
          // @react-pdf/renderer is externalised, so Next's tracer must be told
          // to physically copy the whole @react-pdf + fontkit tree (and their
          // font metrics) into the standalone bundle for the letter routes;
          // otherwise the runtime import fails with ERR_MODULE_NOT_FOUND.
          outputFileTracingIncludes: {
            "/api/onboarding/links/**": [
              "./node_modules/@react-pdf/**/*",
              "./node_modules/fontkit/**/*",
              "./node_modules/restructure/**/*",
              "../../node_modules/@react-pdf/**/*",
              "../../node_modules/fontkit/**/*",
              "../../node_modules/restructure/**/*",
            ],
          },
        }
      : {}),
  },
};

export default nextConfig;
