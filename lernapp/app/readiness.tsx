import { cutoffLabel, type ExamRules, type Verdict } from '@/lib/core/score.ts'
import { type examReadiness, ueRangeLabel } from '@/lib/service.ts'

type Readiness = Awaited<ReturnType<typeof examReadiness>>

export const verdictColor = (v: Verdict | null) =>
  v === 'ueber' ? 'var(--color-ok)' : v === 'knapp' ? 'color-mix(in srgb, var(--color-ok) 50%, var(--color-bad))' : v === 'unter' ? 'var(--color-bad)' : undefined

export function verdictText(v: Verdict | null, rules: ExamRules) {
  if (v === 'ueber') return rules.cutoffLow === rules.cutoffHigh ? 'Über dem bisherigen Cutoff.' : 'Über allen bisherigen Cutoffs.'
  if (v === 'knapp') return 'Im Bereich der bisherigen Cutoffs: würde knapp reichen oder knapp nicht.'
  if (v === 'unter') return 'Unter dem bisherigen Cutoff.'
  return ''
}

export const pct = (x: number) => `${Math.round(x * 100)} %`

/** Kurzfassung: Anteil der Punkte für die gewählten UEs, Cutoff, Notenschätzung. */
export function ReadinessSummary({ r }: { r: Readiness }) {
  const o = r.overall
  return (
    <div className="well space-y-1 p-3 text-sm">
      {o.share == null ? (
        <p>
          <b>Prüfungsstand {ueRangeLabel(r.ueFrom, r.ueLimit)}:</b> noch keine Fragen beantwortet.
        </p>
      ) : (
        <p>
          <b>Prüfungsstand {ueRangeLabel(r.ueFrom, r.ueLimit)}:</b>{' '}
          <b style={{ color: verdictColor(o.verdict) }}>{pct(o.share)} der Punkte</b> · Note ca. {o.grade}
        </p>
      )}
      {o.share != null ? (
        <p className="text-xs">
          {o.fullyCorrect} von {o.questions} Fragen ganz richtig
          {o.statements ? ` · in diesen Fragen ${pct(o.statementsCorrect / o.statements)} der Aussagen richtig` : ''}
          {r.rules.max === 1 ? ' · Bei Pattern zählt nur die ganz richtige Frage: Ein falsches Kreuz kostet den ganzen Punkt.' : ''}
        </p>
      ) : null}
      <p className="muted text-xs">
        {verdictText(o.verdict, r.rules)} {r.rules.label}, Bestehensgrenze bisher {cutoffLabel(r.rules)}.
        {o.share != null ? ` Grundlage: ${o.questions} Fragen, pro UE die letzten ${r.perUnit}, jede UE gleich gewichtet.` : ''}
        {o.missing.length && o.share != null ? ` Noch nicht geübt: ${o.missing.map((n) => `UE ${n}`).join(', ')}.` : ''}
      </p>
    </div>
  )
}
