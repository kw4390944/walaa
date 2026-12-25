import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  images: {
    unoptimized: true,
  },
  // The app moved to tanycard.com: every old address opens the same page there.
  // Temporary (307) on purpose: browsers keep a permanent one, and it could not be undone.
  // sw.js stays, because a service worker file may not be a redirect.
  async redirects() {
    return [
      {
        source: "/:path((?!sw\\.js$).*)",
        has: [{ type: "host", value: ".*\\.vercel\\.app" }],
        destination: "https://tanycard.com/:path",
        permanent: false,
      },
    ];
  },
};

export default nextConfig;
