import * as _user from "./github_api/user.js";
import * as _repo from "./github_api/repo.js";
import * as _commitStructure from "./analyzers/commitStructure.js";
import { buildTree } from "./analyzers/folderStructure.js";
import { summarizeRepoChanges } from "./llm/summarizer.js";
import cors from "cors";
import express from "express";

const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 3000;
const DEFAULT_URL = process.env.GITHUB_URL;
const GITHUB_PAT = (process.env.GITHUB_PAT || "").trim();

let cachedSession = {
    cacheKey: null,
    user: null,
    repoList: null,
    structure: null,
    summaries: new Map()
};

class HttpError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}

function parseLimit(rawLimit, defaultLimit = 10) {
    if (rawLimit === undefined) return defaultLimit;
    const parsed = Number.parseInt(rawLimit, 10);
    if (Number.isNaN(parsed)) return defaultLimit;
    return Math.min(Math.max(parsed, 1), 30);
}

function parseRepoId(rawId) {
    if (rawId === undefined || rawId === "") {
        throw new HttpError(400, "Query parameter 'id' is required");
    }
    const id = Number(rawId);
    if (!Number.isInteger(id) || id <= 0) {
        throw new HttpError(400, "Invalid 'id' query parameter");
    }
    return id;
}

function writeInlineProgress(message) {
    if (process.stdout.isTTY) {
        process.stdout.write(`\r\x1b[K${message}`);
    } else {
        console.log(message);
    }
}

async function ensureUserAndRepos(rawUrl, { forceRefresh = false } = {}) {
    const hasPat = Boolean(GITHUB_PAT && !GITHUB_PAT.toLowerCase().includes("your_"));

    if (rawUrl && !_user.validateUrl(rawUrl)) {
        throw new HttpError(400, "Invalid GitHub API URL");
    }

    // Authenticate directly via GITHUB_PAT (/user + /user/repos) unless an explicit ?url= is passed
    const targetUrl = rawUrl || (hasPat ? _user.AUTH_USER_URL : DEFAULT_URL);
    if (!_user.validateUrl(targetUrl)) {
        throw new HttpError(400, "Configure GITHUB_PAT or provide a valid GitHub API URL");
    }

    const cacheKey = `${targetUrl}:${hasPat ? "pat" : "anon"}`;
    if (
        !forceRefresh &&
        cachedSession.cacheKey === cacheKey &&
        cachedSession.user &&
        cachedSession.repoList
    ) {
        return cachedSession;
    }

    const startedAt = Date.now();
    console.log(`[user] Fetching user details and repository list (${hasPat ? "PAT" : "URL"})...`);

    const token = hasPat ? GITHUB_PAT : undefined;
    const user = await _user.createNewUser(targetUrl, { token });
    const repoList = await _user.getRepoList(user, { token });

    cachedSession = {
        cacheKey,
        user,
        repoList,
        structure: null,
        summaries: new Map()
    };

    console.log(
        `[user] Loaded @${user.login || user.name} (${repoList.length} repositories) in ${((Date.now() - startedAt) / 1000).toFixed(1)}s`
    );
    return cachedSession;
}

async function loadRepoStructure({ id, limit }) {
    const repoId = parseRepoId(id);
    if (!cachedSession.repoList) {
        throw new HttpError(400, "Session not initialized. Call GET /user first.");
    }

    const repo = _repo.getRepobyId(cachedSession.repoList, repoId);
    if (!repo) {
        throw new HttpError(404, `Repository with id ${repoId} not found in session`);
    }

    const startedAt = Date.now();
    console.log(`[repo] Loading metadata and up to ${limit} commits for ${repo.name}...`);

    await repo.loadSummaryData(limit);
    const totalCommits = Math.min(repo.commitList.length, limit);

    const commits = await _commitStructure.formatCommitList(repo.commitList, {
        limit,
        onProgress: ({ completed, total, sha }) => {
            writeInlineProgress(`[repo] Fetching commit details: ${completed}/${total} (${sha})`);
        }
    });

    if (totalCommits > 0 && process.stdout.isTTY) {
        process.stdout.write("\n");
    }

    console.log(
        `[repo] Structured ${commits.length} commits for ${repo.name} in ${((Date.now() - startedAt) / 1000).toFixed(1)}s`
    );

    return {
        repository: {
            id: repo.id,
            name: repo.name,
            defaultBranch: repo.defaultBranch,
            languages: repo.languagesList,
            folderStructure: buildTree(repo.folderStructure)
        },
        commits
    };
}

function handleError(res, err) {
    const status =
        err instanceof HttpError
            ? err.status
            : err.message.includes("GEMINI_API_KEY")
              ? 503
              : 500;
    console.error(`[error ${status}] ${err.message}`);
    return res.status(status).json({ error: err.message });
}

app.get("/user", async (req, res) => {
    try {
        const { user, repoList } = await ensureUserAndRepos(req.query.url, {
            forceRefresh: true
        });
        return res.status(200).json({ user, repoList });
    } catch (err) {
        return handleError(res, err);
    }
});

app.get("/repo", async (req, res) => {
    try {
        const structure = await loadRepoStructure({
            id: req.query.id,
            limit: parseLimit(req.query.limit)
        });
        cachedSession.structure = structure;
        return res.status(200).json(structure);
    } catch (err) {
        return handleError(res, err);
    }
});

app.get("/summary", async (req, res) => {
    try {
        const limit = parseLimit(req.query.limit);
        const includeDiff = req.query.includeDiff === "true";
        const refresh = req.query.refresh === "true";

        console.log(
            `[summary] Request received (id=${req.query.id ?? "session"}, limit=${limit}, includeDiff=${includeDiff}, refresh=${refresh})`
        );

        let structure = cachedSession.structure;
        if (req.query.id !== undefined) {
            const requestedId = parseRepoId(req.query.id);
            const matchesCached =
                !refresh &&
                structure?.repository?.id === requestedId &&
                (req.query.limit === undefined || structure.commits.length <= limit);

            if (!matchesCached) {
                structure = await loadRepoStructure({ id: requestedId, limit });
                cachedSession.structure = structure;
            }
        } else if (!structure) {
            throw new HttpError(
                400,
                "No repository structure in session. Call GET /repo?id=<repoId> first."
            );
        }

        const commitKey = structure.commits.map((c) => c.h).join(",");
        const summaryCacheKey = `${structure.repository.id}:${commitKey}:${includeDiff}`;

        if (!refresh && cachedSession.summaries.has(summaryCacheKey)) {
            console.log(
                `[summary] Returning cached summary for ${structure.repository.name} (${structure.commits.length} commits)`
            );
            return res.status(200).json(cachedSession.summaries.get(summaryCacheKey));
        }

        const startedAt = Date.now();
        const summary = await summarizeRepoChanges({
            ...structure,
            options: {
                includeDiff,
                onProgress: ({ completed, total }) => {
                    console.log(`[summary] Progress: ${completed}/${total} batch(es) completed`);
                }
            }
        });

        console.log(
            `[summary] Completed ${summary.repository.name} (${summary.commits.length} commits) in ${((Date.now() - startedAt) / 1000).toFixed(1)}s`
        );

        cachedSession.summaries.set(summaryCacheKey, summary);
        return res.status(200).json(summary);
    } catch (err) {
        return handleError(res, err);
    }
});

app.listen(PORT, () => {
    console.log(`Repo Summarizer listening on http://localhost:${PORT}`);
});
