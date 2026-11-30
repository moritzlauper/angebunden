import Link from 'next/link'
import { notFound } from 'next/navigation'
import { learnerContext } from '@/lib/learner.ts'
import { cutoffLabel, examRules, type QuestionScore } from '@/lib/core/score.ts'
import { AppError, getSessionView, sessionSummary, ueRangeLabel, type StatementResult } from '@/lib/service.ts'
import { answer, markIrrelevant, reportError, unmarkIrrelevant } from '../../../../actions.ts'
import { PendingButton } from '../../../../pending-button.tsx'
import { OptionShortcuts, PrimaryShortcut } from '../../../../shortcut.tsx'

export const dynamic = 'force-dynamic'

export default async function Ueben({ params, searchParams }: PageProps<'/[subject]/[user]/ueben/[id]'>) {
  const { id } = await params
  const { db, user, base, isOwner } = await learnerContext(params, `/ueben/${id}`)
  const sp = await searchParams
  const view = await getSessionView(db, Number(id)).catch((e) => {
    if (e instanceof AppError) notFound()
    throw e
  })
  // Fremde Sitzungen nicht zeigen: jede Person sieht nur ihre eigenen.
  if (view.session.userId !== user) notFound()
  const shownId = Number(sp.q)
  const shown = view.questions.find((q) => q.id === shownId && q.answered)
  const next = view.questions.find((q) => !q.answered)
  const back = `${base}/ueben/${id}${shown ? `?q=${shown.id}` : ''}`
  const rules = examRules(view.subject.scoring)
  // Farbe nach Punkten wie an der Prüfung: voll = grün, Teilpunkte = dazwischen, 0 = rot
  const pointsColor = (p: QuestionScore | null) =>
    !p || p.points === 0
      ? 'var(--color-bad)'
      : p.points === p.max
        ? 'var(--color-ok)'
        : 'color-mix(in srgb, var(--color-ok) 50%, var(--color-bad))'

  const header = (q?: { id: number; position: number; unitNumber: number | null; unitTitle: string | null }) => (
    <div className="space-y-1.5">
      <p className="muted flex justify-between gap-3 text-xs">
        <span className="truncate">
          {q ? `Frage ${q.position} von ${view.score.total}` : `${view.score.answered} von ${view.score.total} beantwortet`}
          {q?.unitNumber != null ? ` · UE ${q.unitNumber}${q.unitTitle ? ` ${q.unitTitle}` : ''}` : ''}
        </span>
        <span className="shrink-0">
          {ueRangeLabel(view.session.ueFrom, view.session.ueLimit)}
          {view.session.examMode ? ' · Prüfung' : ''}
        </span>
      </p>
      {/* Fortschritt über die Fragen der Sitzung: grün = volle Punkte, gemischt = Teilpunkte, rot = 0, hell = offen */}
      <div className="flex gap-1" aria-hidden>
        {view.questions.map((x) => (
          <span
            key={x.id}
            className="h-1 flex-1 rounded-full"
            style={{
              background: !x.answered ? 'var(--line)' : pointsColor(x.points),
              outline: q?.id === x.id ? '1px solid var(--fg)' : undefined,
            }}
          />
        ))}
      </div>
    </div>
  )

  // Steht unten rechts fix am Bildschirmrand, damit man nie scrollen muss.
  const nextLink = next ? (
    <Link className="btn" href={`${base}/ueben/${id}`} autoFocus data-shortcut="primary">
      Nächste Frage →
    </Link>
  ) : (
    <Link className="btn" href={`${base}/ueben/${id}?ende=1`} autoFocus data-shortcut="primary">
      Zur Auswertung →
    </Link>
  )

  if (shown) {
    return (
      <div className="space-y-4">
        {header(shown)}
        <h1 className="font-semibold">{shown.stem}</h1>
        <p className="font-semibold" style={{ color: pointsColor(shown.points) }}>
          {shown.allCorrect ? 'Komplett richtig' : 'Nicht ganz'}
          {shown.points?.counts ? ` · ${pointsLabel(shown.points)}` : ''}. Richtig:{' '}
          {shown.results!.filter((r) => r.truth === 'R').map((r) => r.letter).join(', ') || 'keine'}
          {shown.guessed ? ' · als geraten markiert' : ''}
        </p>
        {shown.points && !shown.points.counts ? (
          <p className="muted text-xs">Ältere Frage mit keiner oder lauter richtigen Aussagen: kommt so an der Prüfung nicht vor und zählt nicht.</p>
        ) : null}
        <ul className="space-y-3">
          {shown.results!.map((r) => (
            <Result key={r.letter} r={r} back={back} user={user} isOwner={isOwner} />
          ))}
        </ul>
        <ActionBar align="end">{nextLink}</ActionBar>
        <PrimaryShortcut />
      </div>
    )
  }

  if (next) {
    return (
      <form action={answer} className="space-y-4">
        {header(next)}
        <h1 className="font-semibold">{next.stem}</h1>
        <input type="hidden" name="questionId" value={next.id} />
        <ul className="space-y-2">
          {next.options.map((o, i) => (
            <li key={o.letter}>
              <label className="card flex cursor-pointer gap-3 p-3 has-[:checked]:border-[var(--accent)]" title={`Taste ${i + 1}`}>
                <input type="checkbox" name="marked" value={o.letter} data-option={i + 1} className="mt-0.5 size-5 shrink-0" />
                <span className="flex-1">
                  <b>{o.letter})</b> {o.text}
                </span>
                {/* Tastenkürzel nur auf Geräten mit Tastatur anzeigen */}
                <kbd className="muted hidden self-start rounded border px-1.5 font-mono text-xs sm:inline" style={{ borderColor: 'var(--line)' }}>
                  {i + 1}
                </kbd>
              </label>
            </li>
          ))}
        </ul>
        <ActionBar align="start">
          <button className="btn" data-shortcut="primary" title="Cmd+Enter">
            Abgeben
          </button>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="guessed" value="1" /> war geraten
          </label>
          <span className="muted ml-auto hidden text-xs sm:inline">1–5 ankreuzen · Cmd+Enter abgeben</span>
        </ActionBar>
        <p className="muted text-xs">
          {rules.scoring === 'partial'
            ? 'Bewertung wie an der Prüfung (Partial Credit): alles richtig 3 Punkte, 1 Fehler 2, 2 Fehler 1. Teilpunkte nur, wenn mehr als eine Aussage stimmt. Alle oder keine ankreuzen gibt 0.'
            : 'Bewertung wie an der Prüfung (Pattern): 1 Punkt nur, wenn alle richtigen und nur die richtigen angekreuzt sind.'}
        </p>
        <PrimaryShortcut />
        <OptionShortcuts />
      </form>
    )
  }

  const summary = await sessionSummary(db, Number(id))
  return (
    <div className="space-y-5">
      {header()}
      <div>
        <h1 className="text-2xl font-bold">
          {summary.score.maxPoints
            ? `${summary.score.points} von ${summary.score.maxPoints} Punkten (${Math.round((summary.score.points / summary.score.maxPoints) * 100)} %)`
            : `${summary.score.fullyCorrect} von ${summary.score.total} komplett richtig`}
        </h1>
        {summary.score.maxPoints ? (
          <p className="muted text-sm">
            {summary.score.fullyCorrect} von {summary.score.total} komplett richtig · {rules.label} · Bestehensgrenze bisher {cutoffLabel(rules)}
          </p>
        ) : null}
      </div>
      {summary.repeat.length ? (
        <section className="space-y-2">
          <h2 className="font-semibold">Zum Wiederholen ({summary.repeat.length})</h2>
          <ul className="space-y-3">
            {summary.repeat.map((r) => (
              <Result key={r.statementId} r={r} back={`${base}/ueben/${id}?ende=1`} user={user} isOwner={isOwner} />
            ))}
          </ul>
        </section>
      ) : (
        <p>Nichts falsch, nichts zu wiederholen.</p>
      )}
      <div className="flex flex-wrap gap-3">
        <Link className="btn" href={base}>
          Fertig
        </Link>
        {isOwner ? (
          <a className="btn-quiet" href={`/api/export?subject=${view.subject.id}&session=${id}`} target="_blank">
            Als Markdown für Exercises
          </a>
        ) : null}
      </div>
    </div>
  )
}

