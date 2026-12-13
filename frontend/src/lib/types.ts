export interface GitHubUser {
  id: number;
  login?: string;
  name: string;
  url: string;
  repos_url: string;
  html_url?: string;
}

export interface RepoListItem {
  id: number;
  name: string;
  fullName?: string;
  description?: string | null;
  language?: string | null;
  updatedAt?: string | null;
  private: boolean;
  repoUrl: string;
  languages: string;
  commits: string;
  issues: string;
  pullRequests: string;
  defaultBranch: string;
  branches: string;
  tree: string;
}

export interface UserApiResponse {
  user: GitHubUser;
  repoList: RepoListItem[];
}

export interface StructuredCommit {
  h: string;
  d: string;
  a: string;
  m: string;
  f: [string, string, number, number][];
  diff?: string[];
  llmDescription?: {
    title: string;
    description: string;
    impact: string;
  } | null;
}

export interface RepoStructureResponse {
  repository: {
    id: number;
    name: string;
    defaultBranch: string;
    languages: Record<string, number>;
    folderStructure: Record<string, string[]>;
  };
  commits: StructuredCommit[];
}

export interface RepoSummaryResponse extends RepoStructureResponse {
  model?: string;
  overallSummary: string;
  keyThemes: string[];
}
