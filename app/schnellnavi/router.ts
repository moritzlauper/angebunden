import { aktuell, type Abschnitt, type Optionen, type Verbindung } from './typen.ts'
import type { Fahrt, Netz, Weg } from './netz.ts'

type Modus = { art: 'fuss' | 'ebike' | 'velo'; netz: string }
type Schritt = { art: 'weg'; weg: Weg } | { art: 'fahrt'; fahrt: Fahrt } | { art: 'ausleihen' | 'abgeben' }
export type Label = {
  n: number; modus: number; mittel: number; an: number; a: number; wechsel: number
  vorher: Label | null; schritt: Schritt | null
}
export class MinHeap<T> {
  private werte: { zeit: number; wert: T }[] = []
  get size() { return this.werte.length }
  push(zeit: number, wert: T) {
    const e = { zeit, wert }; let i = this.werte.length; this.werte.push(e)
    while (i > 0) { const p = (i - 1) >> 1; if (this.werte[p].zeit <= zeit) break; this.werte[i] = this.werte[p]; i = p }
    this.werte[i] = e
  }
  pop(): T {
    const erste = this.werte[0], letzte = this.werte.pop()!
    if (this.werte.length) {
      let i = 0
      while (2 * i + 1 < this.werte.length) {
        let k = 2 * i + 1
        if (k + 1 < this.werte.length && this.werte[k + 1].zeit < this.werte[k].zeit) k++
        if (this.werte[k].zeit >= letzte.zeit) break
        this.werte[i] = this.werte[k]; i = k
      }
      this.werte[i] = letzte
    }
    return erste.wert
  }
}

/**
 * Zeitabhängiger Dijkstra auf Fuss-, Leihvelo- und ÖV-Schichten. Ein Bike
 * darf nur an einer kompatiblen Station zurückgegeben werden. ÖV ist nur
 * in der Fuss-Schicht erreichbar. Dadurch sind auch ÖV–Bike–ÖV und mehrere
 * Ausleihen möglich; kein pauschaler Bonus für ein bestimmtes Verkehrsmittel.
 * Die vier Masken vergleichen Fuss / Bike / ÖV / Kombination. Eine Bike-
 * Ergänzung zum ÖV muss die Ankunft gegenüber ÖV + Fussweg verbessern.
 * Durchgehend Velo zu fahren bleibt eine eigene Alternative: Es darf eine
 * hilfreiche ÖV-Bike-Kombination nicht aus den Ergebnissen verdrängen.
 */
export function suche(net: Netz, abfahrt: number, o: Optionen, jetzt = Date.now()) {
  const modi: Modus[] = [{ art: 'fuss', netz: '' }]
  for (const netz of new Set([...net.stationen.values()].map(s => s.netz))) {
    modi.push({ art: 'ebike', netz })
    if (o.normaleVelos) modi.push({ art: 'velo', netz })
  }
  const heap = new MinHeap<Label>(), beste = new Map<string, Label[]>()
  const ankunft = new Map<number, Label>(), ziele = new Map<number, Label>()
  const ende = abfahrt + 90 * 60_000
  const key = (l: Label) => `${l.n}/${l.modus}/${l.mittel}/${l.modus ? l.a : -1}`
  const besser = (a: Label, b?: Label) => !b || a.an < b.an || (a.an === b.an && a.wechsel < b.wechsel)
  function set(l: Label) {
    if (!Number.isFinite(l.an) || l.an > ende) return
    const k = key(l), alt = beste.get(k) ?? []
    // Auch späteres Eintreffen mit weniger Wechseln behalten: Beide können
    // denselben Anschluss erreichen. Nur Zeit allein würde unnötige Umwege wählen.
    if (alt.some(a => a.an <= l.an && a.wechsel <= l.wechsel)) return
    beste.set(k, [...alt.filter(a => !(l.an <= a.an && l.wechsel <= a.wechsel)), l]); heap.push(l.an, l)
  }
  set({ n: net.start, modus: 0, mittel: 0, an: abfahrt, a: -1, wechsel: 0, vorher: null, schritt: null })
  while (heap.size) {
    const l = heap.pop()
    if (!beste.get(key(l))?.includes(l)) continue
    const modus = modi[l.modus]
    if (l.modus === 0) {
      if (besser(l, ankunft.get(l.n))) ankunft.set(l.n, l)
      if (l.n === net.ziel && besser(l, ziele.get(l.mittel))) ziele.set(l.mittel, l)
    }
    for (const weg of net.wege[l.n]) {
      const sek = weg[modus.art] + (l.modus ? net.abbiegen(l.n, l.a, weg.a) : 0)
      set({ ...l, n: weg.nach, mittel: l.modus && weg.a >= 0 && weg.meter > 0 ? l.mittel | 1 : l.mittel, an: l.an + sek * 1000, a: weg.a < 0 ? l.a : weg.a, vorher: l, schritt: { art: 'weg', weg } })
    }
    const station = net.stationen.get(l.n)
    if (station && aktuell(station, jetzt)) {
      if (l.modus === 0 && station.ausleihe) {
        for (let m = 1; m < modi.length; m++) {
          if (modi[m].netz !== station.netz || (modi[m].art === 'ebike' ? station.ebikes : station.velos) < 1) continue
          set({ ...l, modus: m, an: l.an + o.ausleihen * 1000, a: -1, wechsel: l.wechsel + 1, vorher: l, schritt: { art: 'ausleihen' } })
        }
      } else if (l.modus !== 0 && station.rueckgabe && station.netz === modus.netz) {
        set({ ...l, modus: 0, an: l.an + o.abgeben * 1000, a: -1, vorher: l, schritt: { art: 'abgeben' } })
      }
    }
    if (l.modus === 0) for (const fahrt of net.fahrten.get(l.n) ?? []) {
      if (fahrt.ab < l.an + o.umsteigen * 1000 || fahrt.an < fahrt.ab) continue
      set({ n: fahrt.nach, modus: 0, mittel: l.mittel | 2, an: fahrt.an, a: -1, wechsel: l.wechsel + 1, vorher: l, schritt: { art: 'fahrt', fahrt } })
    }
  }
  return {
    ankunft,
    verbindungen: [...ziele.values()]
      .filter(l => ![...ziele.values()].some(a =>
        a.mittel !== l.mittel && (a.mittel & l.mittel) === a.mittel && a.an <= l.an
        // Ein schnellerer reiner Bikeweg ist kein Ersatz für eine ÖV-Reise
        // mit kurzen Bike-Anschlüssen. Nur ÖV/Fuss darf diese aussortieren.
        && !(l.mittel === 3 && a.mittel === 1)))
      .sort((a, b) => a.an - b.an || a.wechsel - b.wechsel)
      .map(l => rekonstruiere(net, l, modi, abfahrt)),
  }
}

