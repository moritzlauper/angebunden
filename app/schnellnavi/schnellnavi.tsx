'use client'

import { useCallback, useEffect, useId, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { Menue } from '../menue'
import { Wortmarke } from '../marke'
import { bauIndex, suchen, type Eintrag } from '../suche'
import { ladeStationen } from './daten'
import { alsStandort, holeStandort, positionsFehler, type Standort } from './standort'
import { aktuell, inZuerich, STANDARD, type Abschnitt, type Optionen, type Ort, type Stationsdaten, type Suchergebnis, type Verbindung, type WorkerAntwort } from './typen'
import styles from './schnellnavi.module.css'

const Karte = dynamic(() => import('./karte'), { ssr: false, loading: () => <div className={styles.karte}>Karte wird geladen …</div> })
const uhr = (t: number) => new Intl.DateTimeFormat('de-CH', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Zurich' }).format(t)
const dauer = (ms: number) => Math.max(1, Math.ceil(ms / 60_000))
const mittel = (v: Verbindung) => ['Zu Fuss', 'PubliBike Velospot', 'ÖV + Fussweg', 'ÖV + PubliBike Velospot'][v.mittel]
const artName = (a: Abschnitt) => ({ fuss: 'Gehen', ebike: 'E-Bike', velo: 'Velo', oev: a.linie ?? 'ÖV', warten: 'Warten / Einsteigen', ausleihen: 'Bike ausleihen', abgeben: 'Bike zurückgeben' })[a.art]
const ort = (e: Eintrag): Ort => ({ name: e.titel, koordinaten: [e.x, e.y] })

function Ortsfeld({ label, wert, onText, onWahl, index, bereit }: { label: string; wert: string; onText: (s: string) => void; onWahl: (o: Ort) => void; index: Eintrag[]; bereit: boolean }) {
  const id = useId(), [offen, setOffen] = useState(false), [aktiv, setAktiv] = useState(0)
  const treffer = offen ? suchen(index, wert, 6) : []
  const waehlen = (e: Eintrag) => { onText(e.titel); onWahl(ort(e)); setOffen(false) }
  return <div className={styles.ortsfeld}>
    <label htmlFor={id}>{label}</label>
    <input id={id} value={wert} placeholder={bereit ? 'Adresse, Ort oder Haltestelle' : 'Adressen werden geladen …'} autoComplete="off" role="combobox" aria-expanded={offen && treffer.length > 0} aria-controls={`${id}-treffer`} aria-autocomplete="list" aria-activedescendant={offen && treffer[aktiv] ? `${id}-${aktiv}` : undefined}
      onChange={e => { onText(e.target.value); setOffen(true); setAktiv(0) }} onFocus={() => setOffen(true)} onBlur={() => setOffen(false)}
      onKeyDown={e => {
        if (e.key === 'Escape') setOffen(false)
        if (e.key === 'ArrowDown') { e.preventDefault(); setAktiv(i => Math.min(treffer.length - 1, i + 1)); setOffen(true) }
        if (e.key === 'ArrowUp') { e.preventDefault(); setAktiv(i => Math.max(0, i - 1)) }
        if (e.key === 'Enter' && treffer[aktiv]) { e.preventDefault(); waehlen(treffer[aktiv]) }
      }} />
    {offen && treffer.length > 0 && <ul id={`${id}-treffer`} role="listbox" className={styles.treffer}>{treffer.map((e, i) => <li key={`${e.titel}-${e.x}-${e.y}`} id={`${id}-${i}`} role="option" aria-selected={i === aktiv} onMouseDown={ev => ev.preventDefault()} onClick={() => waehlen(e)}><strong>{e.titel}</strong><span>{e.unter ?? (e.art === 'adresse' ? 'Zürich' : 'Ort')}</span></li>)}</ul>}
    {offen && wert.length >= 2 && !treffer.length && bereit && <div className={styles.keinTreffer}>Keine passende Zürcher Adresse gefunden.</div>}
  </div>
}

export default function Schnellnavi() {
  const [index, setIndex] = useState<Eintrag[]>([]), [indexBereit, setIndexBereit] = useState(false)
  const [von, setVon] = useState<Ort | null>(null), [nach, setNach] = useState<Ort | null>(null)
  const [vonText, setVonText] = useState(''), [nachText, setNachText] = useState('')
  const [optionen, setOptionen] = useState<Optionen>(STANDARD)
  const [daten, setDaten] = useState<Stationsdaten | null>(null), [datenFehler, setDatenFehler] = useState('')
  const [jetzt, setJetzt] = useState(0), [ergebnis, setErgebnis] = useState<Suchergebnis | null>(null), [auswahl, setAuswahl] = useState<string | null>(null)
  const [sucht, setSucht] = useState(false), [fortschritt, setFortschritt] = useState(''), [fehler, setFehler] = useState('')
  const [standortLaedt, setStandortLaedt] = useState(false)
  const [position, setPosition] = useState<Standort | null>(null), [standortAktiv, setStandortAktiv] = useState(false), [standortFehler, setStandortFehler] = useState('')
  const [standortFokus, setStandortFokus] = useState(0), standortAuftrag = useRef(0)
  const worker = useRef<Worker | null>(null), alteSuche = useRef<{ von: Ort; nach: Ort; abfahrt: number } | null>(null), auftrag = useRef(0)
  const datenLaden = useCallback(async () => {
    try { setDaten(await ladeStationen()); setDatenFehler('') } catch (e) { setDatenFehler(e instanceof Error ? e.message : 'Stationsdaten nicht verfügbar.') }
    setJetzt(Date.now())
  }, [])
  useEffect(() => {
    let weg = false
    const controller = new AbortController()
    Promise.all(['velo-adressen.json', 'kultur.geojson', 'stops.geojson'].map(async p => {
      const r = await fetch(`/data/zuerich/${p}`, { signal: controller.signal }); if (!r.ok) throw new Error('Adresssuche konnte nicht geladen werden.'); return r.json()
    })).then(([adressen, kultur, halte]) => {
      if (weg) return
      const haeuser = (adressen as [string, string | null, number, number][]).map(([s, n, x, y]) => ({ properties: { s, n, x, y }, geometry: { coordinates: [x, y] } }))
      setIndex(bauIndex(haeuser, kultur.features, halte.features, {}, 'Zürich')); setIndexBereit(true)
    }).catch(e => { if (!weg) setFehler(e.message) })
    void datenLaden()
    const tick = setInterval(() => setJetzt(Date.now()), 15_000)
    const aktualisieren = setInterval(() => { if (document.visibilityState === 'visible') void datenLaden() }, 60_000)
    return () => { weg = true; auftrag.current++; standortAuftrag.current++; controller.abort(); clearInterval(tick); clearInterval(aktualisieren); worker.current?.terminate(); worker.current = null }
  }, [datenLaden])

  // Nach ausdrücklicher Aktivierung den blauen Punkt aktuell halten. Die
  // geplante Route bleibt ein fester Vergleich; neue Suchen holen einen frischen Start.
  useEffect(() => {
    if (!standortAktiv || !navigator.geolocation) return
    let id: number | null = null, aktiv = false
    const stoppen = () => { aktiv = false; if (id !== null) navigator.geolocation.clearWatch(id); id = null }
    const sichtbar = () => {
      stoppen()
      if (document.visibilityState !== 'visible') return
      aktiv = true
      id = navigator.geolocation.watchPosition(p => {
        if (!aktiv) return
        try { setPosition(alsStandort(p)); setStandortFehler('') } catch (e) { setStandortFehler((e as Error).message) }
      }, e => {
        if (!aktiv) return
        setStandortFehler(positionsFehler(e.code))
        if (e.code === 1) { stoppen(); setStandortAktiv(false); setPosition(null) }
      }, { enableHighAccuracy: true, maximumAge: 5_000, timeout: 30_000 })
    }
    sichtbar(); document.addEventListener('visibilitychange', sichtbar)
    return () => { stoppen(); document.removeEventListener('visibilitychange', sichtbar) }
  }, [standortAktiv])

  function abbrechen() { auftrag.current++; worker.current?.terminate(); worker.current = null; setSucht(false); setFortschritt('Suche abgebrochen.'); setErgebnis(null) }
  function aendern() { auftrag.current++; standortAuftrag.current++; setStandortLaedt(false); if (sucht) abbrechen(); setErgebnis(null); alteSuche.current = null; setFortschritt(''); setFehler('') }
  async function suchenJetzt(umfang = optionen.abfragen) {
    if (!von || !nach) { setFehler('Bitte Start und Ziel aus den Vorschlägen wählen.'); return }
    if (!inZuerich(von.koordinaten) || !inZuerich(nach.koordinaten)) { setFehler('Diese Suche ist auf Zürich begrenzt.'); return }
    if (von.koordinaten[0] === nach.koordinaten[0] && von.koordinaten[1] === nach.koordinaten[1]) { setFehler('Start und Ziel sind derselbe Ort.'); return }
    const nummer = ++auftrag.current
    setSucht(true); setFehler(''); setErgebnis(null); setAuswahl(null); setFortschritt('Stationsstatus prüfen …')
    let start = von
    if (von.istStandort) {
      setFortschritt('Aktuellen Standort bestimmen …')
      try {
        const p = await holeStandort()
        if (nummer !== auftrag.current) return
        start = p.ort; setVon(start); setPosition(p); setStandortFehler('')
      } catch (e) { if (nummer === auftrag.current) { setFehler((e as Error).message); setSucht(false) } return }
    }
    let aktuellDaten = daten
    try { aktuellDaten = await ladeStationen(); setDaten(aktuellDaten); setDatenFehler('') } catch { /* ÖV und Fuss bleiben verfügbar. */ }
    if (nummer !== auftrag.current) return
    const abfahrt = Date.now(); setJetzt(abfahrt)
    alteSuche.current = { von: start, nach, abfahrt }
    try {
      if (!worker.current) worker.current = new Worker(new URL('./suche.worker.ts', import.meta.url))
    } catch { setFehler('Die Berechnung wird von diesem Browser nicht unterstützt.'); setSucht(false); return }
    worker.current.onmessage = (e: MessageEvent<WorkerAntwort>) => {
      if (nummer !== auftrag.current) return
      const m = e.data
      if (m.typ === 'fortschritt') setFortschritt(m.text)
      else if (m.typ === 'fehler') { setFehler(m.text); setSucht(false) }
      else { setErgebnis(m.ergebnis); if (m.ergebnis.fertig) { setSucht(false); setFortschritt('Vergleich abgeschlossen.') } }
    }
    worker.current.onerror = () => { setFehler('Die Berechnung konnte nicht ausgeführt werden. Bitte erneut versuchen.'); setSucht(false); worker.current?.terminate(); worker.current = null }
    worker.current.postMessage({ von: start, nach, abfahrt, optionen: { ...optionen, abfragen: umfang }, daten: aktuellDaten ?? { stationen: [], abgerufen: abfahrt, quelle: '', hinweise: ['Keine Stationsdaten verfügbar. PubliBike Velospot kann nicht verglichen werden.'] } })
  }
  async function standort() {
    const nummer = ++standortAuftrag.current
    setStandortLaedt(true); setStandortFehler('')
    try {
      const p = await holeStandort()
      if (nummer !== standortAuftrag.current) return
      aendern(); setPosition(p); setStandortAktiv(true); setVon(p.ort); setVonText(p.ort.name); setStandortFokus(n => n + 1)
    } catch (e) { if (nummer === standortAuftrag.current) setStandortFehler((e as Error).message) }
    finally { if (nummer === standortAuftrag.current) setStandortLaedt(false) }
  }
  const route = ergebnis?.verbindungen.find(v => v.id === auswahl) ?? ergebnis?.verbindungen[0]
  const verfuegbar = daten?.stationen.filter(s => aktuell(s, jetzt) && s.ausleihe && s.ebikes > 0) ?? []
  const veraltet = !!alteSuche.current && jetzt - alteSuche.current.abfahrt > 60_000
  return <main className={styles.seite}>
    <header className={styles.kopf}><div className={styles.marke}><Menue aktiv="schnellnavi" /><Link href="/" aria-label="angebunden Startseite"><Wortmarke size={21} /></Link><span className={styles.trenner} /><span>Zürich</span></div><Link href="/" className={styles.velolink}>Mit eigenem Velo unterwegs</Link></header>
    <div className={styles.raster}>
      <aside className={styles.panel}>
        <div className={styles.einleitung}><div className={styles.kicker}>ÖV + PUBLIBIKE VELOSPOT + FUSSWEGE</div><h1>Schneller durch Zürich.</h1><p>Ein Weg. Alle Möglichkeiten.<br />Wir kombinieren die Verkehrsmittel für dich.</p></div>
        <form className={styles.form} onSubmit={e => { e.preventDefault(); void suchenJetzt() }}>
          <div className={styles.felder}><Ortsfeld label="Von" wert={vonText} onText={s => { aendern(); setVonText(s); setVon(null) }} onWahl={setVon} index={index} bereit={indexBereit} /><Ortsfeld label="Nach" wert={nachText} onText={s => { aendern(); setNachText(s); setNach(null) }} onWahl={setNach} index={index} bereit={indexBereit} /></div>
          <div className={styles.kleineAktionen}><button type="button" onClick={() => void standort()} disabled={standortLaedt}>{standortLaedt ? 'Standort suchen …' : 'Meinen Standort verwenden'}</button><button type="button" onClick={() => { aendern(); setVon(nach); setNach(von ? { ...von, istStandort: false } : null); setVonText(nachText); setNachText(vonText) }} aria-label="Start und Ziel tauschen">Tauschen</button></div>
          {(standortAktiv || standortFehler) && <div className={styles.standortStatus} aria-live="polite">{standortAktiv && position && <span>{jetzt - position.zeit > 60_000 ? 'Letzter Standort' : 'Standort aktiv'} · Genauigkeit ±{Math.ceil(position.genauigkeit)} m</span>}{standortFehler && <p role="alert">{standortFehler}</p>}{standortAktiv && <button type="button" onClick={() => { aendern(); setStandortAktiv(false); setPosition(null); setStandortFehler(''); setVon(v => v ? { ...v, istStandort: false } : null) }}>Standort ausschalten</button>}</div>}
          <label className={styles.checkbox}><input type="checkbox" checked={!optionen.normaleVelos} onChange={e => { aendern(); setOptionen({ ...optionen, normaleVelos: !e.target.checked }) }} /><span>Nur E-Bikes <small>Normale Velos standardmässig ausgeschlossen</small></span></label>
          <details className={styles.einstellungen}><summary>Zeit für Wechsel und Gehtempo</summary><div className={styles.einstellfelder}>{([
            ['ausleihen', 'Ausleihen', 30, 300, 15, 'Sek.'], ['abgeben', 'Rückgabe', 15, 180, 15, 'Sek.'], ['umsteigen', 'Einsteigepuffer', 15, 300, 15, 'Sek.'], ['gehTempo', 'Gehtempo', 2, 7, 0.2, 'km/h'],
          ] as const).map(([key, label, min, max, step, unit]) => <label key={key}>{label}<span><input type="number" min={min} max={max} step={step} value={optionen[key]} onChange={e => { const n = e.target.valueAsNumber; if (Number.isFinite(n) && n >= min && n <= max) { aendern(); setOptionen({ ...optionen, [key]: n }) } }} />{unit}</span></label>)}</div></details>
          <button type="submit" className={styles.suchen} disabled={sucht || standortLaedt || !indexBereit}>Ab jetzt vergleichen</button>
          {sucht && <button type="button" className={styles.abbrechen} onClick={abbrechen}>Suche abbrechen</button>}
          {fehler && <p role="alert" className={styles.fehler}>{fehler}</p>}
        </form>
        <section className={styles.datenstatus} aria-label="Datenstand"><span className={styles.statuspunkt} data-live={verfuegbar.length > 0} /><div><strong>{daten ? `${verfuegbar.length} Stationen mit aktuellen E-Bikes` : datenFehler ? 'Keine Stationsdaten verfügbar' : 'Stationsdaten werden geladen'}</strong><p>{daten ? `${daten.stationen.length} Stationen bekannt · Abruf ${uhr(daten.abgerufen)}` : 'ÖV und Fusswege bleiben bei einem Ausfall verfügbar.'}</p>{daten && !verfuegbar.length && <p>Derzeit keine E-Bike-Verfügbarkeit bestätigt. Alte Daten werden ausgeschlossen.</p>}{datenFehler && <p className={styles.warntext}>{datenFehler}</p>}</div></section>
        {!ergebnis && !sucht && <div className={styles.leer}><h2>Von Haustür zu Haustür.</h2><p>Zum Beispiel mit dem Bus bis zur Bike-Station, weiter mit dem E-Bike und die letzten Meter zu Fuss. Wartezeit und Bikewechsel zählen mit.</p><button type="button" onClick={() => {
          aendern(); const a = { name: 'Zürich Altstetten', koordinaten: [8.4889, 47.3915] as [number, number] }, b = { name: 'Kunsthaus Zürich', koordinaten: [8.5483, 47.3703] as [number, number] }; setVon(a); setNach(b); setVonText(a.name); setNachText(b.name)
        }}>Altstetten – Kunsthaus ausprobieren</button></div>}
        <div aria-live="polite" className={styles.fortschritt}>{sucht && <span className={styles.spinner} />}{fortschritt}</div>
        {ergebnis && <section className={styles.ergebnisse} aria-label="Verbindungen">
          <div className={styles.ergebniskopf}><h2>{sucht ? 'Bisher gefunden' : 'Schnellste gefundene Wege'}</h2><span>Ab {uhr(alteSuche.current!.abfahrt)}</span></div>
          <p className={styles.hinweis}>Der Vergleich umfasst einen Teil des ÖV-Fahrplans. Weitere Verbindungen können schneller sein.</p>
          {ergebnis.hinweise.filter(h => /fehlgeschlagen|Keine passenden ÖV/.test(h)).map(h => <p key={h} className={styles.fehler}>{h}</p>)}
          {veraltet && <p className={styles.hinweis}>Diese Suche ist über eine Minute alt. Für aktuelle Abfahrten und Bikes erneut vergleichen.</p>}
          {ergebnis.verbindungen.length === 0 && <p>Noch keine erreichbare Verbindung gefunden.</p>}
          <div className={styles.verbindungen}>{ergebnis.verbindungen.map((v, i) => <button key={v.id} type="button" className={styles.verbindung} data-aktiv={route?.id === v.id} onClick={() => setAuswahl(v.id)} aria-pressed={route?.id === v.id}>
            <div><span className={styles.routenname}>{mittel(v)}{i === 0 && <small>Schnellste gefunden</small>}</span><span className={styles.zeit}>{dauer(v.ende - v.start)} <small>Min.</small></span></div>
            <div><span className={styles.kette}>{v.abschnitte.filter(a => a.art === 'oev' || a.art === 'ebike' || a.art === 'velo').map((a, k) => <span data-art={a.art} key={k}>{artName(a)}</span>)}{v.mittel === 0 && 'Durchgehend zu Fuss'}</span><span className={styles.ankunft}>an {uhr(v.ende)}</span></div>
          </button>)}</div>
          {route && <div className={styles.details}><h3>Dein Weg <span>{uhr(route.start)} – {uhr(route.ende)}</span></h3><ol className={styles.ablauf}>{route.abschnitte.filter(a => a.ende - a.start > 1000).map((a, i) => <li key={i} data-art={a.art}><time>{uhr(a.start)}</time><div><strong>{artName(a)} <span>{dauer(a.ende - a.start)} Min.</span></strong><p>{a.art === 'warten' || a.art === 'ausleihen' || a.art === 'abgeben' ? a.von : `${a.von} → ${a.nach}`}</p>{a.art === 'oev' && <small>Richtung {a.richtung}{a.gleis ? ` · Gleis / Kante ${a.gleis}` : ''} · {a.live ? 'Mit Prognose' : 'Fahrplan, keine bestätigte Prognose'}</small>}{a.meter !== undefined && <small>{a.meter < 1000 ? `${Math.round(a.meter)} m` : `${(a.meter / 1000).toFixed(1)} km`}{a.art === 'ebike' ? ' · Fahrzeit geschätzt' : ''}</small>}{a.art === 'ausleihen' && a.station && <small>{a.station.ebikes} E-Bikes gemeldet · Stand {a.station.stand ? uhr(a.station.stand) : 'unbekannt'}</small>}</div></li>)}</ol><a href="#schnellnavi-karte" className={styles.zurKarte}>Route auf der Karte ansehen</a></div>}
          {!sucht && ergebnis.abfragen < 48 && <button type="button" className={styles.erweitern} onClick={() => void suchenJetzt(48)}>Mehr ÖV-Haltestellen prüfen</button>}
          <div className={styles.suchumfang}>{ergebnis.abfragen} Abfahrtstafeln abgefragt · Fahrten an {ergebnis.haltestellen} Haltestellen</div>
        </section>}
        <details className={styles.transparenz}><summary>Daten und Genauigkeit</summary><p>Die Suche vergleicht den geladenen Fahrplanausschnitt mit Fusswegen und PubliBike Velospot. Sie kann zusätzliche, schnellere ÖV-Verbindungen übersehen. ÖV-Prognosen werden verwendet, soweit die Quelle sie liefert.</p><p>Fuss- und Velofahrzeiten sind Schätzungen. E-Bikes: 20 km/h in der Ebene, mit Abzügen für Steigung, Belag und Ampeln. Bikeverfügbarkeit gilt beim Abruf; eine spätere Abholung ist nicht reserviert. Kurze Zugänge zum Wegenetz sind angenähert.</p><p>Eine Ausleihe und eine Rückgabe brauchen einen bestätigten Status, höchstens fünf Minuten alt. Ein leerer oder alter Feed wird nie als aktuelle Verfügbarkeit ausgegeben.</p>{(ergebnis?.hinweise ?? daten?.hinweise ?? []).map(h => <p key={h}>{h}</p>)}<p>Quellen: <a href="https://www.publibike.ch/de/karte" target="_blank" rel="noreferrer">PubliBike Velospot</a>, <a href="https://api.mobidata-bw.de/sharing/gbfs/v3/velospot_ch/gbfs" target="_blank" rel="noreferrer">MobiData BW / Velospot</a>, <a href="https://transport.opendata.ch/docs.html" target="_blank" rel="noreferrer">Transport API</a>, Stadt Zürich und OpenStreetMap.</p></details>
        <p className={styles.fussnote}>Früher ankommen, mit den gerade verfügbaren Möglichkeiten.</p>
      </aside>
      <Karte stationen={daten?.stationen ?? []} verbindung={route} von={von} nach={nach} jetzt={jetzt} position={position} standortFokus={standortFokus} standortLaedt={standortLaedt} onStandort={() => void standort()} />
    </div>
  </main>
}
