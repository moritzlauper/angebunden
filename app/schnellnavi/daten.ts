import { aktuell, inZuerich, type Station, type Stationsdaten } from './typen.ts'

type Objekt = Record<string, unknown>
const objekt = (v: unknown): Objekt => v !== null && typeof v === 'object' ? v as Objekt : {}
const liste = (v: unknown): unknown[] => Array.isArray(v) ? v : []
const zahl = (v: unknown) => typeof v === 'number' && Number.isFinite(v) ? v : null
const anzahl = (v: unknown) => Math.max(0, Math.floor(zahl(v) ?? 0))
const ja = (v: unknown) => v === true || v === 1
function name(v: unknown): string {
  if (typeof v === 'string') return v
  return String(objekt(liste(v).find(x => objekt(x).language === 'de') ?? liste(v)[0]).text ?? '')
}
export function zeit(v: unknown): number | null {
  if (typeof v === 'number' && v > 0) return v < 1e12 ? v * 1000 : v
  if (typeof v !== 'string') return null
  const n = Date.parse(v)
  return Number.isFinite(n) ? n : null
}

/** Der seit September 2026 verwendete Feed der offiziellen PubliBike-Velospot-Karte. */
export function velospotStationen(roh: unknown, abgerufen: number): Station[] {
  return liste(objekt(roh).stationen).flatMap(raw => {
    const s = objekt(raw), lon = zahl(s.lon), lat = zahl(s.lat)
    if (lon === null || lat === null || !inZuerich([lon, lat]) || s.id == null) return []
    const kenntBestand = zahl(s.fahrzeuge_ebike) !== null && zahl(s.fahrzeuge_velo) !== null
    return [{
      id: `velospot:${s.id}`, name: name(s.name), koordinaten: [lon, lat] as [number, number],
      netz: `velospot:${s.netzwerk_id ?? s.region_id ?? 'zuerich'}`,
      ebikes: anzahl(s.fahrzeuge_ebike), velos: anzahl(s.fahrzeuge_velo),
      ausleihe: s.aktiv === true, rueckgabe: s.aktiv === true,
      // Der Betreiber veröffentlicht hier keine Meldezeit. Der Proxy bewahrt
      // den tatsächlichen Abrufzeitpunkt auch beim Ausliefern aus seinem Cache.
      stand: kenntBestand ? abgerufen : null,
      kapazitaet: null, freiePlaetze: null, virtuell: true,
    }]
  })
}

/** Legacy-PubliBike: nur explizit typisierte Fahrzeuge, niemals Gesamtzahl = E-Bikes. */
export function publibikeStationen(roh: unknown, abgerufen: number): Station[] {
  const root = objekt(roh)
  const stationen = Array.isArray(roh) ? roh : liste(root.stations ?? objekt(root.publibike).stations)
  return stationen.flatMap(raw => {
    const s = objekt(raw)
    const lon = zahl(s.longitude), lat = zahl(s.latitude)
    if (lon === null || lat === null || !inZuerich([lon, lat]) || s.id == null) return []
    const fahrzeuge = liste(s.vehicles).map(objekt)
    const typ = (v: Objekt) => objekt(v.type)
    const ebike = (v: Objekt) => typ(v).id === 2 || /^e[- ]?bike$/i.test(name(typ(v).name))
    const velo = (v: Objekt) => typ(v).id === 1 || /^bike$/i.test(name(typ(v).name))
    const aktiv = objekt(s.state).id === 1
    return [{
      id: `publibike:${s.id}`, name: name(s.name) || `PubliBike ${s.id}`, koordinaten: [lon, lat] as [number, number],
      netz: `publibike:${objekt(s.network).id ?? 'zuerich'}`,
      ebikes: fahrzeuge.filter(v => ebike(v) && (zahl(v.ebike_battery_level) === null || Number(v.ebike_battery_level) > 0)).length,
      velos: fahrzeuge.filter(velo).length, ausleihe: aktiv, rueckgabe: aktiv,
      // Dieser Endpoint beschreibt gegenwärtig verfügbare Fahrzeuge, ohne Quellzeitstempel.
      stand: Array.isArray(s.vehicles) ? abgerufen : null,
      kapazitaet: zahl(s.capacity), freiePlaetze: null, virtuell: s.is_virtual_station === true,
    }]
  })
}

