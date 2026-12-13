import { githubFetch } from "./client.js";

const AUTH_USER_URL = "https://api.github.com/user";
const AUTH_USER_REPOS_URL = "https://api.github.com/user/repos?per_page=100";

class User {
    constructor(id, login, name, url, repos_url, html_url) {
        this.id = id;
        this.login = login;
        this.name = name;
        this.url = url;
        this.repos_url = repos_url;
        this.html_url = html_url;
    }
}

let userObject = null;

const validateUrl = (url) => {
    return typeof url === "string" && url.startsWith("https://api.github.com");
};

const createNewUser = async (url = AUTH_USER_URL, { token } = {}) => {
    const userDetails = await githubFetch(url, { token });
    if (!userDetails || !userDetails.id) {
        throw new Error("User could not be fetched");
    }

    userObject = new User(
        userDetails.id,
        userDetails.login,
        userDetails.name || userDetails.login,
        userDetails.url,
        url === AUTH_USER_URL ? AUTH_USER_REPOS_URL : userDetails.repos_url,
        userDetails.html_url
    );

    setNewUserinDB(userObject);
    return userObject;
};

const setNewUserinDB = (user) => {
    console.log("setNewUserinDB", user.id, user.login);
};

const getUserFromDB = async (id) => {
    // get the user id from db
    // if not present create new user
    // and store it into db
    return null;
};

const getRepoList = async (user = userObject, { token } = {}) => {
    if (!user?.repos_url) {
        throw new Error("User repositories URL is unavailable");
    }

    const repoList = await githubFetch(user.repos_url, { token });
    if (!Array.isArray(repoList) || repoList.length === 0) {
        throw new Error("Repo List is Empty");
    }

    return repoList.map((repo) => ({
        id: repo.id,
        name: repo.name,
        fullName: repo.full_name,
        description: repo.description,
        language: repo.language,
        updatedAt: repo.updated_at || repo.pushed_at,
        private: repo.private,
        repoUrl: repo.url,
        languages: repo.languages_url,
        commits: repo.commits_url.split("{")[0],
        issues: repo.issues_url.split("{")[0],
        pullRequests: repo.pulls_url.split("{")[0],
        defaultBranch: repo.default_branch,
        branches: repo.branches_url.split("{")[0],
        tree: repo.trees_url.split("{")[0]
    }));
};

export {
    AUTH_USER_URL,
    createNewUser,
    getUserFromDB,
    validateUrl,
    getRepoList
};
