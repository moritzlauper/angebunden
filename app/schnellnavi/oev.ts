import { json, zeit } from './daten.ts'
import { meter, type Koordinate } from './typen.ts'
import type { Fahrt, Halt, Netz } from './netz.ts'

export type Stopp = {
  station: { id?: string | null; name: string; coordinate: { x: number; y: number } }
  departure?: string | null; arrival?: string | null
  departureTimestamp?: number | null; arrivalTimestamp?: number | null
  delay?: number | null; platform?: string | null; cancelled?: boolean
  prognosis?: { departure?: string | null; arrival?: string | null; platform?: string | null }
}
type Journey = { number?: string; category?: string; to?: string; cancelled?: boolean; stop?: Stopp; passList?: Stopp[] }
type Board = { stationboard?: Journey[]; errors?: unknown[] }

/** Prognosen schlagen Sollzeiten; ein expliziter Delay gilt nur ohne Prognose. */
export function stoppZeit(s: Stopp, art: 'departure' | 'arrival'): { zeit: number; live: boolean } | null {
  const prognose = zeit(s.prognosis?.[art])
  if (prognose !== null) return { zeit: prognose, live: true }
  const soll = zeit(s[art]) ?? zeit(s[art === 'departure' ? 'departureTimestamp' : 'arrivalTimestamp'])
  if (soll === null) return null
  const delay = typeof s.delay === 'number' && Number.isFinite(s.delay) ? s.delay : null
  return { zeit: soll + (delay ?? 0) * 60_000, live: delay !== null }
}
export function schweizerZeit(ms: number) {
  const p = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Zurich', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(ms)
  const v = (s: string) => p.find(x => x.type === s)!.value
  return `${v('year')}-${v('month')}-${v('day')} ${v('hour')}:${v('minute')}`
}

const cache = new Map<string, { bis: number; wert: Promise<Board> }>()
export function ladeAbfahrten(h: Halt, ab: number): Promise<Board> {
  const datum = schweizerZeit(ab), key = `${h.name}|${datum}`
  const alt = cache.get(key)
  if (alt && alt.bis > Date.now()) return alt.wert
  const q = new URLSearchParams({ station: h.name, datetime: datum, limit: '80', showCancelled: '1' })
  const wert = json(`https://transport.opendata.ch/v1/stationboard?${q}`).then(raw => {
    const b = raw as Board
    if (!Array.isArray(b.stationboard) || b.errors?.length) throw new Error('ÖV-Abfahrten nicht verfügbar.')
    return b
  })
  cache.set(key, { wert, bis: Date.now() + 30_000 })
  if (cache.size > 160) cache.delete(cache.keys().next().value!)
  return wert
}

const norm = (s: string) => s.toLowerCase().replace(/[\s,]/g, '')
export function uebernehmeFahrten(net: Netz, board: Board, abfahrt: number): number {
  const namen = new Map(net.halte.map(h => [norm(h.name), h]))
  const zuordnungen = new Map<string, Halt | null>()
  function halt(s: Stopp): Halt | null {
    if (!s.station?.coordinate) return null
    const key = `${s.station.id}:${s.station.name}`
    if (zuordnungen.has(key)) return zuordnungen.get(key)!
    const p: Koordinate = [s.station.coordinate.y, s.station.coordinate.x]
    const benannt = namen.get(norm(s.station.name))
    // Kein willkürliches Überspringen auf eine benachbarte Haltestelle.
    const h = benannt && meter(benannt.koordinaten, p) < 250 ? benannt : null
    zuordnungen.set(key, h); return h
  }
  let n = 0
  const bereits = new Set([...net.fahrten].flatMap(([von, fs]) => fs.map(f => `${von}/${f.nach}/${f.ab}/${f.linie}`)))
  for (const j of board.stationboard ?? []) {
    if (j.cancelled || j.stop?.cancelled) continue
    const stops = j.passList ?? []
    // Eine Kante pro möglichem Ausstieg, damit Durchfahren keinen Umsteigepuffer kostet.
    for (let i = 0; i < stops.length - 1; i++) {
      const von = halt(stops[i]), ab = stoppZeit(stops[i], 'departure')
      if (!von || !ab || stops[i].cancelled || ab.zeit < abfahrt || ab.zeit > abfahrt + 90 * 60_000) continue
      for (let k = i + 1; k < stops.length; k++) {
        const nach = halt(stops[k]), an = stoppZeit(stops[k], 'arrival')
        if (!nach || !an || stops[k].cancelled || an.zeit < ab.zeit || an.zeit > abfahrt + 90 * 60_000) continue
        const linie = [j.category, j.number].filter(Boolean).join(' ')
        const key = `${von.knoten}/${nach.knoten}/${ab.zeit}/${linie}`
        if (bereits.has(key)) continue
        bereits.add(key)
        const fahrt: Fahrt = {
          nach: nach.knoten, ab: ab.zeit, an: an.zeit, linie, richtung: j.to ?? nach.name,
          gleis: stops[i].prognosis?.platform ?? stops[i].platform ?? undefined,
          live: ab.live && an.live,
          koordinaten: stops.slice(i, k + 1).map(s => [s.station.coordinate.y, s.station.coordinate.x]),
        }
        const fs = net.fahrten.get(von.knoten) ?? []; fs.push(fahrt); net.fahrten.set(von.knoten, fs); n++
      }
    }
  }
  return n
}
