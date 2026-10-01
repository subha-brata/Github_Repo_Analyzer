// 
class Repository {
    constructor(
        id,
        name,
        defaultBranch,
        branches,
        commits,
        issues,
        pullRequests,
        languages,
        tree
    ) {
        // Basic repository information
        this.id = id;
        this.name = name;
        this.defaultBranch = defaultBranch;

        // GitHub API URLs
        this.branches = branches;
        this.commits = commits;
        this.issues = issues;
        this.pullRequests = pullRequests;
        this.languages = languages;
        this.tree = tree;

        // Actual fetched data
        this.branchList = [];
        this.commitList = [];
        this.issueList = [];
        this.pullRequestList = [];
        this.mergeList = [];
        this.languagesList = [];
        this.folderStructure = [];
    }

    async getBranchList() {
        const response = await fetch(this.branches);

        if (!response.ok) {
            throw new Error(
                `Failed to fetch branches: ${response.status}`
            );
        }

        this.branchList = await response.json();
        
        return this.branchList;
    }

    async getCommitList() {
        const response = await fetch(this.commits);

        if (!response.ok) {
            throw new Error(
                `Failed to fetch commits: ${response.status}`
            );
        }
        const data= await response.json();
        this.commitList = data.map((commit) => {
          return (
               commit.sha,
               commit.sha_url);

        });
        return this.commitList;
    }

    async getIssueList() {
        const response = await fetch(this.issues);

        if (!response.ok) {
            throw new Error(
                `Failed to fetch issues: ${response.status}`
            );
        }

        const data = await response.json();
        this.issueList = data.filter(
            issue => !issue.pull_request
        );

        return this.issueList;
    }

    async getPullRequestList() {
        const response = await fetch(this.pullRequests);

        if (!response.ok) {
            throw new Error(
                `Failed to fetch pull requests: ${response.status}`
            );
        }

        this.pullRequestList = await response.json();

        return this.pullRequestList;
    }

    async getMergeList() {
        // GitHub's pull request API returns merged_at.
        // Filter only the PRs that have actually been merged.

        if (this.pullRequestList.length === 0) {
            await this.getPullRequestList();
        }

        this.mergeList = this.pullRequestList.filter(
            pullRequest => pullRequest.merged_at !== null
        );

        return this.mergeList;
    }

    async getLanguagesList() {
        const response = await fetch(this.languages);

        if (!response.ok) {
            throw new Error(
                `Failed to fetch languages: ${response.status}`
            );
        }

        this.languagesList = await response.json();

        return this.languagesList;
    }

    async getFolderStructure() {
        const url =
            `${this.tree}/${this.defaultBranch}?recursive=1`;

        const response = await fetch(url);

        if (!response.ok) {
            throw new Error(
                `Failed to fetch repository structure: ${response.status}`
            );
        }

        const data = await response.json();

        this.folderStructure = data.tree.map(item => ({
            path: item.path,
            type: item.type === "tree" ? "folder" : "file"
        }));

        return this.folderStructure;
    }

    async loadAll() {
        await Promise.all([
            this.getBranchList(),
            this.getCommitList(),
            this.getIssueList(),
            this.getPullRequestList(),
            this.getLanguagesList(),
            this.getFolderStructure()
        ]);
        await this.getMergeList();

        return this;
    }
}


const getRepobyId = (repoList, id) => {
    try {
        if (!repoList || repoList.length === 0) {
            throw new Error("Repo List is Empty");
        }

        const repo = repoList.find(repo => repo.id === id);

        if (!repo) {
            throw new Error(
                `Repository with id ${id} not found`
            );
        }

        return new Repository(
            repo.id,
            repo.name,
            repo.defaultBranch,
            repo.branches,
            repo.commits,
            repo.issues,
            repo.pullRequests,
            repo.languages,
            repo.tree
        );

    } catch (error) {
        console.error(error);
        return null;
    }
};


export {
    getRepobyId
};