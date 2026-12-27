import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["exceljs", "pdf-lib", "@pdf-lib/fontkit"],
  outputFileTracingIncludes: {
    "/api/webhooks/quote": ["./public/fonts/**/*", "./public/templates/**/*"],
    "/api/webhooks/whatsapp": ["./public/fonts/**/*", "./public/templates/**/*"],
  },
};

export default nextConfig;
