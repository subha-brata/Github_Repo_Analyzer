/**
 * Performs an authenticated GitHub API fetch when GITHUB_PAT (or an explicit token)
 * is configured and throws a descriptive error on non-OK HTTP responses.
 */
export async function githubFetch(url, options = {}) {
    const { token, headers: customHeaders, ...fetchOptions } = options;
    const headers = {
        Accept: "application/vnd.github+json",
        "User-Agent": "Repo-Summarizer",
        ...customHeaders
    };

    const pat = (token ?? process.env.GITHUB_PAT ?? "").trim();
    if (pat && !pat.toLowerCase().includes("your_")) {
        headers.Authorization = `Bearer ${pat}`;
    }

    const response = await fetch(url, { ...fetchOptions, headers });

    if (!response.ok) {
        let detail = "";
        try {
            const body = await response.json();
            if (body?.message) detail = ` - ${body.message}`;
        } catch {
            // Ignore non-JSON error bodies
        }
        throw new Error(`GitHub API request failed (${response.status}) for ${url}${detail}`);
    }

    return response.json();
}
