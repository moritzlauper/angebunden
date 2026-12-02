import { inZuerich, type Ort } from './typen.ts'

export type Standort = { ort: Ort; genauigkeit: number; zeit: number }

export class StandortFehler extends Error {
  code: number
  constructor(code: number) { super(positionsFehler(code)); this.code = code }
}

/** Aktuelle Messung direkt nutzen; ein Timeout verwirft keine brauchbare Position. */
export async function standortFuerSuche(vorhanden: Standort | null, abrufen = holeStandort, jetzt = Date.now()): Promise<Standort> {
  const alter = vorhanden ? jetzt - vorhanden.zeit : Infinity
  if (vorhanden && alter >= 0 && alter <= 60_000) return vorhanden
  try { return await abrufen() } catch (e) {
    if (e instanceof StandortFehler && e.code !== 1 && vorhanden && alter >= 0 && alter <= 300_000) return vorhanden
    throw e
  }
}

export function positionsFehler(code: number) {
  if (code === 1) return 'Standortzugriff blockiert. Bitte in den Website-Einstellungen des Browsers den Standort erlauben.'
  if (code === 3) return 'Die Standortbestimmung dauert zu lange. Bitte erneut versuchen oder eine Startadresse eingeben.'
  return 'Dein Standort ist gerade nicht verfügbar. Bitte Ortungsdienste prüfen oder eine Startadresse eingeben.'
}

export function alsStandort(p: GeolocationPosition): Standort {
  const ort: Ort = { name: 'Mein Standort', koordinaten: [p.coords.longitude, p.coords.latitude], istStandort: true }
  if (!inZuerich(ort.koordinaten)) throw new Error('Dein Standort liegt ausserhalb von Zürich. Bitte eine Zürcher Startadresse wählen.')
  if (!Number.isFinite(p.coords.accuracy) || p.coords.accuracy < 0 || !Number.isFinite(p.timestamp) || Date.now() - p.timestamp > 60_000) {
    throw new Error('Der gemeldete Standort ist nicht aktuell. Bitte erneut versuchen.')
  }
  return { ort, genauigkeit: p.coords.accuracy, zeit: p.timestamp }
}

export function holeStandort(): Promise<Standort> {
  if (!window.isSecureContext) return Promise.reject(new Error('Standortzugriff braucht HTTPS oder localhost. Bitte die sichere Website öffnen.'))
  if (!navigator.geolocation) return Promise.reject(new Error('Dieser Browser unterstützt keine Standortbestimmung.'))
  return new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(
    p => { try { resolve(alsStandort(p)) } catch (e) { reject(e) } },
    e => reject(new StandortFehler(e.code)),
    { enableHighAccuracy: false, timeout: 8_000, maximumAge: 60_000 },
  ))
}