function rekonstruiere(net: Netz, ziel: Label, modi: Modus[], abfahrt: number): Verbindung {
  const kette: Label[] = []
  for (let l: Label | null = ziel; l?.vorher; l = l.vorher) kette.push(l)
  kette.reverse()
  const abschnitte: Abschnitt[] = []
  for (const l of kette) {
    const v = l.vorher!, s = l.schritt!
    const von = net.namen[v.n], nach = net.namen[l.n]
    if (s.art === 'weg') {
      const art = modi[v.modus].art, letzter = abschnitte.at(-1)
      const coords = net.geometrie(v.n, s.weg)
      if (letzter?.art === art) {
        letzter.ende = l.an; letzter.nach = nach || letzter.nach
        letzter.meter = (letzter.meter ?? 0) + s.weg.meter
        letzter.hoch = (letzter.hoch ?? 0) + (s.weg.hoch ?? 0)
        letzter.koordinaten.push(...coords.slice(1))
        letzter.stufen?.push(...coords.slice(1).map(() => s.weg.stufe ?? 0))
      } else abschnitte.push({ art, von, nach, start: v.an, ende: l.an, koordinaten: coords, meter: s.weg.meter, hoch: s.weg.hoch ?? 0, stufen: coords.map(() => s.weg.stufe ?? 0) })
    } else if (s.art === 'fahrt') {
      if (s.fahrt.ab > v.an) abschnitte.push({ art: 'warten', von, nach: von, start: v.an, ende: s.fahrt.ab, koordinaten: [net.punkte[v.n]] })
      abschnitte.push({ art: 'oev', von, nach, start: s.fahrt.ab, ende: l.an, koordinaten: s.fahrt.koordinaten, linie: s.fahrt.linie, richtung: s.fahrt.richtung, gleis: s.fahrt.gleis, live: s.fahrt.live, schematisch: true })
    } else abschnitte.push({ art: s.art, von, nach, start: v.an, ende: l.an, koordinaten: [net.punkte[l.n]], station: net.stationen.get(l.n) })
  }
  // Endpunkte der zusammengefassten Strassenstücke aus dem nächsten Wechsel.
  for (let i = 0; i < abschnitte.length; i++) {
    const a = abschnitte[i]
    if (a.art === 'fuss' || a.art === 'ebike' || a.art === 'velo') {
      a.von = i === 0 ? net.namen[net.start] : abschnitte[i - 1].nach
      a.nach = i === abschnitte.length - 1 ? net.namen[net.ziel] : abschnitte[i + 1].von
    }
  }
  return { id: String(ziel.mittel), start: abfahrt, ende: ziel.an, mittel: ziel.mittel, abschnitte }
}
