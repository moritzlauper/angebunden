import { ladeGraph, type VeloMeta } from '../velonavi/router.ts'
import { json } from './daten.ts'
import { baueNetz } from './netz.ts'
import { ladeAbfahrten, uebernehmeFahrten } from './oev.ts'
import { suche } from './router.ts'
import { meter, type Ort, type Suchauftrag, type WorkerAntwort } from './typen.ts'

const sende = (m: WorkerAntwort) => self.postMessage(m)
let grundlagen: Promise<{ g: ReturnType<typeof ladeGraph>; halte: Ort[] }> | null = null
function laden() {
  if (!grundlagen) grundlagen = (async () => {
    const [meta, roh] = await Promise.all([json('/data/zuerich/velo.json'), json('/data/zuerich/stops.geojson')])
    const m = meta as VeloMeta
    const r = await fetch(`/data/zuerich/velo.graph?v=${encodeURIComponent(m.erstellt)}`)
    if (!r.ok) throw new Error('Das Wegenetz konnte nicht geladen werden.')
    const g = ladeGraph(m, await r.arrayBuffer())
    const halte = (roh as { features: { properties: { name: string }; geometry: { coordinates: [number, number] } }[] }).features.map(f => ({ name: f.properties.name, koordinaten: f.geometry.coordinates }))
    return { g, halte }
  })().catch(error => { grundlagen = null; throw error })
  return grundlagen
}

self.onmessage = async (e: MessageEvent<Suchauftrag>) => {
  try {
    const { von, nach, optionen, abfahrt, daten } = e.data
    sende({ typ: 'fortschritt', text: 'Fusswege und alle verfügbaren Bike-Stationen verbinden …' })
    const { g, halte } = await laden()
    const net = baueNetz(g, von, nach, daten.stationen, halte, optionen)
    let result = suche(net, abfahrt, optionen)
    const gefragt = new Set<number>()
    let fehler = 0, fahrten = 0
    const hinweise = [...daten.hinweise]
    if (net.stationen.size < daten.stationen.length) hinweise.push(`${daten.stationen.length - net.stationen.size} Stationen liegen ausserhalb des begehbaren Wegenetzes.`)
    function senden(fertig: boolean) {
      sende({ typ: 'ergebnis', ergebnis: {
        verbindungen: result.verbindungen,
        abfragen: gefragt.size, haltestellen: net.fahrten.size, hinweise: [...hinweise], fertig,
      } })
    }
    senden(false)
    while (gefragt.size < optionen.abfragen) {
      const kandidaten = net.halte.filter(h => !gefragt.has(h.knoten) && result.ankunft.has(h.knoten))
        .map(h => ({ h, rang: result.ankunft.get(h.knoten)!.an + meter(h.koordinaten, nach.koordinaten) / 25 * 1000 }))
        .sort((a, b) => a.rang - b.rang)
        .slice(0, Math.min(4, optionen.abfragen - gefragt.size))
      if (!kandidaten.length) break
      for (const { h } of kandidaten) gefragt.add(h.knoten)
      sende({ typ: 'fortschritt', text: `ÖV und Bike kombinieren · ${gefragt.size} von bis zu ${optionen.abfragen} Abfahrtstafeln …` })
      const antworten = await Promise.allSettled(kandidaten.map(({ h }) => ladeAbfahrten(h, abfahrt)))
      for (const r of antworten) {
        if (r.status === 'fulfilled') fahrten += uebernehmeFahrten(net, r.value, abfahrt)
        else fehler++
      }
      result = suche(net, abfahrt, optionen)
      senden(false)
    }
    hinweise.push('Begrenzte ÖV-Suche: bis zu 80 Abfahrten pro abgefragter Haltestelle, maximal 90 Minuten Reisezeit. Weitere Verbindungen können schneller sein.')
    if (fehler) hinweise.push(`${fehler} ÖV-Abfragen sind fehlgeschlagen. Der Vergleich ist unvollständig.`)
    if (!fahrten) hinweise.push('Keine passenden ÖV-Fahrten erhalten. Es werden nur Fuss- und verfügbare Bikewege verglichen.')
    if (!result.verbindungen.length) hinweise.push('Innerhalb von 90 Minuten wurde keine Verbindung gefunden.')
    senden(true)
  } catch (err) {
    sende({ typ: 'fehler', text: err instanceof Error ? err.message : 'Die Verbindungssuche ist fehlgeschlagen.' })
  }
}
