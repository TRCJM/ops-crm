import type { NextConfig } from "next";

// Static export: every page is a client-rendered Firebase app, served from Firebase Hosting.
const config: NextConfig = {
  output: "export",
  trailingSlash: false,
  images: { unoptimized: true },
  transpilePackages: ["@ops/shared"],
};

export default config;
