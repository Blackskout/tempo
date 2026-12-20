'use strict'
// Isolated local HTTP server for automated tests only, never wired into app.cjs.
const {DatabaseSync}=require('node:sqlite')
const express=require('express')
const {once}=require('node:events')
const {accounts}=require('./accounts.cjs')
async function fixture(){
  const db=new DatabaseSync(':memory:')
  const store=require('./store.cjs').init(db)
  db.exec(`INSERT INTO users(name) VALUES('Костя');
    CREATE TABLE identities(uid INTEGER,provider TEXT,subject TEXT,PRIMARY KEY(uid,provider),UNIQUE(provider,subject));
    INSERT INTO identities VALUES(1,'yandex','101')`)
  const app=express(),server=app.listen(0,'127.0.0.1')
  await once(server,'listening')
  const base='http://127.0.0.1:'+server.address().port
  const yandex={subject:'101',
    authorize({state,redirect}){return redirect+'?'+new URLSearchParams({state,code:this.subject})},
    async exchange({code}){return code}
  }
  app.use(express.static(__dirname+'/public'))
  accounts(app,{db,store,local:base,origin:()=>base,customerURL:()=>base,cookie:'tempo',services:{base,yandexOnly:true,yandex}})
  require('./routes.cjs').routes(app,{db,store})
  app.use((err,req,res,next)=>res.status(err.codeStatus||500).json({error:err.message,code:err.failureCode}))
  return {base,db,yandex,close(){server.close();db.close()}}
}
module.exports={fixture}
