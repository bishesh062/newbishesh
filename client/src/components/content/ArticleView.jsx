/**
 * Renders a health information article: summary, when to get help, the sections, warnings,
 * sources and review details. Text is rendered as plain text (paragraphs and "- " bullet lists),
 * never as HTML.
 */
import { Link } from 'react-router';
import { AlertTriangle, BookOpen, ExternalLink, ShieldCheck, Siren } from 'lucide-react';
import { Alert, Badge, Button, DemoBadge } from '../ui/index.js';
import { formatDate } from '../../utils/format.js';

const URGENT_TOPICS = ['warning_signs', 'first_aid', 'home_care', 'when_to_seek_care'];
const SOURCE_DATE = { published: 'Published', reviewed: 'Reviewed', updated: 'Updated' };
const day = (iso) => (iso ? formatDate(`${iso}T12:00:00Z`) : null);

/** Splits plain text into paragraphs and bullet lists. */
export function PlainText({ text }) {
  const blocks = String(text ?? '').split(/\n\s*\n/).map((b) => b.split('\n').map((l) => l.trimEnd()).filter(Boolean)).filter((b) => b.length);
  return blocks.map((lines, i) => {
    const bullets = lines.every((l) => /^\s*[-•*]\s+/.test(l));
    if (bullets) {
      return (
        <ul key={i} className="list-disc space-y-1 pl-5">
          {lines.map((l, j) => <li key={j}>{l.replace(/^\s*[-•*]\s+/, '')}</li>)}
        </ul>
      );
    }
    return <p key={i}>{lines.join(' ')}</p>;
  });
}

function SeekCare({ items }) {
  if (!items?.length) return null;
  return (
    <section aria-labelledby="seek-care" className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-950">
      <h2 id="seek-care" className="flex items-center gap-2 font-semibold"><Siren className="h-5 w-5" aria-hidden="true" />Get medical help if</h2>
      <ul className="mt-2 list-disc space-y-1 pl-6 text-sm">{items.map((s) => <li key={s}>{s}</li>)}</ul>
      <p className="mt-3 text-sm">Danger signs need emergency care now. Do not wait to see whether home care works.</p>
      <Button to="/emergency" variant="danger" size="sm" icon={Siren} className="mt-3">Emergency help</Button>
    </section>
  );
}

export function ArticleView({ article }) {
  const urgentFirst = URGENT_TOPICS.includes(article.topic);
  return (
    <article className="space-y-6">
      <header className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="brand" icon={BookOpen}>{article.topicLabel}</Badge>
          <DemoBadge show={article.isSeedData} />
          {article.language === 'ne' && <Badge>नेपाली</Badge>}
        </div>
        <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">{article.title}</h1>
        <p className="text-lg text-slate-700">{article.summary}</p>
        <p className="text-sm text-slate-600">Written for: {article.audience.map((a) => a.label).join(', ')}</p>
      </header>

      <Alert tone="info">
        This is general information, not a diagnosis or treatment. {article.topic === 'home_care' ? 'Care at home can ease symptoms but does not treat the cause. ' : ''}
        If you are worried, or symptoms are severe or not improving, see a health worker.
      </Alert>

      {urgentFirst && <SeekCare items={article.seekCare} />}

      <div className="space-y-6 text-slate-800">
        {article.sections.map((s, i) => (
          <section key={i} className="space-y-3 leading-relaxed">
            {s.heading && <h2 className="text-xl font-semibold text-slate-900">{s.heading}</h2>}
            <PlainText text={s.body} />
          </section>
        ))}
      </div>

      {article.warnings.length > 0 && (
        <section aria-labelledby="warnings" className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-amber-950">
          <h2 id="warnings" className="flex items-center gap-2 font-semibold"><AlertTriangle className="h-5 w-5" aria-hidden="true" />Important</h2>
          <ul className="mt-2 list-disc space-y-1 pl-6 text-sm">{article.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
        </section>
      )}

      {!urgentFirst && <SeekCare items={article.seekCare} />}

      <footer className="space-y-4 border-t border-slate-200 pt-4 text-sm text-slate-700">
        <section aria-labelledby="sources">
          <h2 id="sources" className="font-semibold text-slate-900">Sources</h2>
          {article.sources.length ? (
            <ol className="mt-2 list-decimal space-y-2 pl-5">
              {article.sources.map((s, i) => (
                <li key={i}>
                  {s.url ? (
                    <a href={s.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-brand-700 underline">
                      {s.name}<ExternalLink className="h-3.5 w-3.5" aria-hidden="true" /><span className="sr-only">(opens in a new tab)</span>
                    </a>
                  ) : (
                    <span className="font-medium">{s.name}</span>
                  )}
                  {s.reference && <span className="block text-slate-600">{s.reference}</span>}
                  {s.date && <span className="block text-xs text-slate-500">{SOURCE_DATE[s.dateType]} {day(s.date)}</span>}
                </li>
              ))}
            </ol>
          ) : (
            <p className="mt-1 text-slate-500">No sources yet.</p>
          )}
        </section>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {article.review ? (
            <span className="inline-flex items-center gap-1"><ShieldCheck className="h-4 w-4 text-brand-700" aria-hidden="true" />Reviewed by {article.review.reviewerName}, {article.review.reviewerQualification}, on {day(article.review.reviewedOn)}</span>
          ) : (
            <span>Not reviewed yet</span>
          )}
          <span>Checked against sources: {article.lastVerifiedOn ? day(article.lastVerifiedOn) : 'not yet'}</span>
          <span>Version {article.version}{article.publishedAt ? `, published ${formatDate(article.publishedAt)}` : ''}</span>
        </p>
        <p className="text-xs text-slate-500">
          Found a problem with this page? <Link to="/contact" className="underline">Tell us</Link>.
        </p>
      </footer>
    </article>
  );
}
