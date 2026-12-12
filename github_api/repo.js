import { githubFetch } from "./client.js";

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
        this.branchList = await githubFetch(this.branches);
        return this.branchList;
    }

    async getCommitList(limit) {
        const url =
            typeof limit === "number" && limit > 0
                ? `${this.commits}?per_page=${limit}`
                : this.commits;
        const data = await githubFetch(url);
        this.commitList = data.map((commit) => {
          return {
               sha:commit.sha,
               url:commit.url,
               message:commit.commit.message,
               auhor:commit.commit.author,
          };
        });
        return this.commitList;
    }

    async getIssueList() {
        const data = await githubFetch(this.issues);
        this.issueList = data.filter(
            issue => !issue.pull_request
        );

        return this.issueList;
    }

    async getPullRequestList() {
        this.pullRequestList = await githubFetch(this.pullRequests);
        return this.pullRequestList;
    }

    async getMergeList() {

        if (this.pullRequestList.length === 0) {
            await this.getPullRequestList();
        }

        this.mergeList = this.pullRequestList.filter(
            pullRequest => pullRequest.merged_at !== null
        );

        return this.mergeList;
    }

    async getLanguagesList() {
        this.languagesList = await githubFetch(this.languages);
        return this.languagesList;
    }

    async getFolderStructure() {
        const url =
            `${this.tree}/${this.defaultBranch}?recursive=1`;

        const data = await githubFetch(url);

        this.folderStructure = (data.tree || []).map(item => ({
            path: item.path,
            type: item.type === "tree" ? "folder" : "file"
        }));

        return this.folderStructure;
    }

    async loadSummaryData(limit) {
        await Promise.all([
            this.getCommitList(limit),
            this.getLanguagesList(),
            this.getFolderStructure()
        ]);

        return this;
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