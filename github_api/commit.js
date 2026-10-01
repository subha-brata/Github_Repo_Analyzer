const getCommitList = async (repo)=>{
     const commitList = await fetch(repo.commitUrl.split("{")[0]);
     return commitList.json();
}

const getCommitListByDate = async(repo, date)=>{
     const commitList = await fetch(repo.commitUrl.split("{")[0]);
     
     return commitList.json();
}


export { 
    getCommitList,
    getCommitListByDate
}