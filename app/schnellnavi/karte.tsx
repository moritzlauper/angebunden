'use client'

import { useEffect, useRef, useState } from 'react'
import { Map, Marker, NavigationControl, Popup, setWorkerUrl, type GeoJSONSource } from 'maplibre-gl'
import { TINTE, ZIEL } from '../farben'
import { STUFEN, linienNachStufe } from '../velonavi/stufen'
import { aktuell, meter, type Koordinate, type Ort, type Station, type Verbindung } from './typen'
import { linienFarben, kurzDauer } from './darstellung'
import { KameraAutomatik, kartenRand } from './kamera'
import type { Standort } from './standort'
import styles from './schnellnavi.module.css'

const LEER = { type: 'FeatureCollection' as const, features: [] }
export default function Karte(props: {
  stationen: Station[]; verbindung?: Verbindung; von: Ort | null; nach: Ort | null; jetzt: number
  position: Standort | null; standortFokus: number; standortLaedt: boolean; onStandort: () => void
  onOrt: (art: 'von' | 'nach', koordinaten: Koordinate) => void; feld: 'von' | 'nach' | null; mobil: boolean; deckung: number
  kameraAnlass: string
}) {
  const { stationen, verbindung, von, nach, jetzt, position, standortFokus, standortLaedt, onStandort, mobil, deckung } = props
  const container = useRef<HTMLDivElement>(null), ref = useRef<Map | null>(null), aktuellRef = useRef(props)
  aktuellRef.current = props
  const marken = useRef<{ von?: Marker; nach?: Marker }>({}), wechsel = useRef<Marker[]>([])
  const [bereit, setBereit] = useState(false), [fehler, setFehler] = useState(false)
  const farben = linienFarben(verbindung), klickSperre = useRef(0)
  const kamera = useRef(new KameraAutomatik())
  const beschriftungenAusrichten = useRef(() => {})
  useEffect(() => {
    if (!container.current) return
    let m: Map
    try {
      setWorkerUrl('/maplibre/maplibre-gl-worker.mjs')
      const dicht = window.devicePixelRatio > 1.5, px = Math.round(512 * (dicht ? 2 : 1) * 1.5)
      m = new Map({ container: container.current, center: [8.535, 47.38], zoom: 12.8, attributionControl: { compact: true },
        style: { version: 8, sources: {
          stadt: { type: 'raster', tileSize: 512, tiles: [`https://www.ogd.stadt-zuerich.ch/wms/geoportal/Basiskarte_Zuerich_Raster?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=Basiskarte%20Z%C3%BCrich%20Raster&STYLES=&CRS=EPSG:3857&BBOX={bbox-epsg-3857}&WIDTH=${px}&HEIGHT=${px}&FORMAT=image/png${dicht ? '&DPI=192' : ''}`], attribution: 'Karte © Stadt Zürich · Wegenetz © OpenStreetMap' },
          stationen: { type: 'geojson', data: LEER }, route: { type: 'geojson', data: LEER }, wechsel: { type: 'geojson', data: LEER }, standort: { type: 'geojson', data: LEER },
        }, layers: [
          { id: 'basis', type: 'raster', source: 'stadt' },
          { id: 'stationen', type: 'circle', source: 'stationen', paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 3, 15, 6], 'circle-color': ['case', ['get', 'verfuegbar'], '#146e52', '#969592'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5 } },
          { id: 'route-rand', type: 'line', source: 'route', paint: { 'line-color': '#fff', 'line-width': 8 } },
          { id: 'route', type: 'line', source: 'route', paint: { 'line-color': ['get', 'farbe'], 'line-width': 4, 'line-dasharray': ['case', ['get', 'gestrichelt'], ['literal', [1, 1.5]], ['literal', [1, 0]]] } },
          { id: 'wechsel', type: 'circle', source: 'wechsel', paint: { 'circle-radius': 5, 'circle-color': '#fff', 'circle-stroke-color': ['get', 'farbe'], 'circle-stroke-width': 2.5 } },
          { id: 'standort-genauigkeit', type: 'fill', source: 'standort', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': '#2479e9', 'fill-opacity': .12 } },
          { id: 'standort-punkt', type: 'circle', source: 'standort', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 7, 'circle-color': ['case', ['get', 'aktuell'], '#2479e9', '#969592'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 3 } },
        ] },
      })
    } catch { setFehler(true); return }
    ref.current = m
    m.addControl(new NavigationControl({ showCompass: false }), 'top-right')
    m.on('load', () => setBereit(true))
    m.on('movestart', e => { if (e.originalEvent) kamera.current.bewegt() })
    // Beschriftungen sichtbarer Punkte am Rand vollständig lesbar halten.
    const ausrichten = () => {
      const breite = m.getContainer().clientWidth
      for (const marker of wechsel.current) {
        const el = marker.getElement(), x = m.project(marker.getLngLat()).x, halb = el.offsetWidth / 2 + 8
        const dx = x >= 0 && x <= breite ? Math.max(halb, Math.min(breite - halb, x)) - x : 0
        marker.setOffset([dx, el.dataset.fuss === 'true' ? 8 : -8])
      }
    }
    beschriftungenAusrichten.current = ausrichten
    m.on('move', ausrichten)
    m.on('click', e => {
      if (Date.now() < klickSperre.current) return
      const f = m.queryRenderedFeatures(e.point, { layers: ['stationen'] })[0]
      if (f?.geometry.type === 'Point') {
        const p = f.properties, el = document.createElement('div'), titel = document.createElement('strong'), beschr = document.createElement('p'), rueck = document.createElement('p')
        titel.textContent = String(p.name); beschr.textContent = p.aktuell ? `${p.ebikes} E-Bikes · ${p.velos} Velos` : 'Verfügbarkeit veraltet oder unbekannt'; rueck.textContent = p.rueckgabe ? 'Rückgabe laut Stationsstatus möglich' : 'Keine bestätigte Rückgabe'
        el.append(titel, beschr, rueck); new Popup({ maxWidth: '260px' }).setLngLat(f.geometry.coordinates as Koordinate).setDOMContent(el).addTo(m); return
      }
      const p: Koordinate = [e.lngLat.lng, e.lngLat.lat], state = aktuellRef.current
      const feld = state.feld ?? (!state.von ? 'von' : !state.nach ? 'nach' : null)
      if (feld) { state.onOrt(feld, p); return }
      const el = document.createElement('div'), popup = new Popup().setLngLat(p)
      for (const [art, text] of [['von', 'Route von hier'], ['nach', 'Route hierhin']] as const) {
        const b = document.createElement('button'); b.type = 'button'; b.textContent = text; b.style.cssText = 'display:block;padding:8px 6px;width:100%;text-align:left;cursor:pointer;font-size:14px'
        b.onclick = () => { popup.remove(); aktuellRef.current.onOrt(art, p) }; el.append(b)
      }
      popup.setDOMContent(el).addTo(m)
    })
    m.on('mouseenter', 'stationen', () => { m.getCanvas().style.cursor = 'pointer' }); m.on('mouseleave', 'stationen', () => { m.getCanvas().style.cursor = '' })
    const observer = new ResizeObserver(() => m.resize()); observer.observe(container.current)
    return () => { observer.disconnect(); wechsel.current.forEach(w => w.remove()); Object.values(marken.current).forEach(w => w.remove()); marken.current = {}; ref.current = null; m.remove() }
  }, [])
  useEffect(() => {
    const m = ref.current; if (!bereit || !m) return
    ;(m.getSource('stationen') as GeoJSONSource).setData({ type: 'FeatureCollection', features: stationen.map(s => ({ type: 'Feature', geometry: { type: 'Point', coordinates: s.koordinaten }, properties: {
      name: s.name, ebikes: s.ebikes, velos: s.velos, aktuell: aktuell(s, jetzt), verfuegbar: aktuell(s, jetzt) && s.ausleihe && s.ebikes > 0, rueckgabe: aktuell(s, jetzt) && s.rueckgabe,
    } })) })
  }, [bereit, stationen, jetzt])
  useEffect(() => {
    const m = ref.current; if (!bereit || !m) return
    for (const [art, ort] of [['von', von], ['nach', nach]] as const) {
      if (!ort) { marken.current[art]?.remove(); delete marken.current[art]; continue }
      if (marken.current[art]) { marken.current[art]!.setLngLat(ort.koordinaten); continue }
      const el = document.createElement('div'), punkt = document.createElement('span')
      el.style.cssText = 'width:34px;height:34px;display:grid;place-items:center;cursor:grab'
      punkt.style.cssText = `width:22px;height:22px;border-radius:50%;border:3px solid white;box-shadow:0 1px 4px #0006;background:${art === 'von' ? TINTE : ZIEL}`
      el.append(punkt); el.tabIndex = 0; el.setAttribute('role', 'button'); el.setAttribute('aria-label', `${art === 'von' ? 'Start' : 'Ziel'} verschieben`); el.title = 'Ziehen oder mit den Pfeiltasten verschieben'
      const mk = new Marker({ element: el, draggable: true }).setLngLat(ort.koordinaten).addTo(m)
      const melden = () => { const p = mk.getLngLat(); aktuellRef.current.onOrt(art, [p.lng, p.lat]) }
      mk.on('dragend', () => { klickSperre.current = Date.now() + 400; melden() }); el.addEventListener('click', e => e.stopPropagation())
      el.addEventListener('keydown', e => { if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return; e.preventDefault(); const p = mk.getLngLat(), d = e.shiftKey ? 50 : 10; mk.setLngLat([p.lng + (e.key === 'ArrowRight' ? d : e.key === 'ArrowLeft' ? -d : 0) / 75400, p.lat + (e.key === 'ArrowUp' ? d : e.key === 'ArrowDown' ? -d : 0) / 111133]); melden() })
      marken.current[art] = mk
    }
  }, [bereit, von, nach])
  useEffect(() => {
    const m = ref.current; if (!bereit || !m) return
    const farben = linienFarben(verbindung)
    const features = (verbindung?.abschnitte ?? []).flatMap(a => {
      if (a.koordinaten.length < 2) return []
      if (a.art === 'ebike' || a.art === 'velo') return linienNachStufe(a.koordinaten, a.stufen ?? []).features.map(f => ({ ...f, properties: { farbe: STUFEN[f.properties.stufe]?.farbe ?? STUFEN[0].farbe, gestrichelt: f.properties.stufe === 0 } }))
      return [{ type: 'Feature' as const, geometry: { type: 'LineString' as const, coordinates: a.koordinaten }, properties: { farbe: a.art === 'oev' ? farben.get(a.linie ?? 'ÖV')! : '#605c59', gestrichelt: a.art === 'fuss' } }]
    })
    ;(m.getSource('route') as GeoJSONSource).setData({ type: 'FeatureCollection', features })
    wechsel.current.forEach(w => w.remove()); wechsel.current = []
    const punkte = new globalThis.Map<string, { p: Koordinate; texte: string[]; farbe: string; detail: string[]; fuss: boolean }>()
    const markiere = (p: Koordinate, text: string, farbe: string, detail: string, fuss = false) => {
      const key = p.map(n => n.toFixed(5)).join('/'), alt = !fuss ? [...punkte.values()].find(a => !a.fuss && meter(a.p, p) < 25) : undefined
      if (alt) { if (!alt.texte.includes(text)) alt.texte.push(text); alt.detail.push(detail) } else punkte.set(key, { p, texte: [text], farbe, detail: [detail], fuss })
    }
    for (const a of verbindung?.abschnitte ?? []) {
      if (a.art === 'oev') { markiere(a.koordinaten[0], a.linie ?? 'ÖV', farben.get(a.linie ?? 'ÖV')!, `Einsteigen: ${a.von}`); markiere(a.koordinaten.at(-1)!, a.linie ?? 'ÖV', farben.get(a.linie ?? 'ÖV')!, `Aussteigen: ${a.nach}`) }
      else if (a.art === 'ausleihen' || a.art === 'abgeben') markiere(a.koordinaten[0], a.art === 'ausleihen' ? 'Bike holen' : 'Bike abgeben', '#146e52', a.von)
      else if (a.art === 'fuss' && a.ende - a.start >= 20_000 && a.koordinaten.length > 1) markiere(a.koordinaten[Math.floor(a.koordinaten.length / 2)], `${kurzDauer(a.ende - a.start)} zu Fuss`, '#605c59', `${a.von} → ${a.nach}`, true)
    }
    for (const p of punkte.values()) {
      const el = document.createElement('div'); el.title = p.detail.join('\n'); el.dataset.fuss = String(p.fuss)
      p.texte.forEach((text, i) => { if (i) el.append(' · '); const teil = document.createElement('span'); teil.textContent = text; teil.style.color = farben.get(text) ?? p.farbe; el.append(teil) })
      el.style.cssText = `padding:3px 7px;background:#fff;border:2px solid ${p.farbe};border-radius:999px;box-shadow:0 1px 4px #0003;color:${p.farbe};font-size:12px;font-weight:650;white-space:nowrap;pointer-events:none`
      wechsel.current.push(new Marker({ element: el, anchor: p.fuss ? 'top' : 'bottom', offset: [0, p.fuss ? 8 : -8] }).setLngLat(p.p).addTo(m))
    }
    beschriftungenAusrichten.current()
    ;(m.getSource('wechsel') as GeoJSONSource).setData({ type: 'FeatureCollection', features: [...punkte.values()].filter(p => !p.fuss).map(p => ({ type: 'Feature', properties: { farbe: p.farbe }, geometry: { type: 'Point', coordinates: p.p } })) })
    const coords = features.flatMap(f => f.geometry.coordinates); if (!coords.length) for (const p of [von, nach]) if (p) coords.push(p.koordinaten)
    if (!coords.length) return
    const { mobil, deckung, kameraAnlass } = aktuellRef.current
    // Worker-Zwischenstände enthalten neue Objekte, oft aber dieselbe Route.
    // Weder diese Meldungen noch Live-Updates dürfen manuellen Zoom zurücksetzen.
    if (!kamera.current.aktualisieren(kameraAnlass, JSON.stringify(coords))) return
    const padding = kartenRand(m.getContainer().clientWidth, m.getContainer().clientHeight, mobil, deckung)
    // fitBounds verrechnet den Rand einmalig; easeTo({ padding }) würde ihn
    // dauerhaft speichern und beim Wechsel aufs Handy den Ausschnitt verzerren.
    m.setPadding({ top: 0, bottom: 0, left: 0, right: 0 })
    m.fitBounds([[Math.min(...coords.map(p => p[0])), Math.min(...coords.map(p => p[1]))], [Math.max(...coords.map(p => p[0])), Math.max(...coords.map(p => p[1]))]], { padding, maxZoom: coords.length === 1 ? 15 : 16, duration: 400 })
  }, [bereit, verbindung, von, nach, props.kameraAnlass])
  useEffect(() => {
    const m = ref.current; if (!bereit || !m) return
    const source = m.getSource('standort') as GeoJSONSource; if (!position) { source.setData(LEER); return }
    const [lon, lat] = position.ort.koordinaten, mx = 111_320 * Math.cos(lat * Math.PI / 180)
    const ring = Array.from({ length: 48 }, (_, i) => { const a = i / 48 * Math.PI * 2; return [lon + Math.cos(a) * position.genauigkeit / mx, lat + Math.sin(a) * position.genauigkeit / 111_133] }); ring.push(ring[0])
    source.setData({ type: 'FeatureCollection', features: [
      { type: 'Feature', properties: { aktuell: jetzt - position.zeit < 60_000 }, geometry: { type: 'Point', coordinates: [lon, lat] } },
      { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } },
    ] })
  }, [bereit, position, jetzt])
  useEffect(() => { const p = aktuellRef.current.position; if (bereit && p && standortFokus > 0) ref.current?.flyTo({ center: p.ort.koordinaten, zoom: 15, duration: 400 }) }, [bereit, standortFokus])
  return <section id="schnellnavi-karte" className={styles.karte} aria-label="Route und PubliBike-Velospot-Stationen auf der Karte">
    <div ref={container} className={styles.kartenflaeche} />
    <button type="button" className={styles.standortKnopf} onClick={onStandort} disabled={standortLaedt} aria-label="Meinen Standort als Start verwenden" title="Meinen Standort als Start verwenden"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden><circle cx="12" cy="12" r="7" stroke="currentColor" strokeWidth="1.8" /><circle cx="12" cy="12" r="2.5" fill="currentColor" /><path d="M12 2v3m0 14v3M2 12h3m14 0h3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg></button>
    {fehler && <p className={styles.kartenfehler}>Die Karte ist auf diesem Gerät nicht verfügbar. Die Verbindungssuche funktioniert weiterhin.</p>}
    <details className={styles.legende} open={!mobil} style={mobil ? { bottom: Math.max(deckung, 64) + 16 } : undefined}><summary>Linien und Velo-Farbstufen</summary>
      <div>{[...farben].map(([linie, farbe]) => <span key={linie}><i style={{ background: farbe }} />{linie}</span>)}<span><i style={{ background: '#605c59' }} />Zu Fuss</span></div>
      <div>{STUFEN.map(s => <span key={s.kurz}><i style={{ background: s.farbe }} />{s.kurz}</span>)}</div>
      <div><span><i style={{ background: '#146e52', borderRadius: '50%', width: 7, height: 7 }} />E-Bikes verfügbar</span><span><i style={{ background: '#969592', borderRadius: '50%', width: 7, height: 7 }} />Leer / unbekannt</span></div>
    </details>
    <div className={styles.kartenhinweis}>Start und Ziel ziehen · ÖV-Linien schematisch</div>
  </section>
}
