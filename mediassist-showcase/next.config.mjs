/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  transpilePackages: ["three"],
  images: {
    // The showcase ships its visuals as static files in /public, no remote images.
    unoptimized: true,
  },
};

export default nextConfig;
