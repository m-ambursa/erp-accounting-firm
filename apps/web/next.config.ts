import path from 'node:path';
import type { NextConfig } from 'next';

const api = process.env.API_URL ?? 'http://localhost:4000';
const config: NextConfig = {
  output: 'standalone',
  outputFileTracingRoot: path.join(import.meta.dirname, '../..'),
  poweredByHeader: false,
  agentRules: false,
  reactStrictMode: true,
  // In production the reverse proxy sends /api to the API. This covers development and tests.
  rewrites: async () => [{ source: '/api/:path*', destination: `${api}/api/:path*` }],
};
export default config;
