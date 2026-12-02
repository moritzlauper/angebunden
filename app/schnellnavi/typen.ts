export type Koordinate = [number, number]
export type Ort = { name: string; koordinaten: Koordinate; istStandort?: boolean }
export type Station = Ort & {
  id: string
  netz: string
  ebikes: number
  velos: number
  ausleihe: boolean
  rueckgabe: boolean
  /** Meldezeit der Quelle; ohne Meldezeit der ursprüngliche Abrufzeitpunkt. */
  stand: number | null
  kapazitaet: number | null
  freiePlaetze: number | null
  virtuell: boolean
}
export type Stationsdaten = {
  stationen: Station[]
  abgerufen: number
  quelle: string
  hinweise: string[]
}
export type Optionen = {
  normaleVelos: boolean
  ausleihen: number
  abgeben: number
  umsteigen: number
  gehTempo: number
  abfragen: number
}
export const STANDARD: Optionen = {
  normaleVelos: false, ausleihen: 30, abgeben: 15, umsteigen: 15, gehTempo: 5, abfragen: 24,
}
export type Art = 'fuss' | 'ebike' | 'velo' | 'oev' | 'warten' | 'ausleihen' | 'abgeben'
export type Abschnitt = {
  art: Art
  von: string
  nach: string
  start: number
  ende: number
  koordinaten: Koordinate[]
  meter?: number
  hoch?: number
  /** Wie im Velonavi: Stufe pro Koordinate, für das ankommende Teilstück. */
  stufen?: number[]
  linie?: string
  richtung?: string
  gleis?: string
  live?: boolean
  station?: Station
  /** ÖV-Kartenlinien verbinden Haltestellen, nicht den genauen Fahrweg. */
  schematisch?: boolean
}
export type Verbindung = {
  id: string
  start: number
  ende: number
  abschnitte: Abschnitt[]
  /** 1: Bike, 2: ÖV, 3: beides. */
  mittel: number
}
export type Suchergebnis = {
  verbindungen: Verbindung[]
  abfragen: number
  haltestellen: number
  hinweise: string[]
  fertig: boolean
}
export type Suchauftrag = { von: Ort; nach: Ort; abfahrt: number; optionen: Optionen; daten: Stationsdaten }
export type WorkerAntwort =
  | { typ: 'fortschritt'; text: string }
  | { typ: 'ergebnis'; ergebnis: Suchergebnis }
  | { typ: 'fehler'; text: string }

export const MAX_ALTER = 5 * 60 * 1000
export function aktuell(s: Station, jetzt: number) {
  return s.stand !== null && s.stand <= jetzt + 60_000 && jetzt - s.stand <= MAX_ALTER
}
export function inZuerich([lon, lat]: Koordinate) {
  return Number.isFinite(lon) && Number.isFinite(lat) && lon >= 8.44 && lon <= 8.65 && lat >= 47.31 && lat <= 47.46
}
export function meter(a: Koordinate, b: Koordinate) {
  return Math.hypot((a[0] - b[0]) * 75_400, (a[1] - b[1]) * 111_133)
}
