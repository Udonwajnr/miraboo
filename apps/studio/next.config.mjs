// The browser only ever talks to this origin. /api is forwarded to the Express API, so the session
// cookie and CSRF token work without any cross-origin settings.
const API_URL = process.env.API_URL ?? "http://localhost:4000";

/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ["@mirabo/exercises"],
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${API_URL}/api/:path*` }];
  },
};

export default nextConfig;
