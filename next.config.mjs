/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: false,
  // pg and the supabase sdk are only used server-side and are optional.
  // Don't let the bundler choke if they're not installed for the demo.
  webpack: (config) => {
    config.externals = config.externals || [];
    config.externals.push("pg-native");
    return config;
  },
};

export default nextConfig;
