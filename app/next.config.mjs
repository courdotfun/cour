/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // v8 ships large base64 assets we extract to /public; allow modern formats.
  images: {
    formats: ["image/avif", "image/webp"],
  },
  // token link-preview card reads its font + Oink from disk (app/token/[address]/opengraph-image.tsx)
  outputFileTracingIncludes: {
    "/token/[address]/opengraph-image": ["./assets/og/**"],
    "/token/**": ["./assets/og/**"],
  },
  // The chain/data libs are plain TS; nothing to transpile from node_modules.
  async redirects() {
    // Legacy hash routes (#/token/..) are handled client-side (lib/hash-redirect),
    // but provide path-level redirects for any old non-hash aliases here if needed.
    return [
      {
        // Canonical host: www.cour.fun → cour.fun (308 permanent). Done in-app (not
        // a Vercel domain-redirect) so it is version-controlled and survives the
        // project/domain move. `missing` keeps it from touching other hosts
        // (cour-app-beta.vercel.app, previews, localhost).
        source: "/:path*",
        has: [{ type: "host", value: "www.cour.fun" }],
        destination: "https://cour.fun/:path*",
        permanent: true,
      },
    ];
  },
};

export default nextConfig;
