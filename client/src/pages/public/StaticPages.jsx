/**
 * Site information pages. Their text is stored in MongoDB and edited by administrators
 * (Admin → Site pages); these components only show the published version. The emergency notice
 * on the contact page stays in code: it must never depend on editable content.
 */
import { useQuery } from '@tanstack/react-query';
import { Alert, Button, ErrorState, LoadingBlock } from '../../components/ui/index.js';
import { PageBlocks } from '../../components/content/PageBlocks.jsx';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { siteApi, SITE_PAGE_LABELS } from '../../services/site.js';
import { formatDate } from '../../utils/format.js';

function SitePage({ slug, before, after }) {
  const query = useQuery({ queryKey: ['site-page', slug], queryFn: () => siteApi.page(slug), staleTime: 60_000 });
  const page = query.data;
  useDocumentTitle(page?.title ?? SITE_PAGE_LABELS[slug]);
  return (
    <article className="container-page max-w-3xl py-12">
      {query.isPending && <LoadingBlock label="Loading page…" />}
      {query.isError && <ErrorState error={query.error} onRetry={() => query.refetch()} />}
      {page && (
        <>
          <h1 className="text-3xl font-semibold tracking-tight">{page.title}</h1>
          {page.intro && <p className="mt-3 text-lg text-slate-600">{page.intro}</p>}
          {page.legalReview.required && !page.legalReview.reviewed && (
            <Alert tone="warning" title="Draft" className="mt-6">
              This text has not been reviewed by a lawyer. It must be checked against Nepal’s Individual Privacy Act, 2075 (2018) and related rules before real use.
            </Alert>
          )}
          {before}
          <div className="prose-simple mt-8">
            <PageBlocks blocks={page.blocks} />
          </div>
          {after}
          <p className="mt-10 text-xs text-slate-500">
            Version {page.version}, published {formatDate(page.publishedAt)}
            {page.legalReview.reviewed && ` · legal review recorded ${formatDate(page.legalReview.reviewedOn)}`}
          </p>
        </>
      )}
    </article>
  );
}

export function AboutPage() {
  return <SitePage slug="about" />;
}

export function HowItWorksPage() {
  return <SitePage slug="how-it-works" after={<Button to="/register" className="mt-4">Create an account</Button>} />;
}

function ContactDetails() {
  const settings = useQuery({ queryKey: ['site-settings'], queryFn: siteApi.settings, staleTime: 60_000 });
  if (settings.isPending) return <LoadingBlock label="Loading contact details…" />;
  if (settings.isError) return <ErrorState error={settings.error} onRetry={() => settings.refetch()} title="Could not load the contact details" />;
  const { contactEmail, contactNote } = settings.data;
  return (
    <section className="mt-8" aria-labelledby="contact-email-heading">
      <h2 id="contact-email-heading" className="text-xl font-semibold">Email</h2>
      {contactEmail ? (
        <p className="mt-2">
          <a className="text-brand-700 underline" href={`mailto:${contactEmail}`}>{contactEmail}</a>
        </p>
      ) : (
        <p className="mt-2 text-slate-600">No contact address has been published yet.</p>
      )}
      {contactNote && <p className="mt-2 text-slate-700">{contactNote}</p>}
    </section>
  );
}

export function ContactPage() {
  return (
    <SitePage
      slug="contact"
      before={
        <>
          <Alert tone="error" title="Medical emergency?" className="mt-6">
            Do not use this page. Open Emergency assistance or call emergency services immediately.
          </Alert>
          <ContactDetails />
        </>
      }
    />
  );
}

export function PrivacyPage() {
  return <SitePage slug="privacy" />;
}

export function TermsPage() {
  return <SitePage slug="terms" />;
}
