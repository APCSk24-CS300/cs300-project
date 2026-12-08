import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const nextConfig: NextConfig = {
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  allowedDevOrigins: ['192.168.88.96']
};



/** Locale without routing: the request config is `src/i18n/request.ts` (specs/009-i18n). */
export default createNextIntlPlugin()(nextConfig);
