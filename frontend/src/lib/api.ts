import type {
  RepoStructureResponse,
  RepoSummaryResponse,
  UserApiResponse,
} from './types';

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';

async function requestJson<T>(path: string): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    cache: 'no-store',
  });

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(
      payload?.error || `Request to ${path} failed with status ${response.status}`
    );
  }
  return payload as T;
}

export function fetchUserAndRepos(): Promise<UserApiResponse> {
  return requestJson<UserApiResponse>('/user');
}

export function fetchRepoStructure(
  id: string | number,
  limit = 10
): Promise<RepoStructureResponse> {
  return requestJson<RepoStructureResponse>(`/repo?id=${id}&limit=${limit}`);
}

export function fetchRepoSummary(
  id: string | number,
  limit = 10
): Promise<RepoSummaryResponse> {
  return requestJson<RepoSummaryResponse>(`/summary?id=${id}&limit=${limit}`);
}
