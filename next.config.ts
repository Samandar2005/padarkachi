import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Data is fetched per request unless a component opts in with "use cache".
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  // Keep `next dev` from generating an AGENTS.md in the project root.
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default nextConfig;
