# Health information: how articles are written and published

The public **Health information** pages (`/health`) show general guidance by topic. **The platform includes no articles.** Each one must be written from identifiable, evidence-based sources and reviewed by a licensed clinician before it is published.

## Rules for content

- Use only evidence-based, identifiable sources, for example WHO or Nepal Ministry of Health and Population guidance. Give each source's web address or a full reference, and its date where available.
- Do not promote unverified traditional remedies, dangerous practices or unsupported treatments.
- Keep supportive home care clearly separate from treatment. Home care must never delay a medical evaluation that is needed. Say when to get medical help.
- Write for the chosen audience: everyone, adults, parents and carers of children, older adults, pregnant women, or people with long-term conditions.

## What an article holds

- Title, summary, topic, audience, language (English or Nepali), web address (slug) and search tags.
- Sections of plain text. A blank line starts a new paragraph, and lines starting with "- " make a bulleted list. HTML is never interpreted.
- Warnings, shown under "Important".
- "Get medical help if" signs. These are required for the topics care at home, hydration, basic first aid, when to see a health worker, and urgent warning signs. Except for hydration, the box is shown before the article text on those topics.
- Sources, and the date the text was last checked against them.
- The clinician review: name, qualification, registration number, date and notes.

The nine topics are: care at home, prevention, hygiene, nutrition, hydration, healthy habits, basic first aid, when to see a health worker, and urgent warning signs.

## Workflow (Super Admin, under Health information)

1. **Draft.** Write the article. Nothing is public.
2. **Clinical review.** Record the reviewer's outcome: approved, or changes requested. Changing the text afterwards cancels the approval, because the review is tied to the exact text.
3. **Publish.** It becomes possible only when all of these hold:
   - there is at least one source;
   - there is at least one warning;
   - the "get medical help" signs are there where the topic requires them;
   - the last-checked date is filled in;
   - the current text has an approved review.

   Then confirm three statements:
   - the text is supported by its sources;
   - it promotes no unsupported treatments;
   - home care is presented as support, with when to get help.
4. **After publishing:**
   - *Revise* creates a new draft version; publishing it replaces the old version.
   - *Record checked against sources* updates the date without a new version.
   - *Withdraw* removes the article from the site, with a reason.

Each article keeps all its versions, and there is at most one draft at a time. Every step is recorded in the audit log (`admin.content.*`).

## What visitors see

Visitors see:
- the article and its sources (links open in a new tab);
- warnings and when to get help, with an Emergency help button;
- the reviewer's name, qualification and review date;
- the date last checked against the sources and the version.

They never see the reviewer's registration number.

Entries marked as development seed data carry a "Demo data" label.
