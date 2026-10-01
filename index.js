import * as _user from "./github_api/user.js";
import * as _repo from "./github_api/repo.js";
import express from "express";

const app = express();
const URL = process.env.GITHUB_URL;
let user = null;
app.get ("/user", async (req, res) => {
    try{
        if(!_user.validateUrl(URL)) 
            throw new Error("Invalid URL");
        else{
            // const {id} = req.query.id || null;
            // user = await _user.getUserFromDB(id);
            // if(!user) {
            //     res.status(200).send(user);
            // } else {
                user = await _user.createNewUser(URL);
                const repoList = await _user.getRepoList();
                const repo = _repo.getRepobyId(repoList, repoList[0].id);
                await repo.loadAll();
                res.status(200).send(repo);
            // }
        }      
    }catch(e){
        res.status(400).send(e.message);
    }
})


app.listen(3000);