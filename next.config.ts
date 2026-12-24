import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["exceljs", "pdf-lib", "@pdf-lib/fontkit"],
};

export default nextConfig;
