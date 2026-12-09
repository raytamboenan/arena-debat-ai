import type { NextConfig } from "next";

const basePath = process.env.NEXT_PUBLIC_BASE_PATH?.replace(/\/+$/, "") || "";

const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: true,
  basePath: basePath || undefined,
  images: {
    unoptimized: true,
  },
  allowedDevOrigins: [
    "localhost",
    "*.localhost",
    "**.localhost",
    "127.0.0.1",
    "*.google.com",
    "**.google.com",
    "*.googleusercontent.com",
    "**.googleusercontent.com",
    "*.usercontent.goog",
    "**.usercontent.goog",
    "*.cloudworkstations.dev",
    "**.cloudworkstations.dev",
    "*.antigravity.dev",
    "**.antigravity.dev",
  ],
};

export default nextConfig;
