'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { fetchRepoStructure, fetchRepoSummary } from '@/lib/api';
import type { RepoStructureResponse, RepoSummaryResponse } from '@/lib/types';

export default function RepoCommitsPage() {
  const params = useParams<{ id: string }>();
  const repoId = params?.id;

  const [structure, setStructure] = useState<RepoStructureResponse | null>(
    null
  );
  const [summary, setSummary] = useState<RepoSummaryResponse | null>(null);
  const [loadingRepo, setLoadingRepo] = useState(true);
  const [loadingSummary, setLoadingSummary] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summaryError, setSummaryError] = useState<string | null>(null);

  useEffect(() => {
    if (!repoId) return;
    let cancelled = false;

    async function load() {
      setLoadingRepo(true);
      setError(null);
      try {
        const data = await fetchRepoStructure(repoId);
        if (!cancelled) setStructure(data);
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : 'Failed to load repository structure'
          );
        }
      } finally {
        if (!cancelled) setLoadingRepo(false);
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [repoId]);

  const handleGenerateSummary = async () => {
    if (!repoId) return;
    setLoadingSummary(true);
    setSummaryError(null);
    try {
      const data = await fetchRepoSummary(repoId);
      setSummary(data);
    } catch (err) {
      setSummaryError(
        err instanceof Error ? err.message : 'Failed to generate AI summary'
      );
    } finally {
      setLoadingSummary(false);
    }
  };

  const commits = summary?.commits || structure?.commits || [];
  const repo = summary?.repository || structure?.repository;

  return (
    <div className="min-h-screen flex flex-col">
      <header className="sticky top-0 z-20 bg-light-surface-container-lowest border-b border-light-outline-variant">
        <div className="max-w-5xl mx-auto px-page-margin h-16 flex items-center justify-between gap-gutter-md">
          <div className="flex items-center gap-gutter-lg">
            <Link href="/repositories" className="flex items-center gap-gutter-sm">
              <span className="inline-flex items-center justify-center w-8 h-8 rounded bg-light-primary text-light-on-primary">
                <span
                  className="material-symbols-outlined text-title-lg"
                  aria-hidden="true"
                >
                  commit
                </span>
              </span>
              <span className="font-headline text-title-lg text-light-on-surface">
                DiffBrief
              </span>
            </Link>
            <nav aria-label="Primary" className="flex items-center gap-gutter-md">
              <Link
                href="/repositories"
                className="font-label text-label-lg text-light-on-surface-variant hover:text-light-on-surface"
              >
                Repositories
              </Link>
            </nav>
          </div>
          <Link
            href="/repositories"
            className="font-label text-label-md text-light-primary hover:underline"
          >
            ← Back to Repositories
          </Link>
        </div>
      </header>

      <main className="flex-1 w-full max-w-5xl mx-auto px-page-margin py-gutter-xl flex flex-col gap-gutter-lg">
        {loadingRepo && (
          <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded p-gutter-lg">
            <p className="font-body text-body-md text-light-on-surface-variant">
              Loading repository commits…
            </p>
          </div>
        )}

        {error && (
          <div className="bg-light-error-container border border-light-error rounded p-gutter-lg flex flex-col gap-gutter-sm">
            <p className="font-title text-title-md text-light-on-error-container">
              {error}
            </p>
            <Link
              href="/repositories"
              className="font-label text-label-md text-light-on-error-container underline"
            >
              Return to Repositories to initialize session
            </Link>
          </div>
        )}

        {!loadingRepo && repo && (
          <>
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-gutter-md">
              <div>
                <h1 className="font-headline text-headline-lg text-light-on-surface">
                  {repo.name}
                </h1>
                <p className="font-mono text-mono-sm text-light-on-surface-variant">
                  Branch: {repo.defaultBranch} · {commits.length} recent commits
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleGenerateSummary()}
                disabled={loadingSummary}
                className="px-gutter-md py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container disabled:opacity-50 transition-colors duration-state-change"
              >
                {loadingSummary ? 'Summarizing with AI…' : 'Generate AI Summary'}
              </button>
            </div>

            {summaryError && (
              <div className="bg-light-error-container border border-light-error rounded p-gutter-md">
                <p className="font-body text-body-sm text-light-on-error-container">
                  {summaryError}
                </p>
              </div>
            )}

            {summary && (
              <section className="bg-light-surface-container-lowest border border-light-primary rounded p-gutter-lg flex flex-col gap-gutter-sm">
                <h2 className="font-title text-title-md text-light-on-surface">
                  Overall AI Summary
                </h2>
                <p className="font-body text-body-md text-light-on-surface-variant">
                  {summary.overallSummary}
                </p>
                {summary.keyThemes.length > 0 && (
                  <div className="flex flex-wrap gap-gutter-xs pt-gutter-xs">
                    {summary.keyThemes.map((theme) => (
                      <span
                        key={theme}
                        className="px-gutter-sm py-gutter-xs rounded-sm bg-light-surface-variant text-light-on-surface-variant font-label text-label-sm"
                      >
                        {theme}
                      </span>
                    ))}
                  </div>
                )}
              </section>
            )}

            <section className="flex flex-col gap-gutter-md">
              {commits.map((commit) => (
                <article
                  key={commit.h}
                  className="bg-light-surface-container-lowest border border-light-outline-variant rounded p-gutter-lg flex flex-col gap-gutter-sm"
                >
                  <div className="flex items-center justify-between gap-gutter-sm">
                    <span className="font-mono text-mono-sm text-light-primary">
                      {commit.h}
                    </span>
                    <span className="font-body text-body-sm text-light-on-surface-variant">
                      {commit.a} · {commit.d}
                    </span>
                  </div>
                  <h3 className="font-title text-title-md text-light-on-surface">
                    {commit.llmDescription?.title || commit.m}
                  </h3>
                  {commit.llmDescription?.description && (
                    <p className="font-body text-body-md text-light-on-surface-variant">
                      {commit.llmDescription.description}
                    </p>
                  )}
                  <div className="font-mono text-mono-sm text-light-on-surface-variant">
                    {commit.f.length} files changed
                  </div>
                </article>
              ))}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
