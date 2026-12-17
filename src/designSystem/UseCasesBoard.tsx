import goldStandardJson from '../../docs/quality/gold-standard.json?raw';
import { Bar, Card } from './ProjectBoard';

/**
 * Use cases page of the design-system site: what each use case must do for the athlete, a picture of the app
 * doing it, and whether the last full check met it. Read from docs/quality/gold-standard.json, which
 * `npm run qa:gold` writes; change a use case in scripts/qaGold.mjs, not here.
 */

interface GoldStandard {
  id: string;
  good: string;
  met: boolean;
  why?: string;
  steps: string[];
  picture: string | null;
}

interface GoldReport {
  ranOn: string;
  met: number;
  total: number;
  useCases: { id: string; title: string; goal: string; standards: GoldStandard[] }[];
  notChecked: { what: string; why: string }[];
}

function MetPill({ met }: { met: boolean }) {
  return (
    <span
      className="wk-pill shrink-0"
      style={
        met
          ? { color: 'var(--color-status-positive)', background: 'var(--color-status-positive-soft)' }
          : { color: 'var(--color-status-danger)', background: 'var(--color-status-danger-soft)' }
      }
    >
      {met ? 'Met' : 'Not met'}
    </span>
  );
}

function StandardItem({ s }: { s: GoldStandard }) {
  return (
    <li id={s.id} className="rounded-xl p-3 flex flex-col gap-3 min-w-0" style={{ background: 'var(--color-bg-surface-control)' }}>
      <div className="flex items-center justify-between gap-3">
        <span className="wk-caption" style={{ color: 'var(--color-text-muted)' }}>{s.id}</span>
        <MetPill met={s.met} />
      </div>
      <p className="wk-body">{s.good}</p>
      {s.why && <p className="wk-caption" style={{ color: 'var(--color-status-danger)' }}>{s.why}</p>}
      {s.picture && (
        <a href={s.picture} className="block mt-auto">
          <img
            src={s.picture}
            alt={`The app during this check: ${s.good}`}
            loading="lazy"
            width={281}
            height={609}
            className="w-full h-auto rounded-xl"
            style={{ border: '1px solid var(--color-border-subtle)' }}
          />
        </a>
      )}
      <details>
        <summary className="wk-label cursor-pointer min-h-[44px] flex items-center">How it was checked</summary>
        <ol className="list-decimal pl-6 flex flex-col gap-1 wk-caption" style={{ color: 'var(--color-text-secondary)' }}>
          {s.steps.map((step, i) => (
            <li key={i}>{step}</li>
          ))}
        </ol>
      </details>
    </li>
  );
}

export function UseCasesBoard() {
  const report = JSON.parse(goldStandardJson) as GoldReport;
  const ranOn = new Date(`${report.ranOn}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 flex flex-col gap-4 min-w-0" data-ds-use-cases="true">
      <section className="flex flex-col gap-3">
        <h1 className="wk-display">{report.met} of {report.total} use cases met</h1>
        <p className="wk-body max-w-prose" style={{ color: 'var(--color-text-secondary)' }}>
          Each one says what the app should do for the athlete, then shows the app doing it on a phone-sized screen on {ranOn}. To
          change one, say its number and what it should do instead.
        </p>
        <nav aria-label="Use cases" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {report.useCases.map((uc) => {
            const met = uc.standards.filter((s) => s.met).length;
            return (
              <a key={uc.id} href={`#${uc.id}`} className="wk-card flex flex-col gap-2">
                <span className="wk-subhead">{uc.title}</span>
                <span className="flex items-center gap-3">
                  <span className="flex-1"><Bar done={met} total={uc.standards.length} /></span>
                  <span className="wk-caption tabular-nums" style={{ color: 'var(--color-text-muted)' }}>{met} of {uc.standards.length}</span>
                </span>
              </a>
            );
          })}
        </nav>
      </section>

      {report.useCases.map((uc) => (
        <div key={uc.id} id={uc.id} className="scroll-mt-32">
          <Card title={uc.title} aside={<span className="wk-pill shrink-0">{uc.id}</span>}>
            <p className="wk-body max-w-prose" style={{ color: 'var(--color-text-secondary)' }}>{uc.goal}</p>
            <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {uc.standards.map((s) => (
                <StandardItem key={s.id} s={s} />
              ))}
            </ul>
          </Card>
        </div>
      ))}

      <Card title="Not checked here">
        <ul className="flex flex-col gap-2">
          {report.notChecked.map((n) => (
            <li key={n.what} className="flex flex-col">
              <span className="wk-body">{n.what}</span>
              <span className="wk-caption" style={{ color: 'var(--color-text-muted)' }}>{n.why}</span>
            </li>
          ))}
        </ul>
      </Card>
    </main>
  );
}
