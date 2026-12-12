import { GoogleGenAI } from "@google/genai";

const DEFAULT_MODEL = process.env.GEMINI_MODEL || "gemini-4-hydrogen";
const DEFAULT_THINKING_LEVEL = process.env.GEMINI_THINKING_LEVEL || "low";
const PLACEHOLDER_KEYS = new Set(["", "your_gemini_api_key_here", "dummy", "changeme"]);
const MAX_DIFF_CHARS_PER_COMMIT = 3000;
const MAX_TOTAL_DIFF_CHARS = 24000;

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

function prepareCommitsForPrompt(commits) {
    let remainingBudget = MAX_TOTAL_DIFF_CHARS;

    return commits.map((commit) => {
        const joinedDiff = Array.isArray(commit.diff) ? commit.diff.join("\n---\n") : "";
        const allowed = Math.min(MAX_DIFF_CHARS_PER_COMMIT, Math.max(remainingBudget, 0));
        const truncatedDiff =
            allowed === 0
                ? ""
                : joinedDiff.length > allowed
                  ? `${joinedDiff.slice(0, allowed)}\n...[diff truncated]`
                  : joinedDiff;

        remainingBudget = Math.max(0, remainingBudget - truncatedDiff.length);

        return {
            h: commit.h,
            d: commit.d,
            a: commit.a,
            m: commit.m,
            f: commit.f,
            ...(truncatedDiff ? { diff: truncatedDiff } : {})
        };
    });
}

function formatElapsed(ms) {
    return `${(ms / 1000).toFixed(1)}s`;
}

function writeTerminalStatus(message) {
    if (process.stdout.isTTY) {
        process.stdout.write(`\r\x1b[K${message}`);
    } else {
        console.log(message);
    }
}

function finishTerminalStatus(message) {
    if (process.stdout.isTTY) {
        process.stdout.write(`\r\x1b[K${message}\n`);
    } else {
        console.log(message);
    }
}

/**
 * Summarizes repository commits and overall changes using the Gemini Interactions API (streaming).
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
    const thinkingLevel = process.env.GEMINI_THINKING_LEVEL || DEFAULT_THINKING_LEVEL;

    const compactRepo = {
        name: repository.name,
        defaultBranch: repository.defaultBranch,
        languages: repository.languages,
        folderStructure: repository.folderStructure
    };

    const promptInput = JSON.stringify({
        repository: compactRepo,
        commits: prepareCommitsForPrompt(commits)
    });

    const payloadKb = (Buffer.byteLength(promptInput, "utf8") / 1024).toFixed(1);
    const startTime = Date.now();
    console.log(
        `[summary] Analyzing ${commits.length} commits (${payloadKb} KB) with ${model} (thinking: ${thinkingLevel})...`
    );

    let phase = "Waiting for model";
    let charsReceived = 0;
    let totalUsage = null;
    let rawText = "";

    const ticker = process.stdout.isTTY
        ? setInterval(() => {
              const suffix = charsReceived > 0 ? ` | ${charsReceived} chars` : "";
              writeTerminalStatus(`[summary] ${phase}... ${formatElapsed(Date.now() - startTime)}${suffix}`);
          }, 250)
        : null;

    try {
        const stream = await ai.interactions.create({
            model,
            stream: true,
            system_instruction:
                "You are a senior software engineer reviewing GitHub repository activity. " +
                "Given structured repository metadata, commit history, changed files ([filename, status, additions, deletions]), " +
                "and cleaned diffs, produce a clear, accurate overall summary of the changes and a concise description for each commit. " +
                "Base your descriptions strictly on the provided commit messages, file changes, and diffs. " +
                "Ensure every commit hash in the input appears in your commits array.",
            input: promptInput,
            generation_config: {
                temperature: 0.2,
                thinking_level: thinkingLevel
            },
            response_format: {
                type: "text",
                mime_type: "application/json",
                schema: SUMMARY_RESPONSE_SCHEMA
            }
        });

        for await (const event of stream) {
            if (event.metadata?.total_usage) {
                totalUsage = event.metadata.total_usage;
            }

            if (event.event_type === "step.delta") {
                if (event.delta?.type === "thought_summary") {
                    phase = "Thinking";
                } else if (event.delta?.type === "text" && event.delta.text) {
                    if (charsReceived === 0) {
                        phase = "Streaming response";
                        if (!process.stdout.isTTY) {
                            console.log(`[summary] Streaming response (${formatElapsed(Date.now() - startTime)})...`);
                        }
                    }
                    rawText += event.delta.text;
                    charsReceived = rawText.length;
                }
            } else if (event.event_type === "interaction.completed") {
                if (!rawText && event.interaction?.output_text) {
                    rawText = event.interaction.output_text;
                    charsReceived = rawText.length;
                }
                if (event.interaction?.usage) {
                    totalUsage = event.interaction.usage;
                }
            } else if (event.event_type === "error") {
                throw new Error(event.error?.message || "Gemini streaming error");
            }
        }
    } finally {
        if (ticker) clearInterval(ticker);
    }

    const elapsed = formatElapsed(Date.now() - startTime);
    const usageNote = totalUsage?.total_tokens ? ` | ${totalUsage.total_tokens} tokens` : "";
    finishTerminalStatus(`[summary] Completed in ${elapsed} (${charsReceived} chars${usageNote})`);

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
