import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@napi-rs/canvas", "@electric-sql/pglite", "pg", "@resvg/resvg-js", "satori"],
  outputFileTracingIncludes: {
    "/*": ["./src/lib/cards/fonts/**"],
  },
};

export default nextConfig;
