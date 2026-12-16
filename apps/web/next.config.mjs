/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ["@alders-hollow/shared"],
  poweredByHeader: false,
  reactStrictMode: true,
  async rewrites() {
    const api = process.env.API_PROXY_TARGET || "http://127.0.0.1:8787";
    return [
      { source: "/api/v1/:path*", destination: `${api}/api/v1/:path*` },
    ];
  },
};

export default nextConfig;
