import { GoogleGenAI } from "@google/genai";
import { createHash } from "node:crypto";

const DEFAULT_MODEL = process.env.GEMINI_MODEL || "gemini-4-hydrogen";
const PLACEHOLDER_KEYS = new Set(["", "your_gemini_api_key_here", "dummy", "changeme"]);

// Tuning knobs (override via env if needed)
const MAX_DIFF_CHARS_PER_COMMIT = 6000;
const BATCH_DIFF_BUDGET = Number(process.env.SUMMARY_BATCH_DIFF_BUDGET) || 24000; // total diff chars per request
const BATCH_SIZE = Number(process.env.SUMMARY_BATCH_SIZE) || 8;                   // commits per request
const CONCURRENCY = Number(process.env.SUMMARY_CONCURRENCY) || 4;                 // parallel requests
const REQUEST_TIMEOUT_MS = Number(process.env.SUMMARY_TIMEOUT_MS) || 45000;
const MAX_ATTEMPTS = 3;
const CACHE_MAX_ENTRIES = 100;

const SYSTEM_INSTRUCTION =
    "You are a senior software engineer reviewing GitHub repository activity. " +
    "Given structured repository metadata, commit history, changed files ([filename, status, additions, deletions]), " +
    "and cleaned diffs, produce a clear, accurate overall summary of the changes and a concise description for each commit. " +
    "Base your descriptions strictly on the provided commit messages, file changes, and diffs. " +
    "Ensure every commit hash in the input appears in your commits array.";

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

// ---------------------------------------------------------------------------
// Client (created once, reused)
// ---------------------------------------------------------------------------

let cachedClient = null;
let cachedKey = null;

/**
 * Validates GEMINI_API_KEY and creates (or reuses) a GoogleGenAI client instance.
 */
export function createGeminiClient() {
    const apiKey = (process.env.GEMINI_API_KEY || "").trim();
    if (!apiKey || PLACEHOLDER_KEYS.has(apiKey.toLowerCase())) {
        throw new Error(
            "GEMINI_API_KEY is not configured. Please set a valid Gemini API key in your .env file."
        );
    }
    if (!cachedClient || cachedKey !== apiKey) {
        cachedClient = new GoogleGenAI({ apiKey });
        cachedKey = apiKey;
    }
    return cachedClient;
}

// ---------------------------------------------------------------------------
// Small in-memory cache so repeated requests for the same commits are instant
// ---------------------------------------------------------------------------

const resultCache = new Map();

function cacheGet(key) {
    if (!resultCache.has(key)) return undefined;
    const value = resultCache.get(key);
    // refresh recency
    resultCache.delete(key);
    resultCache.set(key, value);
    return value;
}

function cacheSet(key, value) {
    resultCache.set(key, value);
    if (resultCache.size > CACHE_MAX_ENTRIES) {
        resultCache.delete(resultCache.keys().next().value);
    }
}

function hashKey(...parts) {
    return createHash("sha1").update(parts.join("\u0000")).digest("hex");
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function withTimeout(promise, ms, label) {
    let timer;
    const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function isRetryable(err) {
    const status = err?.status ?? err?.code ?? err?.response?.status;
    if (status === 429 || (typeof status === "number" && status >= 500)) return true;
    const msg = String(err?.message || "").toLowerCase();
    return (
        msg.includes("timed out") ||
        msg.includes("econnreset") ||
        msg.includes("etimedout") ||
        msg.includes("fetch failed") ||
        msg.includes("overloaded") ||
        msg.includes("failed to parse") ||
        msg.includes("empty response")
    );
}

async function withRetry(fn, attempts = MAX_ATTEMPTS) {
    let lastErr;
    for (let i = 0; i < attempts; i++) {
        try {
            return await fn();
        } catch (err) {
            lastErr = err;
            if (i === attempts - 1 || !isRetryable(err)) break;
            const delayMs = 500 * 2 ** i + Math.random() * 250;
            console.warn(
                `[llm] Request failed (${err.message}); retrying (${i + 1}/${attempts - 1}) in ${Math.round(delayMs)}ms...`
            );
            await sleep(delayMs);
        }
    }
    throw lastErr;
}

/** Runs async tasks with a concurrency limit, preserving result order. */
async function mapWithConcurrency(items, limit, worker) {
    const results = new Array(items.length);
    let next = 0;
    const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
        while (true) {
            const index = next++;
            if (index >= items.length) return;
            results[index] = await worker(items[index], index);
        }
    });
    await Promise.all(runners);
    return results;
}

