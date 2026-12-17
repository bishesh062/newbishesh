/**
 * Public health information: clinician-reviewed articles organised by topic, with sources.
 * Only published (reviewed) versions are ever shown here.
 */
import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ArrowLeft, BookOpen, Search, ShieldCheck, Siren } from 'lucide-react';
import clsx from 'clsx';
import { Alert, Badge, Button, DemoBadge, EmptyState, ErrorState, LoadingBlock, PageHeader, Pagination, SelectField } from '../../components/ui/index.js';
import { ArticleView } from '../../components/content/ArticleView.jsx';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { useMeta } from '../../hooks/useMeta.js';
import { healthContentApi } from '../../services/content.js';
import { formatDate } from '../../utils/format.js';

const day = (iso) => (iso ? formatDate(`${iso}T12:00:00Z`) : null);

export function HealthInfoPage() {
  useDocumentTitle('Health information');
  const meta = useMeta();
  const [params, setParams] = useSearchParams();
  const topic = params.get('topic') ?? '';
  const audience = params.get('audience') ?? '';
  const q = params.get('q') ?? '';
  const page = Number(params.get('page') ?? 1);
  const [draft, setDraft] = useState(q);

  const topics = useQuery({ queryKey: ['health-topics'], queryFn: healthContentApi.topics });
  const list = useQuery({
    queryKey: ['health-articles', { topic, audience, q, page }],
    queryFn: () => healthContentApi.list({ topic: topic || undefined, audience: audience || undefined, q: q || undefined, page }),
    placeholderData: keepPreviousData,
  });
  const update = (changes) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries({ page: '', ...changes })) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    setParams(next, { replace: true });
  };
  const total = topics.data?.reduce((n, t) => n + t.count, 0) ?? 0;

  return (
    <div className="container-page py-8">
      <PageHeader title="Health information" description="General information to help you look after your health at home and know when to get care. It is not a diagnosis or a treatment." />
      <Alert tone="warning" className="mb-6" action={<Button to="/emergency" variant="danger" size="sm" icon={Siren}>Emergency help</Button>}>
        If you think someone needs emergency care, do not wait for information here: get emergency help now.
      </Alert>

      <div className="grid gap-6 lg:grid-cols-[16rem_1fr]">
        <nav aria-label="Health topics" className="space-y-1">
          <TopicLink active={!topic} onClick={() => update({ topic: '' })} label="All topics" count={total} />
          {topics.data?.map((t) => (
            <TopicLink key={t.key} active={topic === t.key} onClick={() => update({ topic: t.key })} label={t.label} count={t.count} />
          ))}
        </nav>

        <div className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <form
              role="search"
              className="flex flex-1 items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                update({ q: draft.trim() });
              }}
            >
              <label className="flex-1">
                <span className="block text-sm font-medium text-slate-800">Search health information</span>
                <input value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={80} className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm" placeholder="e.g. safe drinking water" />
              </label>
              <Button type="submit" icon={Search}>Search</Button>
            </form>
            <SelectField
              label="Written for"
              placeholder="Everyone"
              className="w-56"
              value={audience}
              onChange={(e) => update({ audience: e.target.value })}
              options={(meta.data?.healthAudiences ?? []).filter((a) => a.key !== 'general').map((a) => ({ value: a.key, label: a.label }))}
            />
          </div>
          {topic && topics.data && <p className="text-sm text-slate-600">{topics.data.find((t) => t.key === topic)?.description}</p>}

          {list.isPending && <LoadingBlock />}
          {list.isError && <ErrorState error={list.error} onRetry={list.refetch} />}
          {list.data &&
            (list.data.items.length ? (
              <ul className={clsx('space-y-3', list.isPlaceholderData && 'opacity-60')}>
                {list.data.items.map((a) => (
                  <li key={a.id} className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone="brand">{a.topicLabel}</Badge>
                      <DemoBadge show={a.isSeedData} />
                    </div>
                    <h2 className="mt-2 text-lg font-semibold">
                      <Link to={`/health/${a.slug}`} className="text-slate-900 hover:text-brand-700 hover:underline">{a.title}</Link>
                    </h2>
                    <p className="mt-1 text-sm text-slate-700">{a.summary}</p>
                    <p className="mt-2 flex flex-wrap gap-x-3 text-xs text-slate-500">
                      <span className="inline-flex items-center gap-1"><ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />Clinician reviewed {day(a.reviewedOn)}</span>
                      <span>Checked against sources {day(a.lastVerifiedOn)}</span>
                      <span>For: {a.audience.map((x) => x.label).join(', ')}</span>
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState
                icon={BookOpen}
                title={total ? 'No articles match' : 'No health information published yet'}
                description={total ? 'Try another topic or search.' : 'Articles appear here after a clinician has reviewed them. Until then, ask a health worker, or use the symptom checker for guidance on where to get care.'}
                action={total ? null : <Button to="/symptom-checker" variant="secondary">Symptom checker</Button>}
              />
            ))}
          <Pagination meta={list.data?.meta} onPageChange={(p) => update({ page: String(p) })} />
        </div>
      </div>
    </div>
  );
}

function TopicLink({ active, onClick, label, count }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={clsx('flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-sm', active ? 'bg-brand-50 font-semibold text-brand-800' : 'text-slate-700 hover:bg-slate-100')}
    >
      {label}
      <span className="text-xs text-slate-500">{count}</span>
    </button>
  );
}

export function HealthArticlePage() {
  const { slug } = useParams();
  const article = useQuery({ queryKey: ['health-article', slug], queryFn: () => healthContentApi.get(slug), retry: (n, err) => err?.response?.status !== 404 && n < 2 });
  useDocumentTitle(article.data?.title ?? 'Health information');
  return (
    <div className="container-page max-w-3xl py-8">
      <Link to="/health" className="mb-4 inline-flex items-center gap-1 text-sm text-brand-700 hover:underline">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />Health information
      </Link>
      {article.isPending && <LoadingBlock />}
      {article.isError &&
        (article.error?.response?.status === 404 ? (
          <EmptyState icon={BookOpen} title="This article is not available" description="It may have been withdrawn or replaced." action={<Button to="/health" variant="secondary">All health information</Button>} />
        ) : (
          <ErrorState error={article.error} onRetry={article.refetch} />
        ))}
      {article.data && <ArticleView article={article.data} />}
    </div>
  );
}
