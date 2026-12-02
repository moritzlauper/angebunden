import type { NextConfig } from 'next'

/**
 * Karten und Routing laufen statisch. Nur der PubliBike-Velospot-Proxy braucht
 * einen Server, weil die offizielle Quelle keine Browserzugriffe erlaubt.
 * `.server.ts`-Routen bleiben beim statischen Export ausgenommen. Dafür kann
 * NEXT_PUBLIC_SCHNELLNAVI_STATIONEN_URL auf einen gehosteten Proxy zeigen.
 */
/**
 * whatshouldistudy läuft unter whatshouldistudy.ch. Der frühere Pfad auf
 * angebunden.ch leitet dorthin weiter. WHATSHOULDISTUDY_URL kann für Vorschauen
 * oder einen abweichenden Domainnamen gesetzt werden.
 */
const WSIS = (process.env.WHATSHOULDISTUDY_URL || 'https://whatshouldistudy.ch').replace(/\/$/, '')

const nextConfig: NextConfig = {
  output: process.env.STATISCH ? 'export' : undefined,
  pageExtensions: process.env.STATISCH ? ['tsx', 'ts', 'jsx', 'js'] : ['server.ts', 'tsx', 'ts', 'jsx', 'js'],
  // Der statische Export kennt keine Weiterleitungen.
  ...(process.env.STATISCH
    ? {}
    : {
        async redirects() {
          return [
            { source: '/velonavi', destination: '/', permanent: true },
            { source: '/whatshouldistudy', destination: WSIS, permanent: true },
            { source: '/whatshouldistudy/:path*', destination: `${WSIS}/:path*`, permanent: true },
          ]
        },
      }),
  // Der Android-Emulator erreicht den Rechner unter 10.0.2.2. Ohne diese Angabe blockiert der
  // Entwicklungsserver die Skripte, und die Seite in der App wird nie interaktiv.
  allowedDevOrigins: ['10.0.2.2'],
}

export default nextConfig