/** GBFS 2/3: Typ, Betriebszustand und Alter getrennt von der blossen Stationsposition. */
export function gbfsStationen(info: unknown, status: unknown, typen: unknown): Station[] {
  const i = objekt(info), s = objekt(status), t = objekt(typen)
  const statusJe = new Map(liste(objekt(s.data).stations).map(v => [String(objekt(v).station_id), objekt(v)]))
  const typenJe = new Map(liste(objekt(t.data).vehicle_types).map(v => [String(objekt(v).vehicle_type_id), objekt(v)]))
  const feedStand = zeit(s.last_updated)
  return liste(objekt(i.data).stations).flatMap(raw => {
    const station = objekt(raw)
    const lon = zahl(station.lon), lat = zahl(station.lat)
    if (lon === null || lat === null || !inZuerich([lon, lat]) || station.station_id == null) return []
    const zustand = statusJe.get(String(station.station_id)) ?? {}
    let ebikes = 0, velos = 0
    for (const rohAnzahl of liste(zustand.vehicle_types_available)) {
      const v = objekt(rohAnzahl), typ = typenJe.get(String(v.vehicle_type_id))
      if (typ?.form_factor !== 'bicycle') continue
      if (typ.propulsion_type === 'electric' || typ.propulsion_type === 'electric_assist') ebikes += anzahl(v.count)
      else if (typ.propulsion_type === 'human') velos += anzahl(v.count)
    }
    const gemeldet = zeit(zustand.last_reported)
    // Ein frisch abgerufener, alter Feed darf nie als Live-Daten erscheinen.
    const stand = gemeldet === null || feedStand === null ? null : Math.min(gemeldet, feedStand)
    const freiePlaetze = zahl(zustand.num_docks_available)
    return [{
      id: String(station.station_id), name: name(station.name), koordinaten: [lon, lat] as [number, number],
      netz: String(station.region_id ?? 'velospot'), ebikes, velos, stand,
      ausleihe: ja(zustand.is_installed) && ja(zustand.is_renting),
      rueckgabe: ja(zustand.is_installed) && ja(zustand.is_returning) && (freiePlaetze === null || freiePlaetze > 0),
      kapazitaet: zahl(station.capacity), freiePlaetze, virtuell: station.is_virtual_station === true,
    }]
  })
}

const GBFS = 'https://api.mobidata-bw.de/sharing/gbfs/v3/velospot_ch/'
export async function json(url: string, signal?: AbortSignal): Promise<unknown> {
  const timeout = AbortSignal.timeout(15_000)
  const r = await fetch(url, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout })
  if (!r.ok) throw new Error(`Datenquelle antwortet mit HTTP ${r.status}.`)
  return r.json()
}

let cache: Stationsdaten | null = null
let laeuft: Promise<Stationsdaten> | null = null
let naechsterAbruf = 0
/** Ein gemeinsamer Abruf je Minute, auch nach Fehlern und bei mehrfachen Klicks. */
export function ladeStationen(): Promise<Stationsdaten> {
  if (laeuft) return laeuft
  if (Date.now() < naechsterAbruf) {
    if (cache) return Promise.resolve(cache)
    return Promise.reject(new Error('Stationsdaten gerade nicht erreichbar. Bitte in einer Minute erneut versuchen.'))
  }
  naechsterAbruf = Date.now() + 60_000
  laeuft = (async () => {
    const abgerufen = Date.now()
    let stationen: Station[] = []
    const hinweise: string[] = []
    try {
      const api = await json(process.env.NEXT_PUBLIC_SCHNELLNAVI_STATIONEN_URL || '/api/schnellnavi/stationen') as Stationsdaten
      if (!Array.isArray(api.stationen) || !api.stationen.length || !Number.isFinite(api.abgerufen)) throw new Error('Ungültige Stationsantwort.')
      cache = api
      return cache
    } catch {
      hinweise.push('Die aktuelle PubliBike-Velospot-Karte konnte nicht geladen werden. Ersatzquellen werden geprüft.')
    }
    try { stationen = publibikeStationen(await json('https://rest.publibike.ch/v1/public/all/stations'), abgerufen) } catch { /* GBFS unten */ }
    let quelle = 'PubliBike (ältere API)'
    if (!stationen.length) {
      const [info, status, typen] = await Promise.all(['station_information', 'station_status', 'vehicle_types'].map(p => json(GBFS + p)))
      stationen = gbfsStationen(info, status, typen)
      quelle = 'PubliBike Velospot · MobiData BW (GBFS)'
      hinweise.push('Die ältere PubliBike-API liefert keine Zürcher Stationen. Ersatzquelle: GBFS von MobiData BW.')
    }
    if (!stationen.length) throw new Error('Die Stationsquellen liefern aktuell keine Zürcher Stationen.')
    const alt = stationen.filter(s => !aktuell(s, Date.now())).length
    if (alt) hinweise.push(`${alt} Stationen haben keinen höchstens fünf Minuten alten Status. Dort wird kein Bike eingeplant.`)
    cache = { stationen, abgerufen, quelle, hinweise }
    return cache
  })().finally(() => { laeuft = null })
  return laeuft
}
