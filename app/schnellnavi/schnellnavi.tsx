'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { Menue } from '../menue'
import { Wortmarke } from '../marke'
import { Suchleiste, bauIndex, suchen, type Eintrag } from '../suche'
import { ladeStationen } from './daten'
import { alsStandort, holeStandort, standortFuerSuche, positionsFehler, type Standort } from './standort'
import { aktuell, inZuerich, STANDARD, type Abschnitt, type Optionen, type Ort, type Stationsdaten, type Suchergebnis, type Verbindung, type WorkerAntwort } from './typen'
import styles from './schnellnavi.module.css'
import { Blatt, useMedienabfrage } from '../blatt'
import { ui } from '../velonavi/teile'
import { gehZeit, kurzDauer, linienFarben } from './darstellung'
import { meter } from './typen'

const Karte = dynamic(() => import('./karte'), { ssr: false, loading: () => <div className={styles.karte}>Karte wird geladen …</div> })
const uhr = (t: number) => new Intl.DateTimeFormat('de-CH', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Zurich' }).format(t)
const dauer = (ms: number) => Math.max(1, Math.ceil(ms / 60_000))
const mittel = (v: Verbindung) => ['Zu Fuss', 'PubliBike Velospot', 'ÖV + Fussweg', 'ÖV + PubliBike Velospot'][v.mittel]
const artName = (a: Abschnitt) => ({ fuss: 'Gehen', ebike: 'E-Bike', velo: 'Velo', oev: a.linie ?? 'ÖV', warten: 'Warten / Einsteigen', ausleihen: 'Bike ausleihen', abgeben: 'Bike zurückgeben' })[a.art]
const ort = (e: Eintrag): Ort => ({ name: e.titel, koordinaten: [e.x, e.y] })

function Ortsfeld({ label, wert, onText, onWahl, index, bereit, offen, onOffen }: { label: string; wert: string; onText: (s: string) => void; onWahl: (o: Ort) => void; index: Eintrag[]; bereit: boolean; offen: boolean; onOffen: (o: boolean) => void }) {
  return <div className={styles.ortsfeld} style={{ zIndex: offen ? 45 : label === 'Start' ? 42 : 40 }}>
    <Suchleiste ui={ui} wert={wert} setWert={onText} treffer={offen ? suchen(index, wert, 6) : []} offen={offen} setOffen={onOffen} onWaehlen={e => onWahl(ort(e))}
      platzhalter={bereit ? `${label}: Adresse oder Punkt auf der Karte` : 'Adressen werden geladen …'}
      links={<span className={styles.feldMarke} data-ziel={label === 'Ziel'} aria-hidden />} />
  </div>
}

export default function Schnellnavi() {
  const mobil = useMedienabfrage('(max-width: 720px)')
  const [blattOffen, setBlattOffen] = useState(true), [deckung, setDeckung] = useState(0)
  const [offenFeld, setOffenFeld] = useState<'von' | 'nach' | null>(null)
  const sucheAnstossen = useRef<() => void>(() => {}), autoSchluessel = useRef('')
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
    setBlattOffen(true); setSucht(true); setFehler(''); setErgebnis(null); setAuswahl(null); setFortschritt('Stationsstatus prüfen …')
    let start = von
    if (von.istStandort) {
      setFortschritt('Aktuellen Standort bestimmen …')
      try {
        const p = await standortFuerSuche(position)
        if (nummer !== auftrag.current) return
        start = p.ort; setPosition(p); setStandortFehler(Date.now() - p.zeit > 60_000 ? `Route ab letzter Position von ${uhr(p.zeit)}.` : '')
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
  function waehleOrt(art: 'von' | 'nach', o: Ort) {
    aendern(); setOffenFeld(null)
    if (art === 'von') { setVon(o); setVonText(o.name) } else { setNach(o); setNachText(o.name) }
  }
  function kartenOrt(art: 'von' | 'nach', koordinaten: [number, number]) {
    if (!inZuerich(koordinaten)) { setFehler('Bitte einen Punkt im Zürcher Suchgebiet wählen.'); return }
    let naechster: Eintrag | undefined, distanz = 60
    for (const e of index) { const d = meter(koordinaten, [e.x, e.y]); if (d < distanz) { distanz = d; naechster = e } }
    waehleOrt(art, { name: naechster ? `Bei ${naechster.titel}` : (art === 'von' ? 'Start auf der Karte' : 'Ziel auf der Karte'), koordinaten })
  }
  sucheAnstossen.current = () => { void suchenJetzt() }
  useEffect(() => {
    if (!von || !nach) { autoSchluessel.current = ''; return }
    const key = JSON.stringify([von.koordinaten, !!von.istStandort, nach.koordinaten, optionen])
    if (key === autoSchluessel.current) return
    const timer = setTimeout(() => { autoSchluessel.current = key; sucheAnstossen.current() }, 250)
    return () => clearTimeout(timer)
  }, [von, nach, optionen])
  // Eine vollständig eingegebene, eindeutige Adresse genügt auch ohne Vorschlagsklick.
  useEffect(() => {
    if (!indexBereit) return
    const timer = setTimeout(() => {
      for (const [art, text, gewaehlt] of [['von', vonText, von], ['nach', nachText, nach]] as const) {
        if (gewaehlt || text.trim().length < 3) continue
        const treffer = suchen(index, text, 8).filter(e => e.titel.trim().toLocaleLowerCase('de-CH') === text.trim().toLocaleLowerCase('de-CH'))
        if (treffer.length === 1) waehleOrt(art, ort(treffer[0]))
      }
    }, 650)
    return () => clearTimeout(timer)
  }, [indexBereit, index, vonText, nachText, von, nach])
  const route = ergebnis?.verbindungen.find(v => v.id === auswahl) ?? ergebnis?.verbindungen[0]
  const verfuegbar = daten?.stationen.filter(s => aktuell(s, jetzt) && s.ausleihe && s.ebikes > 0) ?? []
  const veraltet = !!alteSuche.current && jetzt - alteSuche.current.abfahrt > 60_000
  const kopf = <header className={styles.kopf}><div className={styles.marke}><Menue aktiv="schnellnavi" /><Link href="/" aria-label="angebunden Startseite"><Wortmarke size={16} /></Link><h1>Schnellnavi Zürich</h1></div><Link href="/" className={styles.velolink}>Velonavi</Link></header>
  const felder = <div className={styles.suchbereich}>
          <div className={styles.felder}><Ortsfeld label="Start" wert={vonText} onText={s => { aendern(); setVonText(s); setVon(null) }} onWahl={o => waehleOrt('von', o)} index={index} bereit={indexBereit} offen={offenFeld === 'von'} onOffen={o => setOffenFeld(o ? 'von' : null)} /><Ortsfeld label="Ziel" wert={nachText} onText={s => { aendern(); setNachText(s); setNach(null) }} onWahl={o => waehleOrt('nach', o)} index={index} bereit={indexBereit} offen={offenFeld === 'nach'} onOffen={o => setOffenFeld(o ? 'nach' : null)} /></div>
          <div className={styles.kleineAktionen}><button type="button" onClick={() => void standort()} disabled={standortLaedt}>{standortLaedt ? 'Standort suchen …' : 'Meinen Standort verwenden'}</button><button type="button" onClick={() => { aendern(); setVon(nach); setNach(von ? { ...von, istStandort: false } : null); setVonText(nachText); setNachText(vonText) }} aria-label="Start und Ziel tauschen">Tauschen</button></div>
          {(standortAktiv || standortFehler) && <div className={styles.standortStatus} aria-live="polite">{standortAktiv && position && <span>{jetzt - position.zeit > 60_000 ? 'Letzter Standort' : 'Standort aktiv'} · Genauigkeit ±{Math.ceil(position.genauigkeit)} m</span>}{standortFehler && <p role="alert">{standortFehler}</p>}{standortAktiv && <button type="button" onClick={() => { aendern(); setStandortAktiv(false); setPosition(null); setStandortFehler(''); setVon(v => v ? { ...v, istStandort: false } : null) }}>Standort ausschalten</button>}</div>}
  </div>
  const inhalt = <div className={styles.inhalt}>
          <label className={styles.checkbox}><input type="checkbox" checked={!optionen.normaleVelos} onChange={e => { aendern(); setOptionen({ ...optionen, normaleVelos: !e.target.checked }) }} /><span>Nur E-Bikes <small>Normale Velos standardmässig ausgeschlossen</small></span></label>
          <details className={styles.einstellungen}><summary>Zeit für Wechsel und Gehtempo</summary><div className={styles.einstellfelder}>{([
            ['ausleihen', 'Ausleihen', 30, 300, 15, 'Sek.'], ['abgeben', 'Rückgabe', 15, 180, 15, 'Sek.'], ['umsteigen', 'Einsteigepuffer', 15, 300, 15, 'Sek.'], ['gehTempo', 'Gehtempo', 2, 7, 0.2, 'km/h'],
          ] as const).map(([key, label, min, max, step, unit]) => <label key={key}>{label}<span><input type="number" min={min} max={max} step={step} value={optionen[key]} onChange={e => { const n = e.target.valueAsNumber; if (Number.isFinite(n) && n >= min && n <= max) { aendern(); setOptionen({ ...optionen, [key]: n }) } }} />{unit}</span></label>)}</div></details>
          <button type="button" onClick={() => void suchenJetzt()} className={styles.suchen} disabled={sucht || standortLaedt || !indexBereit}>Ab jetzt neu vergleichen</button>
          {sucht && <button type="button" className={styles.abbrechen} onClick={abbrechen}>Suche abbrechen</button>}
          {fehler && <p role="alert" className={styles.fehler}>{fehler}</p>}

        <section className={styles.datenstatus} aria-label="Datenstand"><span className={styles.statuspunkt} data-live={verfuegbar.length > 0} /><div><strong>{daten ? `${verfuegbar.length} Stationen mit aktuellen E-Bikes` : datenFehler ? 'Keine Stationsdaten verfügbar' : 'Stationsdaten werden geladen'}</strong><p>{daten ? `${daten.stationen.length} Stationen bekannt · Abruf ${uhr(daten.abgerufen)}` : 'ÖV und Fusswege bleiben bei einem Ausfall verfügbar.'}</p>{daten && !verfuegbar.length && <p>Derzeit keine E-Bike-Verfügbarkeit bestätigt. Alte Daten werden ausgeschlossen.</p>}{datenFehler && <p className={styles.warntext}>{datenFehler}</p>}</div></section>
        {!ergebnis && !sucht && <div className={styles.leer}><h2>ÖV, E-Bike und Fussweg.</h2><p>Start und Ziel wählen – der Vergleich startet automatisch. Du kannst beide Punkte auf der Karte verschieben.</p><button type="button" onClick={() => {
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
            <div><span className={styles.kette}>{v.abschnitte.filter(a => a.art === 'oev' || a.art === 'ebike' || a.art === 'velo').map((a, k) => <span data-art={a.art} key={k} style={a.art === 'oev' ? { background: linienFarben(v).get(a.linie ?? 'ÖV'), color: '#fff' } : undefined}>{artName(a)}</span>)}{v.mittel === 0 && 'Durchgehend zu Fuss'}</span><span className={styles.ankunft}>an {uhr(v.ende)}</span></div>
            <p className={styles.fussAnteil}>{kurzDauer(gehZeit(v))} zu Fuss{v.abschnitte.reduce((s, a) => s + (a.hoch ?? 0), 0) >= 1 && ` · ${Math.round(v.abschnitte.reduce((s, a) => s + (a.hoch ?? 0), 0))} m bergauf`}</p>
          </button>)}</div>
          {route && <div className={styles.details}><h3>Dein Weg <span>{uhr(route.start)} – {uhr(route.ende)}</span></h3><ol className={styles.ablauf}>{route.abschnitte.filter(a => a.art === 'oev' || a.ende - a.start > 1000).map((a, i) => <li key={i} data-art={a.art} style={a.art === 'oev' ? { '--abschnitt-farbe': linienFarben(route).get(a.linie ?? 'ÖV') } as React.CSSProperties : undefined}><time>{uhr(a.start)}</time><div><strong>{artName(a)} <span>{a.art === 'oev' && a.ende === a.start ? 'unter 1 Min.' : kurzDauer(a.ende - a.start)}</span></strong><p>{a.art === 'warten' || a.art === 'ausleihen' || a.art === 'abgeben' ? a.von : `${a.von} → ${a.nach}`}</p>{a.art === 'oev' && <small>Richtung {a.richtung}{a.gleis ? ` · Gleis / Kante ${a.gleis}` : ''} · {a.live ? 'Mit Prognose' : 'Fahrplan, keine bestätigte Prognose'}</small>}{a.meter !== undefined && <small>{a.meter < 1000 ? `${Math.round(a.meter)} m` : `${(a.meter / 1000).toFixed(1)} km`}{a.art === 'ebike' ? ' · Fahrzeit geschätzt' : ''}</small>}{a.art === 'ausleihen' && a.station && <small>{a.station.ebikes} E-Bikes gemeldet · Stand {a.station.stand ? uhr(a.station.stand) : 'unbekannt'}</small>}</div></li>)}</ol><a href="#schnellnavi-karte" className={styles.zurKarte}>Route auf der Karte ansehen</a></div>}
          {!sucht && ergebnis.abfragen < 48 && <button type="button" className={styles.erweitern} onClick={() => void suchenJetzt(48)}>Mehr ÖV-Haltestellen prüfen</button>}
          <div className={styles.suchumfang}>{ergebnis.abfragen} Abfahrtstafeln abgefragt · Fahrten an {ergebnis.haltestellen} Haltestellen</div>
        </section>}
        <details className={styles.transparenz}><summary>Daten und Genauigkeit</summary><p>Die Suche vergleicht den geladenen Fahrplanausschnitt mit Fusswegen und PubliBike Velospot. Sie kann zusätzliche, schnellere ÖV-Verbindungen übersehen. ÖV-Prognosen werden verwendet, soweit die Quelle sie liefert.</p><p>Fuss- und Velofahrzeiten sind Schätzungen. Die Bike-Berechnung verwendet dasselbe Modell und dieselben Farbstufen wie das Velonavi. E-Bikes: 20 km/h in der Ebene. Anstiege zählen zusätzlich mit 2,4 Sekunden je Höhenmeter, zu Fuss mit 3 und beim normalen Velo mit 6,4 Sekunden. Bikeverfügbarkeit gilt beim Abruf; eine spätere Abholung ist nicht reserviert. Kurze Zugänge zum Wegenetz sind angenähert.</p><p>Eine Ausleihe und eine Rückgabe brauchen einen bestätigten Status, höchstens fünf Minuten alt. Ein leerer oder alter Feed wird nie als aktuelle Verfügbarkeit ausgegeben.</p>{(ergebnis?.hinweise ?? daten?.hinweise ?? []).map(h => <p key={h}>{h}</p>)}<p>Quellen: <a href="https://www.publibike.ch/de/karte" target="_blank" rel="noreferrer">PubliBike Velospot</a>, <a href="https://api.mobidata-bw.de/sharing/gbfs/v3/velospot_ch/gbfs" target="_blank" rel="noreferrer">MobiData BW / Velospot</a>, <a href="https://transport.opendata.ch/docs.html" target="_blank" rel="noreferrer">Transport API</a>, Stadt Zürich und OpenStreetMap.</p></details>
        <p className={styles.fussnote}>Früher ankommen, mit den gerade verfügbaren Möglichkeiten.</p>
  </div>
  return <main className={styles.seite}>
    <Karte stationen={daten?.stationen ?? []} verbindung={route} von={alteSuche.current?.von ?? von} nach={nach} jetzt={jetzt} position={position} standortFokus={standortFokus} standortLaedt={standortLaedt} onStandort={() => void standort()} onOrt={kartenOrt} feld={offenFeld} mobil={mobil} deckung={deckung} kameraAnlass={`${alteSuche.current?.abfahrt ?? 0}/${auswahl ?? 'auto'}`} />
    {mobil ? <>
      <div className={styles.mobilSuche}>{kopf}{felder}</div>
      <Blatt ui={ui} offen={blattOffen} onSchliessen={() => setBlattOffen(false)} onHoehe={setDeckung}>{inhalt}</Blatt>
      {!blattOffen && <button className={styles.blattOeffnen} onClick={() => setBlattOffen(true)}>{route ? `${dauer(route.ende - route.start)} Min. · ${kurzDauer(gehZeit(route))} zu Fuss` : 'Verbindungen und Einstellungen'}</button>}
    </> : <aside className={styles.panel}>{kopf}{felder}<div className={styles.scrollbereich}>{inhalt}</div></aside>}
  </main>
}
