import { inZuerich, type Ort } from './typen.ts'

export type Standort = { ort: Ort; genauigkeit: number; zeit: number }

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
    e => reject(new Error(positionsFehler(e.code))),
    { enableHighAccuracy: true, timeout: 15_000, maximumAge: 5_000 },
  ))
}
