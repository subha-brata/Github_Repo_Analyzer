import { GoogleGenAI } from "@google/genai";

const DEFAULT_MODEL = process.env.GEMINI_MODEL || "gemini-4-hydrogen";
const PLACEHOLDER_KEYS = new Set(["", "your_gemini_api_key_here", "dummy", "changeme"]);
const MAX_DIFF_CHARS_PER_COMMIT = 6000;

const SUMMARY_RESPONSE_SCHEMA = {
    type: "object",
    properties: {
        overallSummary: {
            type: "string",
            description: "High-level summary of what changed across the analyzed commits and how they affect the repository."
        },
        keyThemes: {
            type: "array",
            items: { type: "string" },
            description: "Concise list of main themes, areas, or features touched by these commits."
        },
        commits: {
            type: "array",
            items: {
                type: "object",
                properties: {
                    hash: {
                        type: "string",
                        description: "The 7-character commit hash (matching input h)."
                    },
                    title: {
                        type: "string",
                        description: "Short one-line summary of the commit."
                    },
                    description: {
                        type: "string",
                        description: "Clear technical description of what was changed in this commit and why."
                    },
                    impact: {
                        type: "string",
                        enum: ["feature", "fix", "refactor", "docs", "chore", "test", "other"]
                    }
                },
                required: ["hash", "title", "description", "impact"]
            }
        }
    },
    required: ["overallSummary", "keyThemes", "commits"]
};

/**
 * Validates GEMINI_API_KEY and creates a GoogleGenAI client instance.
 */
export function createGeminiClient() {
    const apiKey = (process.env.GEMINI_API_KEY || "").trim();
    if (!apiKey || PLACEHOLDER_KEYS.has(apiKey.toLowerCase())) {
        throw new Error(
            "GEMINI_API_KEY is not configured. Please set a valid Gemini API key in your .env file."
        );
    }
    return new GoogleGenAI({ apiKey });
}

/**
 * Truncates diffs per commit so large patches stay within reasonable prompt limits.
 */
function prepareCommitsForPrompt(commits) {
    return commits.map((commit) => {
        const joinedDiff = Array.isArray(commit.diff) ? commit.diff.join("\n---\n") : "";
        const truncatedDiff =
            joinedDiff.length > MAX_DIFF_CHARS_PER_COMMIT
                ? `${joinedDiff.slice(0, MAX_DIFF_CHARS_PER_COMMIT)}\n...[diff truncated]`
                : joinedDiff;

        return {
            h: commit.h,
            d: commit.d,
            a: commit.a,
            m: commit.m,
            f: commit.f,
            diff: truncatedDiff
        };
    });
}

/**
 * Summarizes repository commits and overall changes using the Gemini Interactions API.
 *
 * @param {object} params
 * @param {object} params.repository - Repository metadata (name, defaultBranch, languages, folderStructure).
 * @param {Array<object>} params.commits - Structured commits from formatCommitList.
 * @param {object} [params.options]
 * @param {boolean} [params.options.includeDiff=false] - Whether to include raw diffs in returned commit entries.
 * @returns {Promise<object>} Structured summary with overallSummary, keyThemes, and annotated commits.
 */
export async function summarizeRepoChanges({ repository, commits, options = {} }) {
    const { includeDiff = false } = options;

    if (!Array.isArray(commits) || commits.length === 0) {
        return {
            repository,
            overallSummary: "No commits were found to summarize.",
            keyThemes: [],
            commits: []
        };
    }

    const ai = createGeminiClient();
    const model = process.env.GEMINI_MODEL || DEFAULT_MODEL;
    const promptPayload = {
        repository,
        commits: prepareCommitsForPrompt(commits)
    };

    const interaction = await ai.interactions.create({
        model,
        system_instruction:
            "You are a senior software engineer reviewing GitHub repository activity. " +
            "Given structured repository metadata, commit history, changed files ([filename, status, additions, deletions]), " +
            "and cleaned diffs, produce a clear, accurate overall summary of the changes and a concise description for each commit. " +
            "Base your descriptions strictly on the provided commit messages, file changes, and diffs. " +
            "Ensure every commit hash in the input appears in your commits array.",
        input: JSON.stringify(promptPayload),
        generation_config: {
            temperature: 0.2
        },
        response_format: {
            type: "text",
            mime_type: "application/json",
            schema: SUMMARY_RESPONSE_SCHEMA
        }
    });

    const rawText = interaction.output_text;
    if (!rawText) {
        throw new Error("Gemini API returned an empty response.");
    }

    let parsed;
    try {
        parsed = JSON.parse(rawText);
    } catch (err) {
        throw new Error(`Failed to parse structured JSON from Gemini response: ${err.message}`);
    }

    const llmByHash = new Map(
        (parsed.commits || []).map((entry) => [entry.hash, entry])
    );

    const enrichedCommits = commits.map((commit) => {
        const llmEntry = llmByHash.get(commit.h);
        const baseCommit = {
            h: commit.h,
            d: commit.d,
            a: commit.a,
            m: commit.m,
            f: commit.f,
            llmDescription: llmEntry
                ? {
                      title: llmEntry.title,
                      description: llmEntry.description,
                      impact: llmEntry.impact
                  }
                : null
        };

        if (includeDiff) {
            baseCommit.diff = commit.diff;
        }
        return baseCommit;
    });

    return {
        repository,
        model,
        overallSummary: parsed.overallSummary || "",
        keyThemes: Array.isArray(parsed.keyThemes) ? parsed.keyThemes : [],
        commits: enrichedCommits
    };
}
