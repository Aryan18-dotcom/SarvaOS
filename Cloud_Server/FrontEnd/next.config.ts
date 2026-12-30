import type { NextConfig } from "next";
const nextConfig: NextConfig = { poweredByHeader: false };
nextConfig.outputFileTracingRoot = process.cwd();
export default nextConfig;
