import test from 'node:test'
import assert from 'node:assert/strict'
import { gbfsStationen, publibikeStationen, velospotStationen } from '../app/schnellnavi/daten.ts'
import { alsStandort } from '../app/schnellnavi/standort.ts'
import { schweizerZeit, stoppZeit, uebernehmeFahrten, type Stopp } from '../app/schnellnavi/oev.ts'
import { suche } from '../app/schnellnavi/router.ts'
import { STANDARD, type Station } from '../app/schnellnavi/typen.ts'
import type { Fahrt, Netz, Weg } from '../app/schnellnavi/netz.ts'

const JETZT = Date.parse('2026-12-02T12:00:00Z')
const station = (id: number, extra: Partial<Station> = {}): Station => ({
  id: String(id), name: `Station ${id}`, koordinaten: [8.53, 47.38], netz: 'Zürich', ebikes: 1, velos: 0,
  ausleihe: true, rueckgabe: true, stand: JETZT, kapazitaet: 20, freiePlaetze: null, virtuell: true, ...extra,
})
function netz(n: number): Netz {
  const punkte: [number, number][] = Array.from({ length: n }, (_, i) => [8.5 + i * .001, 47.38])
  return { punkte, namen: punkte.map((_, i) => `Ort ${i}`), wege: punkte.map(() => []), fahrten: new Map(), stationen: new Map(), halte: [], start: 0, ziel: n - 1,
    abbiegen: () => 0, geometrie: (v, w) => [punkte[v], punkte[w.nach]],
  }
}
function weg(n: Netz, von: number, nach: number, fuss: number, ebike = fuss, velo = ebike) {
  const w: Weg = { nach, fuss, ebike, velo, meter: 100, a: von * 10 + nach, vonAnteil: 0, bisAnteil: 1 }
  n.wege[von].push(w)
}
function fahrt(n: Netz, von: number, nach: number, ab: number, an: number, linie = 'B 32') {
  const f: Fahrt = { nach, ab: JETZT + ab * 1000, an: JETZT + an * 1000, linie, richtung: n.namen[nach], live: true, koordinaten: [n.punkte[von], n.punkte[nach]] }
  n.fahrten.set(von, [...(n.fahrten.get(von) ?? []), f])
}
const rechnen = (n: Netz, optionen = STANDARD) => suche(n, JETZT, optionen, JETZT).verbindungen

test('neue PubliBike-Velospot-Karte: getrennte Fahrzeugbestände und aktive Stationen', () => {
  const basis = { id: 490306, name: 'Goldbrunnenplatz', lon: 8.5106, lat: 47.368, netzwerk_id: 7, aktiv: true, fahrzeuge_ebike: 4, fahrzeuge_velo: 2, fahrzeuge_scooter: 8 }
  const [a, b, c] = velospotStationen({ stationen: [basis, { ...basis, id: 2, aktiv: false }, { ...basis, id: 3, fahrzeuge_ebike: null }, { ...basis, id: 4, lat: 46.95 }] }, JETZT)
  assert.equal(a.id, 'velospot:490306'); assert.equal(a.netz, 'velospot:7')
  assert.equal(a.ebikes, 4); assert.equal(a.velos, 2); assert.equal(a.stand, JETZT)
  assert.equal(a.ausleihe, true); assert.equal(a.rueckgabe, true)
  assert.equal(b.ausleihe, false); assert.equal(b.rueckgabe, false)
  assert.equal(c.stand, null)
  assert.equal(velospotStationen({ stationen: [{ ...basis, lat: 46.95 }] }, JETZT).length, 0)
})

test('Standort übernimmt GPS-Genauigkeit und verwirft alte oder ausserstädtische Positionen', () => {
  const p = { coords: { longitude: 8.53, latitude: 47.38, accuracy: 12 }, timestamp: Date.now() } as GeolocationPosition
  assert.deepEqual(alsStandort(p), { ort: { name: 'Mein Standort', koordinaten: [8.53, 47.38], istStandort: true }, genauigkeit: 12, zeit: p.timestamp })
  assert.throws(() => alsStandort({ ...p, timestamp: Date.now() - 61_000 }), /nicht aktuell/)
  assert.throws(() => alsStandort({ ...p, coords: { ...p.coords, latitude: 46.95 } }), /ausserhalb/)
  assert.throws(() => alsStandort({ ...p, coords: { ...p.coords, longitude: NaN } }), /ausserhalb/)
})

