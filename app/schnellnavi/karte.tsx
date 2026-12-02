'use client'

import { useEffect, useRef, useState } from 'react'
import { Map, NavigationControl, Popup, setWorkerUrl, type GeoJSONSource } from 'maplibre-gl'
import { aktuell, type Ort, type Station, type Verbindung } from './typen'
import type { Standort } from './standort'
import styles from './schnellnavi.module.css'

const LEER = { type: 'FeatureCollection' as const, features: [] }
export default function Karte({ stationen, verbindung, von, nach, jetzt, position, standortFokus, standortLaedt, onStandort }: {
  stationen: Station[]; verbindung?: Verbindung; von: Ort | null; nach: Ort | null; jetzt: number
  position: Standort | null; standortFokus: number; standortLaedt: boolean; onStandort: () => void
}) {
  const container = useRef<HTMLDivElement>(null), ref = useRef<Map | null>(null)
  const [bereit, setBereit] = useState(false), [fehler, setFehler] = useState(false)
  const positionRef = useRef(position); positionRef.current = position
  useEffect(() => {
    if (!container.current) return
    let m: Map
    try {
      setWorkerUrl('/maplibre/maplibre-gl-worker.mjs')
      m = new Map({
        container: container.current, center: [8.535, 47.38], zoom: 12.8, attributionControl: { compact: true },
        style: { version: 8, sources: {
          stadt: { type: 'raster', tileSize: 512, tiles: ['https://www.ogd.stadt-zuerich.ch/wms/geoportal/Basiskarte_Zuerich_Raster?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=Basiskarte%20Z%C3%BCrich%20Raster&STYLES=&CRS=EPSG:3857&BBOX={bbox-epsg-3857}&WIDTH=512&HEIGHT=512&FORMAT=image/png'], attribution: 'Karte © Stadt Zürich · Wegenetz © OpenStreetMap' },
          stationen: { type: 'geojson', data: LEER }, route: { type: 'geojson', data: LEER }, orte: { type: 'geojson', data: LEER }, standort: { type: 'geojson', data: LEER },
        }, layers: [
          { id: 'basis', type: 'raster', source: 'stadt', paint: { 'raster-saturation': -0.7, 'raster-opacity': 0.9 } },
          { id: 'route-rand', type: 'line', source: 'route', paint: { 'line-color': '#fff', 'line-width': 8 } },
          { id: 'route', type: 'line', source: 'route', paint: {
            'line-color': ['match', ['get', 'art'], 'oev', '#315bb5', 'ebike', '#146e52', 'velo', '#146e52', '#605c59'], 'line-width': 4,
            'line-dasharray': ['case', ['==', ['get', 'art'], 'fuss'], ['literal', [1, 1.5]], ['literal', [1, 0]]],
          } },
          { id: 'stationen', type: 'circle', source: 'stationen', paint: {
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 3, 15, 7],
            'circle-color': ['case', ['get', 'verfuegbar'], '#146e52', '#969592'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5,
          } },
          { id: 'orte', type: 'circle', source: 'orte', paint: { 'circle-radius': 9, 'circle-color': ['match', ['get', 'art'], 'von', '#18181b', '#9e2a2d'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 3 } },
          { id: 'standort-genauigkeit', type: 'fill', source: 'standort', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': '#2479e9', 'fill-opacity': .12 } },
          { id: 'standort-punkt', type: 'circle', source: 'standort', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 8, 'circle-color': ['case', ['get', 'aktuell'], '#2479e9', '#969592'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 3 } },
        ] },
      })
    } catch { setFehler(true); return }
    ref.current = m
    m.addControl(new NavigationControl({ showCompass: false }), 'top-right')
    m.on('load', () => setBereit(true))
    m.on('click', 'stationen', e => {
      const f = e.features?.[0]
      if (!f || f.geometry.type !== 'Point') return
      const p = f.properties, el = document.createElement('div')
      const titel = document.createElement('strong'); titel.textContent = String(p.name)
      const beschr = document.createElement('p'); beschr.textContent = p.aktuell ? `${p.ebikes} E-Bikes · ${p.velos} Velos` : 'Verfügbarkeit veraltet oder unbekannt'
      const rueck = document.createElement('p'); rueck.textContent = p.rueckgabe ? 'Rückgabe laut Stationsstatus möglich' : 'Keine bestätigte Rückgabe'
      el.append(titel, beschr, rueck)
      new Popup({ maxWidth: '260px' }).setLngLat(f.geometry.coordinates as [number, number]).setDOMContent(el).addTo(m)
    })
    m.on('mouseenter', 'stationen', () => { m.getCanvas().style.cursor = 'pointer' })
    m.on('mouseleave', 'stationen', () => { m.getCanvas().style.cursor = '' })
    const observer = new ResizeObserver(() => m.resize()); observer.observe(container.current)
    return () => { observer.disconnect(); ref.current = null; m.remove() }
  }, [])
  useEffect(() => {
    const m = ref.current
    if (!bereit || !m) return
    ;(m.getSource('stationen') as GeoJSONSource).setData({ type: 'FeatureCollection', features: stationen.map(s => ({
      type: 'Feature', geometry: { type: 'Point', coordinates: s.koordinaten }, properties: {
        name: s.name, ebikes: s.ebikes, velos: s.velos, aktuell: aktuell(s, jetzt), verfuegbar: aktuell(s, jetzt) && s.ausleihe && s.ebikes > 0,
        rueckgabe: aktuell(s, jetzt) && s.rueckgabe,
      },
    })) })
  }, [bereit, stationen, jetzt])
  useEffect(() => {
    const m = ref.current
    if (!bereit || !m) return
    const teile = verbindung?.abschnitte.filter(a => a.koordinaten.length > 1) ?? []
    ;(m.getSource('route') as GeoJSONSource).setData({ type: 'FeatureCollection', features: teile.map(a => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: a.koordinaten }, properties: { art: a.art } })) })
    ;(m.getSource('orte') as GeoJSONSource).setData({ type: 'FeatureCollection', features: [von, nach].flatMap((o, i) => o ? [{ type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates: o.koordinaten }, properties: { art: i ? 'nach' : 'von' } }] : []) })
    const coords = teile.flatMap(a => a.koordinaten)
    if (!coords.length) for (const p of [von, nach]) if (p) coords.push(p.koordinaten)
    if (coords.length > 1) m.fitBounds([
      [Math.min(...coords.map(p => p[0])), Math.min(...coords.map(p => p[1]))],
      [Math.max(...coords.map(p => p[0])), Math.max(...coords.map(p => p[1]))],
    ], { padding: 65, maxZoom: 15, duration: 500 })
    else if (coords.length === 1) m.flyTo({ center: coords[0], zoom: 14, duration: 500 })
  }, [bereit, verbindung, von, nach])
  useEffect(() => {
    const m = ref.current
    if (!bereit || !m) return
    const source = m.getSource('standort') as GeoJSONSource
    if (!position) { source.setData(LEER); return }
    const [lon, lat] = position.ort.koordinaten
    const mx = 111_320 * Math.cos(lat * Math.PI / 180)
    const ring = Array.from({ length: 48 }, (_, i) => {
      const a = i / 48 * Math.PI * 2
      return [lon + Math.cos(a) * position.genauigkeit / mx, lat + Math.sin(a) * position.genauigkeit / 111_133]
    })
    ring.push(ring[0])
    source.setData({ type: 'FeatureCollection', features: [
      { type: 'Feature', properties: { aktuell: jetzt - position.zeit < 60_000 }, geometry: { type: 'Point', coordinates: [lon, lat] } },
      { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } },
    ] })
  }, [bereit, position, jetzt])
  useEffect(() => {
    const p = positionRef.current
    if (bereit && p && standortFokus > 0) ref.current?.flyTo({ center: p.ort.koordinaten, zoom: 15, duration: 500 })
  }, [bereit, standortFokus])
  return <section id="schnellnavi-karte" className={styles.karte} aria-label="Route und PubliBike-Velospot-Stationen auf der Karte">
    <div ref={container} className={styles.kartenflaeche} />
    <button type="button" className={styles.standortKnopf} onClick={onStandort} disabled={standortLaedt} aria-label="Meinen Standort als Start verwenden" title="Meinen Standort als Start verwenden"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden><circle cx="12" cy="12" r="7" stroke="currentColor" strokeWidth="1.8" /><circle cx="12" cy="12" r="2.5" fill="currentColor" /><path d="M12 2v3m0 14v3M2 12h3m14 0h3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg></button>
    {fehler && <p className={styles.kartenfehler}>Die Karte ist auf diesem Gerät nicht verfügbar. Die Verbindungssuche funktioniert weiterhin.</p>}
    <div className={styles.legende}><span><i style={{ background: '#315bb5' }} />ÖV</span><span><i style={{ background: '#146e52' }} />E-Bikes verfügbar</span><span><i style={{ background: '#969592' }} />Leer / Status unbekannt</span></div>
    <div className={styles.kartenhinweis}>ÖV-Linien schematisch · Station für Details antippen</div>
  </section>
}