function chunk(array, size) {
    const out = [];
    for (let i = 0; i < array.length; i += size) out.push(array.slice(i, i + size));
    return out;
}

/**
 * Builds a compact diff string within `budget` characters. Truncates per file chunk
 * so every changed file gets some coverage instead of the first file eating the budget.
 */
function buildDiff(diffParts, budget) {
    if (!Array.isArray(diffParts) || diffParts.length === 0 || budget <= 0) return "";
    const perPart = Math.max(200, Math.floor(budget / diffParts.length));
    let out = "";
    for (const part of diffParts) {
        if (typeof part !== "string" || !part) continue;
        const piece = part.length > perPart ? `${part.slice(0, perPart)}\n...[truncated]` : part;
        if (out.length + piece.length + 5 > budget) {
            out += "\n---\n...[diff truncated]";
            break;
        }
        out += out ? `\n---\n${piece}` : piece;
    }
    return out;
}

function prepareCommitsForPrompt(commits) {
    const perCommitBudget = Math.min(
        MAX_DIFF_CHARS_PER_COMMIT,
        Math.floor(BATCH_DIFF_BUDGET / Math.max(commits.length, 1))
    );
    return commits.map((commit) => ({
        h: commit.h,
        d: commit.d,
        a: commit.a,
        m: commit.m,
        f: commit.f,
        diff: buildDiff(commit.diff, perCommitBudget)
    }));
}

// ---------------------------------------------------------------------------
// Gemini calls
// ---------------------------------------------------------------------------

async function summarizeBatch(ai, model, repository, batchCommits, batchIndex, totalBatches) {
    const promptPayload = JSON.stringify({
        repository,
        commits: prepareCommitsForPrompt(batchCommits)
    });

    const cacheKey = hashKey(model, SYSTEM_INSTRUCTION, promptPayload);
    const cached = cacheGet(cacheKey);
    if (cached) {
        console.log(
            `[llm] Batch ${batchIndex + 1}/${totalBatches}: cache hit (${batchCommits.length} commits)`
        );
        return cached;
    }

    const payloadKb = (Buffer.byteLength(promptPayload, "utf8") / 1024).toFixed(1);
    const batchStart = Date.now();
    console.log(
        `[llm] Batch ${batchIndex + 1}/${totalBatches}: sending ${batchCommits.length} commits (${payloadKb} KB) to ${model}...`
    );

    const parsed = await withRetry(async () => {
        const interaction = await withTimeout(
            ai.interactions.create({
                model,
                system_instruction: SYSTEM_INSTRUCTION,
                input: promptPayload,
                generation_config: { temperature: 0.2 },
                response_format: {
                    type: "text",
                    mime_type: "application/json",
                    schema: SUMMARY_RESPONSE_SCHEMA
                }
            }),
            REQUEST_TIMEOUT_MS,
            "Gemini request"
        );

        const rawText = interaction.output_text;
        if (!rawText) throw new Error("Gemini API returned an empty response.");

        try {
            return JSON.parse(rawText);
        } catch (err) {
            throw new Error(`Failed to parse structured JSON from Gemini response: ${err.message}`);
        }
    });

    console.log(
        `[llm] Batch ${batchIndex + 1}/${totalBatches}: received ${parsed.commits?.length || 0} commit summaries in ${((Date.now() - batchStart) / 1000).toFixed(1)}s`
    );

    cacheSet(cacheKey, parsed);
    return parsed;
}

