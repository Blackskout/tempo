'use strict'
const fs=require('node:fs')
const path=require('node:path')
const {createMailer}=require('./mail.cjs')
const {createProvider}=require('./providers.cjs')
function build(config) {
  const services={}
  if(config.smtp)services.email=createMailer(config.smtp)
  if(config.base){
    const base=new URL(config.base)
    if(base.origin!==config.base||base.protocol!=='https:')throw Error('Нужен адрес HTTPS без пути')
    services.base=base.origin
  }
  for(const name of ['yandex','telegram']){
    if(!config[name])continue
    if(!services.base)throw Error('Сначала задай адрес HTTPS')
    services[name]=createProvider(name,config[name])
  }
  return services
}
function load(root){
  const file=path.join(root,'identity.json')
  if(!fs.existsSync(file))return {}
  const stat=fs.lstatSync(file)
  if(!stat.isFile()||stat.uid!==process.getuid()||(stat.mode&0o077)!==0)
    throw Error('Проверь владельца и ограничь доступ к identity.json до 600')
  try{return build(JSON.parse(fs.readFileSync(file,'utf8')))}
  catch{throw Error('Проверь параметры через setup-identity.command')}
}
if(require.main===module){
  try{build(JSON.parse(fs.readFileSync(0,'utf8')))}
  catch{console.error('Проверь формат настроек входа. Текущий файл не изменён.');process.exitCode=1}
}
module.exports={load,build}
