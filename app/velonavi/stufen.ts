import { GRAU } from '../farben'

/** Gemeinsame Fahrqualität für Velonavi und Schnellnavi; 0 bedeutet schieben. */
export const STUFEN = [
  { farbe: GRAU, name: 'Geschoben', kurz: 'Schieben', strich: [0.6, 1.2] },
  { farbe: '#2f8a4f', name: 'Angenehm: ruhig und glatt', kurz: 'Angenehm' },
  { farbe: '#d9a531', name: 'Mässig: etwas Verkehr oder ruppig', kurz: 'Mässig' },
  { farbe: '#d7784d', name: 'Unangenehm: Velostreifen, Pflaster', kurz: 'Unangenehm' },
  { farbe: '#d03b3b', name: 'Hart: Mischverkehr, Gleise, grobes Pflaster', kurz: 'Hart' },
] as const

export function linienNachStufe(koordinaten: [number, number][], stufen: number[]) {
  const features: { type: 'Feature'; properties: { stufe: number }; geometry: { type: 'LineString'; coordinates: [number, number][] } }[] = []
  let lauf: [number, number][] = [], stufe = stufen[1] ?? stufen[0] ?? 0
  for (let i = 0; i < koordinaten.length; i++) {
    const s = stufen[i] ?? 0
    if (i > 0 && s !== stufe && lauf.length) {
      if (lauf.length > 1) features.push({ type: 'Feature', properties: { stufe }, geometry: { type: 'LineString', coordinates: lauf } })
      lauf = [lauf[lauf.length - 1]]
    }
    stufe = s; lauf.push(koordinaten[i])
  }
  if (lauf.length > 1) features.push({ type: 'Feature', properties: { stufe }, geometry: { type: 'LineString', coordinates: lauf } })
  return { type: 'FeatureCollection' as const, features }
}
