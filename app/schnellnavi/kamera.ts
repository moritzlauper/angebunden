/** Zwischenstände dürfen die Route neu zeigen, bis die Person selbst zoomt oder schiebt. */
export class KameraAutomatik {
  private anlass = ''
  private geometrie = ''
  private manuell = false

  bewegt() { this.manuell = true }

  aktualisieren(anlass: string, geometrie: string) {
    const neu = anlass !== this.anlass
    if (neu) { this.anlass = anlass; this.manuell = false }
    const anders = geometrie !== this.geometrie
    this.geometrie = geometrie
    return !this.manuell && (neu || anders)
  }
}

/** Auch bei kleinen oder gedrehten Fenstern muss Platz für die Karte übrig bleiben. */
export function kartenRand(breite: number, hoehe: number, mobil: boolean, deckung: number) {
  return mobil
    ? { left: 30, right: 30, top: Math.min(250, hoehe * .35), bottom: Math.min(Math.max(deckung + 35, 80), hoehe * .45) }
    : { left: Math.min(425, breite * .55), right: Math.min(60, breite * .1), top: Math.min(80, hoehe * .2), bottom: Math.min(60, hoehe * .2) }
}
