import { velospotStationen } from '../../../schnellnavi/daten'
import type { Stationsdaten } from '../../../schnellnavi/typen'

export const dynamic = 'force-dynamic'

const QUELLE = 'https://analytics.publibike.ch/gbfs-stationen-alle.php?lang=de'
let cache: Stationsdaten | null = null
let laeuft: Promise<Stationsdaten> | null = null
let naechsterAbruf = 0

/** Fester öffentlicher Feed, keine vom Client übergebenen URLs oder Standorte. */
async function laden(): Promise<Stationsdaten> {
  if (laeuft) return laeuft
  if (Date.now() < naechsterAbruf) {
    if (cache) return cache
    throw new Error('Stationsquelle vorübergehend nicht erreichbar.')
  }
  naechsterAbruf = Date.now() + 60_000
  laeuft = (async () => {
    const r = await fetch(QUELLE, { cache: 'no-store', signal: AbortSignal.timeout(12_000) })
    if (!r.ok) throw new Error('Stationsquelle vorübergehend nicht erreichbar.')
    const roh: unknown = await r.json(), abgerufen = Date.now()
    const stationen = velospotStationen(roh, abgerufen)
    if (!stationen.length) throw new Error('Stationsquelle liefert keine Zürcher Stationen.')
    cache = {
      stationen, abgerufen, quelle: 'PubliBike Velospot · offizielle Karte',
      hinweise: ['Bestände stammen aus der offiziellen PubliBike-Velospot-Karte. Der angezeigte Stand ist der Abrufzeitpunkt; der Betreiber liefert keine eigene Meldezeit. Rückgaben werden an aktiven Stationen eingeplant; freie Plätze sind nicht separat ausgewiesen.'],
    }
    return cache
  })().finally(() => { laeuft = null })
  return laeuft
}

export async function GET() {
  try {
    return Response.json(await laden(), { headers: {
      'Cache-Control': 'public, max-age=0, s-maxage=60, must-revalidate',
      'Access-Control-Allow-Origin': '*',
    } })
  } catch {
    return Response.json({ fehler: 'PubliBike Velospot ist gerade nicht erreichbar.' }, { status: 503, headers: {
      'Cache-Control': 'no-store', 'Retry-After': '60', 'Access-Control-Allow-Origin': '*',
    } })
  }
}
