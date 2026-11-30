/**
 * Bewertung wie an den MC-Prüfungen des Psychologischen Instituts. Zwei Methoden:
 *
 * Partial Credit (z. B. TT, Paar HS25):
 *  - alle richtigen und nur die richtigen Alternativen angekreuzt: 3 Punkte,
 *  - sind mehr als eine Alternative richtig: 1 Fehler = 2 Punkte, 2 Fehler = 1 Punkt, sonst 0,
 *  - Fehler = jede fälschlich angekreuzte oder fälschlich nicht angekreuzte Alternative,
 *  - ist nur eine Alternative richtig, gibt es keine Teilpunkte,
 *  - alle oder keine Alternative angekreuzt: 0 Punkte.
 *  Eine Frage, bei der keine oder alle Alternativen richtig sind, kommt so an der Prüfung
 *  nie vor (die richtige Antwort gäbe 0 Punkte); sie zählt hier nicht.
 *
 * Pattern (z. B. Verhaltensmedizin HS25, darum KliBio): 1 Punkt, wenn alle richtigen und nur die
 * richtigen Alternativen angekreuzt sind, sonst 0.
 */

/** single = Einfachwahl wie in KliBio/Verhaltensmedizin: genau eine richtige Alternative, Pattern-Bewertung */
export type Scoring = 'partial' | 'pattern' | 'single'

export type ExamRules = {
  scoring: Scoring
  /** Punkte pro Frage */
  max: number
  /** Bestehensgrenze als Anteil der Punkte, tiefster und höchster bisher gesehener Wert */
  cutoffLow: number
  cutoffHigh: number
  label: string
  /** woher die Grenzen stammen */
  basis: string
}

export function examRules(scoring: Scoring): ExamRules {
  if (scoring === 'pattern' || scoring === 'single')
    return {
      scoring,
      max: 1,
      cutoffLow: 0.75,
      cutoffHigh: 0.75,
      label: scoring === 'single' ? 'Pattern, eine richtige Antwort pro Frage' : 'Pattern',
      basis: 'Verhaltensmedizin HS25: Cutoff 30 von 40 Punkten',
    }
  return {
    scoring,
    max: 3,
    cutoffLow: 0.54,
    cutoffHigh: 0.62,
    label: 'Partial Credit',
    basis: 'TT HS25: Cutoff 50 von ~93 (54 %), Paar HS25: 56 von 90 (62 %)',
  }
}

export type QuestionScore = {
  points: number
  max: number
  errors: number
  /** false, wenn die Frage so an der Prüfung nicht vorkommen kann (Partial Credit mit 0 oder 5 richtigen) */
  counts: boolean
}

export function scoreQuestion(truth: boolean[], marked: boolean[], scoring: Scoring = 'partial'): QuestionScore {
  const n = truth.length
  const nTrue = truth.filter(Boolean).length
  const nMarked = marked.filter(Boolean).length
  const errors = truth.reduce((e, t, i) => e + (t !== !!marked[i] ? 1 : 0), 0)
  if (scoring !== 'partial') return { points: errors === 0 ? 1 : 0, max: 1, errors, counts: true }
  const counts = nTrue > 0 && nTrue < n
  let points = 0
  if (nMarked === 0 || nMarked === n) points = 0
  else if (errors === 0) points = 3
  else if (nTrue > 1 && errors <= 2) points = 3 - errors
  return { points, max: 3, errors, counts }
}

/**
 * Grobe Notenschätzung: am Cutoff 4.0, darüber linear bis 6.0 bei 100 %, darunter linear bis 1.0,
 * auf halbe Noten gerundet (unter dem Cutoff abgerundet, also höchstens 3.5). Trifft TT HS25 (79/93 → 5.5) und Verhaltensmedizin (40/40 → 6); Paar HS25
 * gab für 77/90 sogar eine 6, die Schätzung ist also eher vorsichtig.
 */
export function gradeEstimate(share: number, cutoff: number): number {
  const p = Math.min(1, Math.max(0, share))
  if (p < cutoff) return Math.min(3.5, Math.floor((1 + (3 * p) / cutoff) * 2) / 2) // unter dem Cutoff nie 4
  return Math.round((4 + (2 * (p - cutoff)) / (1 - cutoff)) * 2) / 2
}

export type Verdict = 'ueber' | 'knapp' | 'unter'

/** über allen bisherigen Cutoffs, im Bereich dazwischen oder darunter */
export function verdict(share: number, rules: ExamRules): Verdict {
  if (share >= rules.cutoffHigh) return 'ueber'
  if (share >= rules.cutoffLow) return 'knapp'
  return 'unter'
}

/** «5.0» oder «4.5–5.0» */
export function gradeRange(share: number, rules: ExamRules): string {
  const a = gradeEstimate(share, rules.cutoffHigh)
  const b = gradeEstimate(share, rules.cutoffLow)
  return a === b ? a.toFixed(1) : `${a.toFixed(1)}–${b.toFixed(1)}`
}

/** «54–62 %» oder «75 %» */
export function cutoffLabel(rules: ExamRules): string {
  const lo = Math.round(rules.cutoffLow * 100)
  const hi = Math.round(rules.cutoffHigh * 100)
  return lo === hi ? `${lo} %` : `${lo}–${hi} %`
}
