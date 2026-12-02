import type { Verbindung } from './typen.ts'

// Eigene Linienfarben zur Orientierung, keine behaupteten Betreiberfarben.
const FARBEN = ['#315bb5', '#8246af', '#007f8b', '#a44870', '#8b6220', '#4c6080']
export function linienFarben(v?: Verbindung): Map<string, string> {
  const farben = new Map<string, string>()
  for (const a of v?.abschnitte ?? []) if (a.art === 'oev' && !farben.has(a.linie ?? 'ÖV')) {
    farben.set(a.linie ?? 'ÖV', FARBEN[farben.size % FARBEN.length])
  }
  return farben
}
export const gehZeit = (v: Verbindung) => v.abschnitte.filter(a => a.art === 'fuss').reduce((s, a) => s + a.ende - a.start, 0)
export const kurzDauer = (ms: number) => ms < 60_000 ? `${Math.max(1, Math.round(ms / 1000))} Sek.` : `${Math.ceil(ms / 60_000)} Min.`
