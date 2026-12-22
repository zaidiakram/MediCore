import type { NextConfig } from "next";

// The browser only talks to this Next.js app. /api/v1/* is forwarded to the Express API,
// so the refresh-token cookie stays same-origin and no CORS is needed.
const backend = process.env.BACKEND_URL ?? "http://localhost:4100";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async rewrites() {
    return [{ source: "/api/v1/:path*", destination: `${backend}/api/v1/:path*` }];
  },
};

export default nextConfig;