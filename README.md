# GitHub Repo Summarizer

Turns raw GitHub commit history and diffs into structured, human-readable summaries using the Google Gemini API.

Give it a repository's metadata and a list of commits, and it returns:

- an **overall summary** of what changed and how it affects the repo
- a list of **key themes** across the commits
- a **title, description, and impact label** (`feature`, `fix`, `refactor`, `docs`, `chore`, `test`, `other`) for every commit

## Features

- **Structured output**: Gemini responses are constrained to a JSON schema, so results are predictable and easy to render.
- **Parallel batch processing**: large commit lists are split into batches and summarized concurrently, then merged into one overall summary.
- **Diff budgeting**: diffs are trimmed per file within a size budget, so one huge file can't crowd out the rest.
- **Resilient**: request timeouts, exponential-backoff retries (rate limits, server errors, malformed JSON), and a fallback if the merge step fails.
- **Fast on repeat**: the API client is reused, and results are cached in memory by input.
- **Progress reporting**: an optional callback fires as each batch completes, so a UI can show live status.

## Tech Stack

- Node.js (ES modules)
- [`@google/genai`](https://www.npmjs.com/package/@google/genai) (Gemini Interactions API)
- GitHub commit data (via your own fetching layer)

## Getting Started

### 1. Install

```bash
npm install @google/genai
```

Make sure your `package.json` has `"type": "module"`.

### 2. Configure environment

Create a `.env` file:

```env
GEMINI_API_KEY=your_real_gemini_api_key
GEMINI_MODEL=gemini-4-hydrogen
```

### 3. Use it

```js
import { summarizeRepoChanges } from "./geminiSummarizer.js";

const result = await summarizeRepoChanges({
  repository: {
    name: "my-repo",
    defaultBranch: "main",
    languages: ["JavaScript"],
    folderStructure: ["src/", "tests/"],
  },
  commits, // output of formatCommitList
  options: {
    includeDiff: false,
    onProgress: ({ completed, total }) =>
      console.log(`Batch ${completed}/${total} done`),
  },
});

console.log(result.overallSummary);
```

## Input Format

Each commit is expected in this compact shape:

| Field  | Description                                              |
| ------ | -------------------------------------------------------- |
| `h`    | 7-character commit hash                                  |
| `d`    | Commit date                                              |
| `a`    | Author                                                   |
| `m`    | Commit message                                           |
| `f`    | Changed files: `[filename, status, additions, deletions]` |
| `diff` | Array of cleaned diff chunks (one per file)              |

## Output Format

```json
{
  "repository": { "...": "..." },
  "model": "gemini-4-hydrogen",
  "overallSummary": "High-level summary of the changes...",
  "keyThemes": ["authentication", "API refactor"],
  "commits": [
    {
      "h": "a1b2c3d",
      "d": "...",
      "a": "...",
      "m": "...",
      "f": [],
      "llmDescription": {
        "title": "Add token refresh endpoint",
        "description": "Adds ...",
        "impact": "feature"
      }
    }
  ]
}
```

If there are no commits, it returns an empty summary instead of calling the API.

## Configuration

| Variable                     | Default             | Purpose                                  |
| ---------------------------- | ------------------- | ---------------------------------------- |
| `GEMINI_API_KEY`             | (required)          | Your Gemini API key                      |
| `GEMINI_MODEL`               | `gemini-4-hydrogen` | Model used for summarization             |
| `SUMMARY_BATCH_SIZE`         | `8`                 | Commits per request                      |
| `SUMMARY_CONCURRENCY`        | `4`                 | Parallel requests                        |
| `SUMMARY_BATCH_DIFF_BUDGET`  | `24000`             | Max diff characters per request          |
| `SUMMARY_TIMEOUT_MS`         | `45000`             | Per-request timeout                      |

Tip: a faster, lighter Gemini model via `GEMINI_MODEL` is the biggest speed lever.

## How It Works

1. Validates the API key and reuses a single Gemini client.
2. Splits commits into batches and trims diffs to fit each batch's budget.
3. Sends batches in parallel with timeouts and retries, requesting schema-constrained JSON.
4. Merges per-batch results: dedupes themes, maps summaries back to commits by hash, and generates one combined overall summary.

## Limitations(future scope)

- The cache is in-memory only and resets when the process restarts.
- Very large diffs are truncated, so summaries of huge commits are based on partial context.
- Summaries are AI-generated from commit messages and diffs; review them before relying on them.
