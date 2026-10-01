class User{
   constructor(id, name, url, repos_url){
       this.id = id;
       this.name = name;
       this.url = url;
       this.repos_url = repos_url;
   }  
} 

var userObject = null;

const validateUrl = (url)=>{
    return url.startsWith("https://api.github.com");
}

//user realted
const createNewUser = async (url) =>{
    try{
        const response = await fetch(url);
        const userDetails = await response.json();
        userObject = new User(userDetails.id, userDetails.name, userDetails.url, userDetails.repos_url);
        console.log(`New User created. id: ${userObject.id} name: ${userObject.name}`);
        setNewUserinDB(userObject);
        return userObject;
    }catch(e){
        return e;
    }
}

const setNewUserinDB = (user)=>{
    console.log("setNewUserinDB");
}

const getUserFromDB = async (id)=>{
    // get the user id from db
    // if not present create new user
    // and store it into db
    return null; 
}

//repo Details
const getRepoList = async ()=>{
    try{
        const response = await fetch(userObject.repos_url);
        const repoList = await response.json();
        const formattedRepoList = repoList.map(repo => ({
            id: repo.id,
            name: repo.name,
            repoUrl: repo.url,
            languages: repo.languages_url,
            commits: repo.commits_url.split("{")[0],
            issues: repo.issues_url.split("{")[0],
            pullRequests: repo.pulls_url.split("{")[0],
            defaultBranch: repo.default_branch,
            branches: repo.branches_url.split("{")[0],
            tree: repo.trees_url.split("{")[0]
        }));
        return formattedRepoList;
    }catch(e){
        return e;
    }
}

export {
    createNewUser,
    getUserFromDB,
    validateUrl,
    getRepoList
};