import {
  ausschnitt, einrastenAlle, kantenKosten, klasseVon, leererUebergang, reinZeitlich,
  stressVon, uebergang, veloErlaubt, type Graph,
} from '../velonavi/router.ts'
import { meter, type Koordinate, type Optionen, type Ort, type Station } from './typen.ts'

export type Weg = {
  nach: number
  fuss: number
  ebike: number
  velo: number
  meter: number
  /** Gerichtete Kante im Velonetz; -1 für einen kurzen Zugang. */
  a: number
  vonAnteil: number
  bisAnteil: number
  stufe?: number
  hoch?: number
}
export type Halt = Ort & { id?: string; knoten: number }
export type Fahrt = {
  nach: number
  ab: number
  an: number
  linie: string
  richtung: string
  gleis?: string
  live: boolean
  koordinaten: Koordinate[]
}
export type Netz = {
  punkte: Koordinate[]
  namen: string[]
  wege: Weg[][]
  fahrten: Map<number, Fahrt[]>
  stationen: Map<number, Station>
  halte: Halt[]
  start: number
  ziel: number
  geometrie: (von: number, weg: Weg) => Koordinate[]
  abbiegen: (knoten: number, a: number, b: number) => number
}

/** Fussverkehr hat seine eigene Freigabe, unabhängig von Velo-Einbahnen. */
export const fussErlaubt = (g: Graph, e: number) => ((g.merkmale[e] >>> 29) & 1) === 1

export const BIKE_PROFIL = reinZeitlich({ sicherheit: 0, steigung: 0, ampeln: 1, belag: 0, schieben: true })
export const EBIKE_PROFIL = { ...BIKE_PROFIL, tempo: 20, bergaufSek: 2.4, bergabSek: 1.5 }
export const VELO_PROFIL = { ...BIKE_PROFIL, tempo: 16, bergaufSek: 6.4, bergabSek: 1.5 }

