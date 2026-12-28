import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@napi-rs/canvas", "@electric-sql/pglite", "pg", "@resvg/resvg-js", "satori", "puppeteer-core", "@sparticuz/chromium"],
  outputFileTracingIncludes: {
    "/*": ["./src/lib/cards/fonts/**", "./content/copy/messages.en.json", "./content/copy/variants.en.json", "./cards/v5/**"],
  },
};

export default nextConfig;