function pointsLabel(p: QuestionScore) {
  const pts = `${p.points} von ${p.max} ${p.max === 1 ? 'Punkt' : 'Punkten'}`
  return p.errors > 0 && p.max > 1 ? `${pts} (${p.errors} Fehler)` : pts
}

/** Knopfleiste, die beim Scrollen am unteren Bildschirmrand kleben bleibt. */
function ActionBar({ children, align }: { children: React.ReactNode; align: 'start' | 'end' }) {
  return (
    <div
      className={`sticky bottom-0 -mx-4 flex items-center gap-4 border-t px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] ${align === 'end' ? 'justify-end' : ''}`}
      style={{ background: 'var(--panel)', borderColor: 'var(--line)' }}
    >
      {children}
    </div>
  )
}

function Result({ r, back, user, isOwner }: { r: StatementResult; back: string; user: string; isOwner: boolean }) {
  return (
    <li className="card space-y-1 p-3" style={{ borderColor: r.correct ? 'var(--color-ok)' : 'var(--color-bad)' }}>
      <p>
        <b>{r.letter})</b> {r.text}
      </p>
      <p className={`text-sm font-semibold ${r.correct ? 'text-ok' : 'text-bad'}`}>
        {r.truth === 'R' ? 'richtig' : 'falsch'} · {r.marked ? 'angekreuzt' : 'nicht angekreuzt'} · {r.correct ? 'korrekt' : 'daneben'}
      </p>
      {r.reason ? <p className="text-sm">{r.reason}</p> : null}
      {r.quote ? (
        <blockquote className="muted border-l-2 pl-3 text-sm" style={{ borderColor: 'var(--line)' }}>
          «{r.quote.replace(/\*\*|<\/?u>/g, '')}»
        </blockquote>
      ) : null}
      <div className="flex flex-wrap items-center gap-3 text-sm">
        {r.links.map((l) =>
          l.url ? (
            <a key={l.label} className="link" href={l.url}>
              {l.label}
            </a>
          ) : (
            <span key={l.label} className="muted">
              {l.label}
            </span>
          ),
        )}
        {/* Detailwissen, das man nicht auswendig können muss: Besitzer mustert aus, andere melden. */}
        {r.irrelevant ? (
          <span className="ml-auto flex items-center gap-2">
            <span className="text-ok font-semibold">✓ {isOwner ? 'Ausgemustert, kommt nicht mehr' : 'Als nicht prüfungsrelevant gemeldet'}</span>
            {isOwner ? (
              <form action={unmarkIrrelevant}>
                <input type="hidden" name="statementId" value={r.statementId} />
                <input type="hidden" name="back" value={back} />
                <input type="hidden" name="user" value={user} />
                <PendingButton className="muted cursor-pointer underline underline-offset-2" pendingText="…">
                  Rückgängig
                </PendingButton>
              </form>
            ) : null}
          </span>
        ) : (
          <form action={markIrrelevant} className="ml-auto">
            <input type="hidden" name="statementId" value={r.statementId} />
            <input type="hidden" name="back" value={back} />
            <input type="hidden" name="user" value={user} />
            <PendingButton
              className="muted cursor-pointer underline-offset-2 hover:underline"
              pendingText={isOwner ? 'Wird ausgemustert …' : 'Wird gemeldet …'}
              title={isOwner ? 'Aus den Übungen nehmen' : 'Dem Besitzer melden'}
            >
              Nicht prüfungsrelevant
            </PendingButton>
          </form>
        )}
        {r.reported ? (
          <span className="text-ok font-semibold">✓ Fehler gemeldet</span>
        ) : (
          <details>
            <summary className="muted cursor-pointer">Fehler melden</summary>
            <form action={reportError} className="mt-2 flex gap-2">
              <input type="hidden" name="statementId" value={r.statementId} />
              <input type="hidden" name="back" value={back} />
              <input type="hidden" name="user" value={user} />
              <input type="text" name="comment" placeholder="Was stimmt nicht?" />
              <PendingButton className="btn-quiet" pendingText="…">
                Melden
              </PendingButton>
            </form>
          </details>
        )}
      </div>
    </li>
  )
}
