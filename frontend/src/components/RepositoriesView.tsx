'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { fetchUserAndRepos } from '@/lib/api';
import type { GitHubUser, RepoListItem } from '@/lib/types';

type VisibilityFilter = 'all' | 'private' | 'public';

function getInitials(user: GitHubUser | null): string {
  const source = (user?.name || user?.login || 'GH').trim();
  const parts = source.split(/[\s_-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

function formatRelativeDate(dateStr?: string | null): string {
  if (!dateStr) return 'Recently';
  const date = new Date(dateStr);
  if (Number.isNaN(date.getTime())) return 'Recently';

  const diffMs = Date.now() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  if (diffMins < 1) return 'Just now';
  if (diffMins < 60) return `${diffMins}m ago`;

  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) return `${diffHours}h ago`;

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return `${diffDays}d ago`;

  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export default function RepositoriesView() {
  const [user, setUser] = useState<GitHubUser | null>(null);
  const [repoList, setRepoList] = useState<RepoListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [visibilityFilter, setVisibilityFilter] =
    useState<VisibilityFilter>('all');
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);

  const loadUser = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchUserAndRepos();
      setUser(data.user);
      setRepoList(Array.isArray(data.repoList) ? data.repoList : []);
      setLastSyncedAt(new Date());
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to load repositories'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadUser();
  }, [loadUser]);

  const counts = useMemo(() => {
    const privateCount = repoList.filter((r) => r.private).length;
    const publicCount = repoList.length - privateCount;
    return {
      all: repoList.length,
      private: privateCount,
      public: publicCount,
    };
  }, [repoList]);

  const filteredRepos = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return repoList.filter((repo) => {
      const vis = repo.private ? 'private' : 'public';
      const matchVis = visibilityFilter === 'all' || vis === visibilityFilter;
      if (!matchVis) return false;
      if (!q) return true;

      const haystack = [
        repo.fullName || repo.name,
        repo.description || '',
        repo.language || '',
        repo.defaultBranch || '',
      ]
        .join(' ')
        .toLowerCase();

      return haystack.includes(q);
    });
  }, [repoList, searchQuery, visibilityFilter]);

  const handleResetFilters = () => {
    setSearchQuery('');
    setVisibilityFilter('all');
  };

  const userHandle = user?.login || user?.name || 'github-user';

  return (
    <div className="min-h-screen flex flex-col">
      {/* Shared App Shell Header */}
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
                className="font-label text-label-lg text-light-primary border-b-2 border-light-primary py-gutter-xs"
              >
                Repositories
              </Link>
            </nav>
          </div>

          <div className="flex items-center gap-gutter-md">
            <div className="flex items-center gap-gutter-sm px-gutter-sm py-gutter-xs rounded bg-light-surface-container-low border border-light-outline-variant">
              <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-light-primary text-light-on-primary font-label text-label-sm">
                {loading ? '..' : getInitials(user)}
              </span>
              <span className="font-mono text-mono-sm text-light-on-surface">
                @{userHandle}
              </span>
            </div>
            <button
              type="button"
              onClick={() => void loadUser()}
              disabled={loading}
              className="font-label text-label-md text-light-on-surface-variant hover:text-light-on-surface disabled:opacity-50 transition-colors duration-state-change"
            >
              {loading ? 'Syncing…' : 'Sync'}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-5xl mx-auto px-page-margin py-gutter-xl flex flex-col gap-gutter-lg">
        {/* Page Title & Filter Bar */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-gutter-md">
          <div className="flex flex-col gap-gutter-xs">
            <h1 className="font-headline text-headline-lg text-light-on-surface">
              GitHub Repositories
            </h1>
            <p className="font-body text-body-md text-light-on-surface-variant">
              Select a repository to inspect AI-generated commit descriptions.
            </p>
          </div>

          <div className="flex items-center gap-gutter-sm">
            <div
              className="inline-flex rounded border border-light-outline-variant bg-light-surface-container-lowest p-gutter-xs gap-gutter-xs"
              role="tablist"
              aria-label="Repository visibility"
            >
              {(
                [
                  { id: 'all', label: `All (${counts.all})` },
                  { id: 'private', label: `Private (${counts.private})` },
                  { id: 'public', label: `Public (${counts.public})` },
                ] as const
              ).map((tab) => {
                const isSelected = visibilityFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => setVisibilityFilter(tab.id)}
                    className={`px-gutter-sm py-gutter-xs rounded-sm font-label text-label-md tabular-nums transition-colors duration-state-change ${
                      isSelected
                        ? 'bg-light-primary text-light-on-primary'
                        : 'text-light-on-surface-variant hover:text-light-on-surface'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Search Bar */}
        <div className="w-full max-w-md">
          <label className="flex flex-col gap-gutter-xs">
            <span className="sr-only">Search repositories</span>
            <div className="relative flex items-center">
              <span
                className="material-symbols-outlined text-title-md text-light-on-surface-variant absolute left-gutter-md pointer-events-none"
                aria-hidden="true"
              >
                search
              </span>
              <input
                id="repo-search"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter repositories by name or language..."
                className="w-full pl-10 pr-gutter-md py-gutter-sm bg-light-surface-container-lowest text-light-on-surface placeholder:text-light-on-surface-variant font-body text-body-md rounded border border-light-outline-variant focus:border-light-primary focus:ring-1 focus:ring-light-primary focus:outline-none"
              />
            </div>
          </label>
        </div>

        {/* Error State */}
        {error && (
          <div
            role="alert"
            className="bg-light-error-container border border-light-error rounded p-gutter-lg flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-md"
          >
            <div className="flex flex-col gap-gutter-xs">
              <p className="font-title text-title-md text-light-on-error-container">
                Could not load repositories from /user
              </p>
              <p className="font-body text-body-sm text-light-on-error-container">
                {error}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadUser()}
              className="self-start sm:self-auto px-gutter-md py-gutter-sm rounded bg-light-error text-light-on-error font-label text-label-md hover:opacity-90 transition-opacity duration-state-change"
            >
              Retry
            </button>
          </div>
        )}

        {/* Loading Skeleton */}
        {loading && (
          <section
            aria-label="Loading repositories"
            className="grid grid-cols-1 md:grid-cols-2 gap-gutter-md"
          >
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="h-40 bg-light-surface-container-lowest border border-light-outline-variant rounded p-gutter-lg flex flex-col justify-between animate-pulse"
              >
                <div className="flex flex-col gap-gutter-sm">
                  <div className="flex items-center justify-between">
                    <div className="h-5 w-44 rounded bg-light-surface-container-high" />
                    <div className="h-5 w-14 rounded-sm bg-light-surface-container-high" />
                  </div>
                  <div className="h-4 w-full rounded bg-light-surface-container" />
                  <div className="h-4 w-2/3 rounded bg-light-surface-container" />
                </div>
                <div className="pt-gutter-sm border-t border-light-outline-variant flex items-center justify-between">
                  <div className="h-4 w-24 rounded bg-light-surface-container" />
                  <div className="h-4 w-16 rounded bg-light-surface-container" />
                </div>
              </div>
            ))}
          </section>
        )}

        {/* Repositories Grid */}
        {!loading && !error && filteredRepos.length > 0 && (
          <section
            aria-label="Repository list"
            className="grid grid-cols-1 md:grid-cols-2 gap-gutter-md items-stretch"
          >
            {filteredRepos.map((repo) => {
              const displayName = repo.fullName || repo.name;
              const isPrivate = Boolean(repo.private);

              return (
                <Link
                  key={repo.id}
                  href={`/repositories/${repo.id}`}
                  className="h-full bg-light-surface-container-lowest border border-light-outline-variant rounded p-gutter-lg flex flex-col justify-between gap-gutter-md hover:border-light-primary hover:bg-light-surface-container-low focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-primary transition-colors duration-state-change ease-state-change"
                >
                  <div className="flex flex-col gap-gutter-sm">
                    <header className="flex items-center justify-between gap-gutter-sm">
                      <div className="flex items-center gap-gutter-sm min-w-0">
                        <span
                          className="material-symbols-outlined text-title-md text-light-primary shrink-0"
                          aria-hidden="true"
                        >
                          {isPrivate ? 'folder_code' : 'public'}
                        </span>
                        <h2 className="font-title text-title-md text-light-on-surface truncate">
                          {displayName}
                        </h2>
                      </div>
                      <span
                        className={`font-label text-label-sm px-gutter-sm py-gutter-xs rounded-sm shrink-0 ${
                          isPrivate
                            ? 'bg-light-surface-variant text-light-on-surface-variant border border-light-outline-variant'
                            : 'bg-light-primary text-light-on-primary'
                        }`}
                      >
                        {isPrivate ? 'Private' : 'Public'}
                      </span>
                    </header>
                    <p className="font-body text-body-md text-light-on-surface-variant text-pretty line-clamp-2">
                      {repo.description || 'No description provided.'}
                    </p>
                  </div>

                  <footer className="flex items-center justify-between pt-gutter-sm border-t border-light-outline-variant text-light-on-surface-variant">
                    <div className="flex items-center gap-gutter-md">
                      <span className="font-mono text-mono-sm">
                        {repo.language || 'Unknown'}
                      </span>
                      <span className="font-body text-body-sm">
                        {repo.defaultBranch}
                      </span>
                    </div>
                    <span className="font-body text-body-sm tabular-nums">
                      {formatRelativeDate(repo.updatedAt)}
                    </span>
                  </footer>
                </Link>
              );
            })}
          </section>
        )}

        {/* Empty state */}
        {!loading && !error && filteredRepos.length === 0 && (
          <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded p-gutter-xl text-center flex flex-col items-center gap-gutter-sm">
            <p className="font-title text-title-md text-light-on-surface">
              {repoList.length === 0
                ? 'No repositories found'
                : 'No repositories match your filter'}
            </p>
            <p className="font-body text-body-sm text-light-on-surface-variant">
              {repoList.length === 0
                ? 'No repositories were returned for this GitHub account.'
                : `Clear your search query or switch visibility tabs to see all ${repoList.length} repositories.`}
            </p>
            {repoList.length > 0 && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="mt-gutter-xs px-gutter-md py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container transition-colors duration-state-change"
              >
                Reset filters
              </button>
            )}
          </div>
        )}
      </main>

      {/* Shared Footer */}
      <footer className="border-t border-light-outline-variant bg-light-surface-container-lowest">
        <div className="max-w-5xl mx-auto px-page-margin py-gutter-md flex items-center justify-between text-light-on-surface-variant">
          <span className="font-body text-body-sm">
            Synced with GitHub ·{' '}
            {lastSyncedAt
              ? `Last checked ${lastSyncedAt.toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                })}`
              : 'Connecting…'}
          </span>
          <span className="font-body text-body-sm">DiffBrief</span>
        </div>
      </footer>
    </div>
  );
}