/** Merges several batch summaries into one overall summary (cheap text-only call). */
async function mergeOverallSummaries(ai, model, batchResults) {
    console.log(`[llm] Merging ${batchResults.length} batch summaries into overall summary...`);
    const fallback = batchResults.map((r) => r.overallSummary).filter(Boolean).join(" ");
    try {
        const input = JSON.stringify(
            batchResults.map((r) => ({ summary: r.overallSummary, themes: r.keyThemes }))
        );
        const interaction = await withRetry(() =>
            withTimeout(
                ai.interactions.create({
                    model,
                    system_instruction:
                        "Combine these partial summaries of consecutive commit batches into ONE concise overall " +
                        "summary (3-5 sentences) of what changed in the repository. Output plain text only.",
                    input,
                    generation_config: { temperature: 0.2 }
                }),
                REQUEST_TIMEOUT_MS,
                "Gemini merge request"
            )
        );
        return interaction.output_text?.trim() || fallback;
    } catch {
        return fallback; // never fail the whole job over the merge step
    }
}

function dedupeThemes(themes) {
    const seen = new Set();
    const out = [];
    for (const theme of themes) {
        if (typeof theme !== "string") continue;
        const key = theme.trim().toLowerCase();
        if (key && !seen.has(key)) {
            seen.add(key);
            out.push(theme.trim());
        }
    }
    return out;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Summarizes repository commits and overall changes using the Gemini Interactions API.
 * Large commit lists are split into batches that run in parallel.
 *
 * @param {object} params
 * @param {object} params.repository - Repository metadata (name, defaultBranch, languages, folderStructure).
 * @param {Array<object>} params.commits - Structured commits from formatCommitList.
 * @param {object} [params.options]
 * @param {boolean} [params.options.includeDiff=false] - Whether to include raw diffs in returned commit entries.
 * @param {(p: {completed: number, total: number}) => void} [params.options.onProgress] - Called as each batch finishes.
 * @returns {Promise<object>} Structured summary with overallSummary, keyThemes, and annotated commits.
 */
export async function summarizeRepoChanges({ repository, commits, options = {} }) {
    const { includeDiff = false, onProgress } = options;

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

    const startedAt = Date.now();
    const batches = chunk(commits, BATCH_SIZE);
    let completed = 0;

    console.log(
        `[llm] Summarizing ${commits.length} commits for ${repository?.name || "repository"} in ${batches.length} batch(es) (model: ${model}, concurrency: ${CONCURRENCY})`
    );

    const batchResults = await mapWithConcurrency(batches, CONCURRENCY, async (batch, batchIndex) => {
        const result = await summarizeBatch(ai, model, repository, batch, batchIndex, batches.length);
        completed += 1;
        if (typeof onProgress === "function") {
            try {
                onProgress({ completed, total: batches.length });
            } catch {
                /* progress callbacks must never break the job */
            }
        }
        return result;
    });

    const llmByHash = new Map();
    for (const result of batchResults) {
        for (const entry of result.commits || []) llmByHash.set(entry.hash, entry);
    }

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
        if (includeDiff) baseCommit.diff = commit.diff;
        return baseCommit;
    });

    const overallSummary =
        batchResults.length === 1
            ? batchResults[0].overallSummary || ""
            : await mergeOverallSummaries(ai, model, batchResults);

    console.log(
        `[llm] Summarization finished for ${repository?.name || "repository"} in ${((Date.now() - startedAt) / 1000).toFixed(1)}s`
    );

    return {
        repository,
        model,
        overallSummary,
        keyThemes: dedupeThemes(batchResults.flatMap((r) => (Array.isArray(r.keyThemes) ? r.keyThemes : []))),
        commits: enrichedCommits
    };
}