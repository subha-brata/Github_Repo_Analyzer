import { githubFetch } from "../github_api/client.js";

const IGNORED_DIFF_PATTERNS = [
    /(?:^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|Cargo\.lock|poetry\.lock)$/i,
    /\.(min\.js|min\.css|map|lock|svg|png|jpg|jpeg|gif|webp|ico|woff2?|ttf|pdf)$/i
];

const shouldSkipDiff = (filename = "") =>
    IGNORED_DIFF_PATTERNS.some((pattern) => pattern.test(filename));

const formatCommit = (commit) => {
    return {
        h: commit.sha.substring(0, 7),

        d: commit.commit.author?.date.substring(0, 10) || "",

        a: commit.author?.login ||
           commit.commit.author?.name ||
           "",

        m: commit.commit.message || "",

        f: (commit.files || []).map(file => [
            file.filename,
            getFileStatus(file.status),
            file.additions || 0,
            file.deletions || 0
        ]),

        diff: (commit.files || [])
            .map(file => (shouldSkipDiff(file.filename) ? "" : cleanPatch(file.patch || "")))
            .filter(Boolean)
    };
};

const cleanPatch = (patch, maxAddedPerHunk = 200) => {
  const out = [];
  let added = 0;
  for (const line of patch.split("\n")) {
    if (line.startsWith("@@")) {
      out.push(line.replace(/^@@ -\S+ (\+\S+) @@/, "@@ $1 @@"));
      added = 0;
    } else if (line.startsWith("+")) {
      const body = line.slice(1).trim();
      if (!body || body.startsWith("//")) continue;
      if (++added <= maxAddedPerHunk) out.push(line);
      else if (added === maxAddedPerHunk + 1) out.push("+ …[more lines]");
    } else if (line.startsWith("-")) {
      out.push(line);
    }
  }
  return out.join("\n");
};

const getFileStatus = (status) => {
    const statusMap = {
        added: "A",
        modified: "M",
        removed: "D",
        renamed: "R"
    };

    return statusMap[status] || status;
};

export const formatCommitList = async (commitList, { limit, onProgress } = {}) => {
    const targetCommits =
        typeof limit === "number" && limit > 0
            ? commitList.slice(0, limit)
            : commitList;

    let completed = 0;
    const total = targetCommits.length;

    const fullCommits = await Promise.all(
        targetCommits.map(async (commit) => {
            const fullCommit = await githubFetch(commit.url);
            completed += 1;
            onProgress?.({
                completed,
                total,
                sha: commit.sha.substring(0, 7)
            });
            return fullCommit;
        })
    );

    return fullCommits.map(formatCommit);
};