test('findet Bus → E-Bike → Tram inklusive Gehwegen, Wartezeit und Wechselzeiten', () => {
  const n = netz(8)
  weg(n, 0, 1, 30); fahrt(n, 1, 2, 90, 180)
  weg(n, 2, 3, 20); n.stationen.set(3, station(3))
  weg(n, 3, 4, 800, 100); n.stationen.set(4, station(4, { ebikes: 0 }))
  weg(n, 4, 5, 15); fahrt(n, 5, 6, 540, 600, 'T 8'); weg(n, 6, 7, 60)
  const v = rechnen(n)[0]
  assert.equal(v.mittel, 3)
  assert.equal(v.ende, JETZT + 660_000)
  assert.deepEqual(v.abschnitte.map(a => a.art), ['fuss', 'warten', 'oev', 'fuss', 'ausleihen', 'ebike', 'abgeben', 'fuss', 'warten', 'oev', 'fuss'])
  assert.equal(v.abschnitte.reduce((s, a) => s + a.ende - a.start, 0), v.ende - v.start)
})

test('nimmt kein ÖV-Fahrzeug mit; Bike muss vor dem Einsteigen zurückgegeben werden', () => {
  const n = netz(4)
  n.stationen.set(0, station(0)); weg(n, 0, 1, 900, 30); fahrt(n, 1, 2, 180, 240); weg(n, 2, 3, 30)
  assert.equal(rechnen(n).length, 0)
  n.stationen.set(1, station(1, { ebikes: 0 }))
  assert.equal(rechnen(n)[0].mittel, 3)
})

test('normale Velos nur nach ausdrücklicher Auswahl', () => {
  const n = netz(2); weg(n, 0, 1, 1000, 100, 140)
  n.stationen.set(0, station(0, { ebikes: 0, velos: 3 })); n.stationen.set(1, station(1))
  assert.ok(rechnen(n).every(v => !(v.mittel & 1)))
  const v = rechnen(n, { ...STANDARD, normaleVelos: true })[0]
  assert.equal(v.mittel, 1); assert.equal(v.ende, JETZT + 185_000)
  assert.ok(v.abschnitte.some(a => a.art === 'velo'))
})

for (const [name, startExtra, zielExtra] of [
  ['veraltet', { stand: JETZT - 301_000 }, {}],
  ['unbekannt', { stand: null }, {}],
  ['leer', { ebikes: 0 }, {}],
  ['Ausleihe gesperrt', { ausleihe: false }, {}],
  ['Rückgabe gesperrt', {}, { rueckgabe: false }],
  ['falsches Netz', {}, { netz: 'Bern' }],
  ['Rückgabestatus veraltet', {}, { stand: JETZT - 301_000 }],
] as [string, Partial<Station>, Partial<Station>][]) test(`schliesst nicht nutzbare Bikeverbindung aus: ${name}`, () => {
  const n = netz(2); weg(n, 0, 1, 1000, 100)
  n.stationen.set(0, station(0, startExtra)); n.stationen.set(1, station(1, zielExtra))
  assert.ok(rechnen(n).every(v => !(v.mittel & 1)))
})

test('verpasste Abfahrt wird auch bei schneller Fahrzeit nicht gewählt', () => {
  const n = netz(3); weg(n, 0, 1, 60); fahrt(n, 1, 2, 74, 120); fahrt(n, 1, 2, 180, 300)
  const v = rechnen(n)[0]
  assert.equal(v.ende, JETZT + 300_000)
  assert.equal(v.abschnitte.find(a => a.art === 'oev')?.start, JETZT + 180_000)
})

test('früheste Ankunft inklusive Warten gewinnt, nicht kürzeste Fahrzeit', () => {
  const n = netz(3); weg(n, 0, 1, 10); fahrt(n, 1, 2, 60, 300); fahrt(n, 1, 2, 600, 660)
  assert.equal(rechnen(n)[0].ende, JETZT + 300_000)
})

test('berücksichtigt Abbiegeverbote auch bei mehreren ankommenden Kanten', () => {
  const n = netz(4); n.stationen.set(0, station(0)); n.stationen.set(3, station(3))
  weg(n, 0, 1, Infinity, 5); weg(n, 0, 2, Infinity, 10); weg(n, 2, 1, Infinity, 10); weg(n, 1, 3, Infinity, 5)
  n.abbiegen = (_, a, b) => a === 1 && b === 13 ? Infinity : 0
  assert.equal(rechnen(n)[0].ende, JETZT + (30 + 10 + 10 + 5 + 15) * 1000)
})

