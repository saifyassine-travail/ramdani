import path from "path"
import { fileURLToPath } from "url"

const __dirname = path.dirname(fileURLToPath(import.meta.url))

const nextConfig = {
  // Pin the workspace root to this folder so Turbopack/Next only scans & watches
  // the frontend — not the whole monorepo (Backend, MobileApp, radiology-ai, db files).
  // This is what was making dev route compilation take 10-20s.
  turbopack: {
    root: __dirname,
  },
  outputFileTracingRoot: __dirname,
  eslint: {
    ignoreDuringBuilds: true,
  },
  typescript: {
    ignoreBuildErrors: true,
  },
  images: {
    unoptimized: false,
    formats: ["image/avif", "image/webp"],
  },
  // Cible du relais côté serveur. 127.0.0.1:8000 ne vaut que si Next tourne
  // NATIVEMENT sur la machine : dans le conteneur next_frontend, 127.0.0.1
  // désigne le conteneur lui-même, pas nginx, et toute requête relayée
  // échouait en ECONNREFUSED — donc une « Internal Server Error » sur
  // /auth/google, le lien d'association Google Drive. docker-compose.yml
  // fournit BACKEND_PROXY_URL=http://nginx:80 pour le cas conteneurisé.
  // À fournir AU BUILD (voir Dockerfile) : next build évalue rewrites() et
  // fige les destinations dans .next/routes-manifest.json, donc une variable
  // d'exécution est ignorée.
  // Proxy all /api/* requests through Next.js to the Laravel backend.
  // This means the browser never connects to port 8000 directly — it always goes through
  // port 3000 (the Next.js server), which then forwards to 127.0.0.1:8000 internally.
  // Benefit: the 192.168.1.3:8000 portproxy is no longer needed; only 127.0.0.1:8000
  // (the localhost portproxy) is used, which is far more stable.
  async rewrites() {
    const proxyTarget = process.env.BACKEND_PROXY_URL || "http://127.0.0.1:8000"
    return [
      {
        source: "/api/:path*",
        destination: `${proxyTarget}/api/:path*`,
      },
      {
        source: "/storage/:path*",
        destination: `${proxyTarget}/storage/:path*`,
      },
      {
        source: "/auth/:path*",
        destination: `${proxyTarget}/auth/:path*`,
      },
    ]
  },
  async headers() {
    // NEXT_PUBLIC_API_URL vaut normalement « /api » (voir Frontend/lib/api.ts) :
    // tout est alors same-origin et 'self' suffit. new URL() lève sur une
    // valeur relative, donc seule une URL absolue ajoute une origine ici.
    const rawApiUrl = process.env.NEXT_PUBLIC_API_URL || "/api"
    let backendOrigin = ""
    if (/^https?:\/\//i.test(rawApiUrl)) {
      try {
        backendOrigin = new URL(rawApiUrl).origin
      } catch {
        backendOrigin = ""
      }
    }
    const extra = backendOrigin ? ` ${backendOrigin}` : ""

    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "geolocation=(), microphone=(), camera=()" },
          {
            // OWASP C8 : un CSP par nonce a été testé et abandonné — la
            // majorité des pages sont pré-rendues statiquement au build
            // (rendu ○ Static), et un nonce doit être unique par requête,
            // ce qui est impossible à injecter dans une page figée au
            // build (testé : ça casse l'hydratation Next.js sur toutes les
            // pages statiques). 'unsafe-inline' est donc accepté sur
            // script-src comme sur style-src — compromis documenté dans
            // docs/SECURITE-C8-*.md. Le CSP reste utile pour object-src,
            // frame-ancestors, base-uri, form-action, connect-src, img-src.
            key: "Content-Security-Policy",
            value: [
              "default-src 'self'",
              "script-src 'self' 'unsafe-inline'",
              "style-src 'self' 'unsafe-inline'",
              `img-src 'self' data:${extra}`,
              `connect-src 'self'${extra}`,
              "font-src 'self'",
              "object-src 'none'",
              "frame-ancestors 'none'",
              "base-uri 'self'",
              "form-action 'self'",
            ].join("; "),
          },
        ],
      },
      {
        // Strict-Transport-Security : uniquement quand un proxy amont
        // signale du HTTPS (x-forwarded-proto) — l'app tourne en HTTP
        // simple en dev, l'émettre inconditionnellement n'aurait aucun
        // effet protecteur et pourrait piéger un déploiement sans TLS.
        source: "/:path*",
        has: [{ type: "header", key: "x-forwarded-proto", value: "https" }],
        headers: [
          { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
        ],
      },
    ]
  },
  compress: true,
  productionBrowserSourceMaps: false,
  experimental: {
    optimizePackageImports: [
      "lucide-react",
      "@radix-ui/react-accordion",
      "@radix-ui/react-alert-dialog",
      "@radix-ui/react-avatar",
      "@radix-ui/react-checkbox",
      "@radix-ui/react-dialog",
      "@radix-ui/react-dropdown-menu",
      "@radix-ui/react-label",
      "@radix-ui/react-popover",
      "@radix-ui/react-progress",
      "@radix-ui/react-radio-group",
      "@radix-ui/react-scroll-area",
      "@radix-ui/react-select",
      "@radix-ui/react-separator",
      "@radix-ui/react-slider",
      "@radix-ui/react-slot",
      "@radix-ui/react-switch",
      "@radix-ui/react-tabs",
      "@radix-ui/react-toast",
      "@radix-ui/react-tooltip",
      "recharts",
      "date-fns",
    ],
  },
}

export default nextConfig