export function baueNetz(g: Graph, start: Ort, ziel: Ort, stationen: Station[], halte: Ort[], o: Optionen): Netz {
  if (!g.meta.fusswege) throw new Error('Das Wegenetz braucht ein Update: pnpm daten:velo ausführen.')
  const punkte: Koordinate[] = Array.from({ length: g.N }, (_, n) => [g.knotenKoord[2 * n] / 1e6, g.knotenKoord[2 * n + 1] / 1e6])
  const namen = punkte.map(() => '')
  const wege: Weg[][] = punkte.map(() => [])
  const teilungen = new Map<number, { t: number; n: number }[]>()
  const add = (p: Koordinate, name = '') => { const n = punkte.length; punkte.push(p); namen.push(name); wege.push([]); return n }
  const zugang = (a: number, b: number) => {
    const m = meter(punkte[a], punkte[b]), sek = m / (o.gehTempo / 3.6)
    wege[a].push({ nach: b, fuss: sek, ebike: sek, velo: sek, meter: m, a: -1, vonAnteil: 0, bisAnteil: 1 })
    wege[b].push({ nach: a, fuss: sek, ebike: sek, velo: sek, meter: m, a: -1, vonAnteil: 0, bisAnteil: 1 })
  }
  // Auf das nächstgelegene begehbare Segment projizieren. Alle Anker teilen
  // dieselbe Kante, damit zwei Stationen auf einer Strasse keinen Umweg machen.
  function anker(ort: Ort, bike = false): number {
    const [lon, lat] = ort.koordinaten
    const x = (lon - 8.54) * g.MX, y = (lat - g.LAT0) * g.MY
    const cx = Math.floor(x / g.ZELLE), cy = Math.floor(y / g.ZELLE)
    let best: { e: number; t: number; p: Koordinate; d: number } | null = null
    const gesehen = new Set<number>()
    for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) {
      for (const i of g.raster.get((cx + dx + 1000) * 4000 + cy + dy + 1000) ?? []) {
        if (gesehen.has(i)) continue
        gesehen.add(i)
        const e = g.punktKante[i]
        if (!fussErlaubt(g, e)) continue
        const ax = g.px(i), ay = g.py(i), bx = g.px(i + 1), by = g.py(i + 1)
        const vx = bx - ax, vy = by - ay
        const t = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy || 1)))
        const qx = ax + t * vx, qy = ay + t * vy, d = Math.hypot(x - qx, y - qy)
        if (d > 100 || (best && d >= best.d)) continue
        let bis = 0, gesamt = 0
        for (let j = g.kantePunkte[e]; j < g.kantePunkte[e + 1] - 1; j++) {
          const l = Math.hypot(g.px(j + 1) - g.px(j), g.py(j + 1) - g.py(j))
          if (j < i) bis += l
          else if (j === i) bis += l * t
          gesamt += l
        }
        best = { e, t: bis / (gesamt || 1), p: [qx / g.MX + 8.54, qy / g.MY + g.LAT0], d }
      }
    }
    if (!best) return -1
    const n = add(ort.koordinaten, ort.name)
    const anschliessen = (e: number, t: number, p: Koordinate) => {
      const projektion = add(p), teile = teilungen.get(e) ?? []
      teile.push({ t, n: projektion }); teilungen.set(e, teile)
      zugang(n, projektion)
    }
    anschliessen(best.e, best.t, best.p)
    // Wie im Velonavi mehrere nahe Fahrbahnen prüfen: Der nächste Fussweg
    // allein kann eine Treppe oder ein isolierter Vorplatz sein.
    if (bike) for (const a of einrastenAlle(g, lon, lat, true)) {
      if (a.kante !== best.e && a.d <= Math.min(100, best.d + 30)) anschliessen(a.kante, a.t, [a.lon, a.lat])
    }
    return n
  }
  const von = anker(start), nach = anker(ziel)
  if (von < 0 || nach < 0) throw new Error('Start oder Ziel liegt ausserhalb des begehbaren Zürcher Wegenetzes.')
  const stationJe = new Map<number, Station>()
  for (const s of stationen) { const n = anker(s, true); if (n >= 0) stationJe.set(n, s) }
  const haltestellen = halte.map(h => ({ ...h, knoten: anker(h) })).filter(h => h.knoten >= 0)
  const tempo = o.gehTempo / 3.6
  const eZeit = kantenKosten(g, EBIKE_PROFIL).zeit, vZeit = kantenKosten(g, VELO_PROFIL).zeit
  for (let e = 0; e < g.E; e++) {
    const teile = [{ t: 0, n: g.kanteVon[e] }, ...(teilungen.get(e) ?? []).sort((a, b) => a.t - b.t), { t: 1, n: g.kanteNach[e] }]
    for (let i = 1; i < teile.length; i++) for (const rueck of [false, true]) {
      const v = teile[rueck ? i : i - 1], z = teile[rueck ? i - 1 : i]
      const anteil = Math.abs(z.t - v.t), a = 2 * e + Number(rueck)
      const m = g.laenge[e] * anteil
      const auf = (rueck ? g.runter[e] : g.hoch[e]) / 10 * anteil
      const treppe = klasseVon(g, e) === 7
      const fuss = fussErlaubt(g, e) ? m / (treppe ? Math.min(tempo, 0.8) : tempo) + auf * 3 : Infinity
      const ebike = Number.isFinite(eZeit[a]) ? eZeit[a] * anteil : Infinity
      const velo = Number.isFinite(vZeit[a]) ? vZeit[a] * anteil : Infinity
      wege[v.n].push({ nach: z.n, a, fuss, ebike, velo, meter: m, hoch: auf, stufe: veloErlaubt(g, a) ? stressVon(g, a) : 0, vonAnteil: rueck ? 1 - v.t : v.t, bisAnteil: rueck ? 1 - z.t : z.t })
    }
  }
  const p = BIKE_PROFIL
  const ue = leererUebergang()
  return {
    punkte, namen, wege, fahrten: new Map(), stationen: stationJe, halte: haltestellen, start: von, ziel: nach,
    geometrie: (v, w) => w.a < 0 ? [punkte[v], punkte[w.nach]] : ausschnitt(g, w.a, w.vonAnteil, w.bisAnteil).map(p => [p[0], p[1]]),
    abbiegen: (n, a, b) => {
      if (n >= g.N || a < 0 || b < 0 || a === b) return 0
      if (g.verbote.has((a >> 1) * g.E + (b >> 1)) && veloErlaubt(g, a) && veloErlaubt(g, b)) return Infinity
      uebergang(g, p, a, b, n, NaN, ue)
      return ue.zeit
    },
  }
}
