import type { Metadata, Viewport } from 'next'
import Schnellnavi from './schnellnavi'

export const metadata: Metadata = {
  title: 'Schnellnavi Zürich · ÖV und PubliBike Velospot',
  description: 'Vergleiche Fusswege, aktuelle ÖV-Abfahrten und verfügbare E-Bikes von PubliBike Velospot gemeinsam. Mit Umsteigen, Ausleihen und Rückgabe in der Reisezeit.',
  alternates: { canonical: '/schnellnavi' },
  openGraph: { title: 'Schnellnavi Zürich', description: 'ÖV, E-Bike und Fusswege gemeinsam planen.', url: '/schnellnavi' },
}
export const viewport: Viewport = { width: 'device-width', initialScale: 1, maximumScale: 5, userScalable: true }

export default function Page() {
  return <Schnellnavi />
}
