import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@napi-rs/canvas", "@electric-sql/pglite", "pg", "@resvg/resvg-js", "satori"],
  outputFileTracingIncludes: {
    "/*": ["./src/lib/cards/fonts/**", "./content/copy/messages.en.json"],
  },
};

export default nextConfig;
