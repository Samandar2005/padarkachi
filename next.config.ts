import type { NextConfig } from "next";

/**
 * Who may show the admin panel in a frame: the site itself and Telegram Web.
 * The local stand-in for Telegram is added only when it is in use.
 */
function panelFrames(): string {
  const local = /^http:\/\/(?:localhost|127\.0\.0\.1):(\d+)\/?$/.exec(
    process.env.TELEGRAM_API_ROOT?.trim() ?? "",
  );
  return [
    "'self'",
    "https://*.telegram.org",
    ...(local
      ? [`http://localhost:${local[1]}`, `http://127.0.0.1:${local[1]}`]
      : []),
  ].join(" ");
}

const nextConfig: NextConfig = {
  // Data is fetched per request unless a component opts in with "use cache".
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  // Keep `next dev` from generating an AGENTS.md in the project root.
  agentRules: false,
  headers: async () =>
    // Receipts have a stricter policy of their own, which this would replace.
    ["/admin/:path*", "/api/admin/:path((?!receipts/).*)"].map((source) => ({
      source,
      headers: [
        {
          key: "Content-Security-Policy",
          value: `frame-ancestors ${panelFrames()}`,
        },
      ],
    })),
  experimental: { agentUpgrade: false },
};

export default nextConfig;