const stop = (i: number, ab: number, an: number): Stopp => ({ station: { id: String(i), name: `Ort ${i}`, coordinate: { x: 47.38, y: 8.5 + i * .001 } }, departureTimestamp: (JETZT + ab * 1000) / 1000, arrivalTimestamp: (JETZT + an * 1000) / 1000 })
test('Prognose vor Sollzeit; Verspätung nicht doppelt addieren', () => {
  const s = stop(0, 60, 60); s.delay = 4; s.prognosis = { departure: new Date(JETZT + 120_000).toISOString() }
  assert.deepEqual(stoppZeit(s, 'departure'), { zeit: JETZT + 120_000, live: true })
  delete s.prognosis
  assert.deepEqual(stoppZeit(s, 'departure'), { zeit: JETZT + 300_000, live: true })
  s.delay = null
  assert.equal(stoppZeit(s, 'departure')?.live, false)
})
test('ausgefallene Fahrt ausschliessen; Zwischenhalt durchfahren ohne Umsteigepuffer', () => {
  const n = netz(3); n.halte = n.namen.map((name, i) => ({ name, koordinaten: n.punkte[i], knoten: i }))
  const j = { number: '32', passList: [stop(0, 60, 60), stop(1, 90, 85), stop(2, 120, 120)] }
  assert.equal(uebernehmeFahrten(n, { stationboard: [{ ...j, cancelled: true }] }, JETZT), 0)
  assert.equal(uebernehmeFahrten(n, { stationboard: [j] }, JETZT), 3)
  assert.equal(uebernehmeFahrten(n, { stationboard: [j] }, JETZT), 0)
  assert.equal(rechnen(n)[0].ende, JETZT + 120_000)
  assert.equal(rechnen(n)[0].abschnitte.filter(a => a.art === 'oev').length, 1)
})
test('Zürcher Abfragedatum berücksichtigt Sommerzeit und Tageswechsel', () => {
  assert.equal(schweizerZeit(Date.parse('2026-12-02T23:30:00Z')), '2026-12-03 00:30')
  assert.equal(schweizerZeit(Date.parse('2026-06-01T12:00:00Z')), '2026-06-01 14:00')
})

test('GBFS zählt nur elektrische Fahrräder und übernimmt den älteren Quellzeitpunkt', () => {
  const info = { data: { stations: [{ station_id: 'a', name: [{ language: 'en', text: 'Example' }, { language: 'de', text: 'Beispiel' }], lon: 8.53, lat: 47.38 }] } }
  const status = { last_updated: (JETZT - 600_000) / 1000, data: { stations: [{ station_id: 'a', is_installed: 1, is_renting: 1, is_returning: 1, num_docks_available: 0, last_reported: new Date(JETZT).toISOString(), num_vehicles_available: 99,
    vehicle_types_available: [{ vehicle_type_id: 'e', count: 2 }, { vehicle_type_id: 's', count: 20 }, { vehicle_type_id: 'm', count: 3 }, { vehicle_type_id: 'unknown', count: 74 }],
  }] } }
  const typen = { data: { vehicle_types: [{ vehicle_type_id: 'e', form_factor: 'bicycle', propulsion_type: 'electric_assist' }, { vehicle_type_id: 's', form_factor: 'scooter_standing', propulsion_type: 'electric' }, { vehicle_type_id: 'm', form_factor: 'bicycle', propulsion_type: 'human' }] } }
  const [s] = gbfsStationen(info, status, typen)
  assert.equal(s.name, 'Beispiel'); assert.equal(s.ebikes, 2); assert.equal(s.velos, 3)
  assert.equal(s.stand, JETZT - 600_000); assert.equal(s.rueckgabe, false)
})
test('Legacy-Feed: Akku 0 zählt nicht; fehlende Fahrzeugliste ist keine bestätigte Verfügbarkeit', () => {
  const roh = { stations: [{ id: 1, longitude: 8.53, latitude: 47.38, state: { id: 1 }, vehicles: [{ type: { id: 2 }, ebike_battery_level: 0 }, { type: { id: 2 } }, { type: { id: 1 } }, { type: { id: 3 } }] }, { id: 2, longitude: 8.54, latitude: 47.38, state: { id: 1 } }] }
  const [a, b] = publibikeStationen(roh, JETZT)
  assert.equal(a.ebikes, 1); assert.equal(a.velos, 1); assert.equal(b.stand, null)
})
