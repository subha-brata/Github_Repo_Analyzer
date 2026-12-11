import { githubFetch } from "../github_api/client.js";

const formatCommit= (commit) => {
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
    .map(file => cleanPatch(file.patch || ""))
    .filter(Boolean)
    };
}

const cleanPatch = (patch, maxAddedPerHunk = 400) => {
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
}
const getFileStatus=(status) => {
    const statusMap = {
        added: "A",
        modified: "M",
        removed: "D",
        renamed: "R"
    };

    return statusMap[status] || status;
}
export const formatCommitList = async (commitList, { limit } = {}) => {
    const targetCommits =
        typeof limit === "number" && limit > 0
            ? commitList.slice(0, limit)
            : commitList;

    const fullCommits = await Promise.all(
        targetCommits.map((commit) => githubFetch(commit.url))
    );

    return fullCommits.map(formatCommit);
};