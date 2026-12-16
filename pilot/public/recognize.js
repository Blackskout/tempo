async function encodeShot(file){
  if(!['image/jpeg','image/webp','image/png'].includes(file.type)||file.size>10*1024*1024)throw Error('Нужны PNG, JPG или WebP до 10 МБ')
  const bitmap=await createImageBitmap(file).catch(()=>{throw Error('Не удалось открыть снимок')})
  try{
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d')
    let scale=Math.min(1,2800/Math.max(bitmap.width,bitmap.height))
    for(let n=0;n<6;n++){
      canvas.width=Math.max(1,Math.round(bitmap.width*scale))
      canvas.height=Math.max(1,Math.round(bitmap.height*scale))
      ctx.fillStyle='#fff'
      ctx.fillRect(0,0,canvas.width,canvas.height)
      ctx.drawImage(bitmap,0,0,canvas.width,canvas.height)
      const data=canvas.toDataURL('image/jpeg',.91)
      if(data.startsWith('data:image/jpeg;')&&data.length<=920000)return data
      scale*=.8
    }
    throw Error('Снимок слишком большой')
  }finally{bitmap.close()}
}
function extract(text){
 const labels=['калори[ияй]|ккал','бел(?:ки|ок|ков|к)','жир[ыаов]*','углев(?:оды|одов|од[.]?)?']
 const lines=text.toLowerCase().replace(/(\d)[,](\d)/g,'$1.$2').split('\n').map(l=>l.trim()).filter(Boolean)
 const nums=l=>(l.replace(/\d+\s*%/g,'').match(/\d+(?:\.\d+)?/g)||[]).map(Number)
 const data=[null,null,null,null]
 for(let j=0;j<lines.length;j++){
  const l=lines[j],fields=labels.map((label,i)=>({i,at:l.search(new RegExp(label))})).filter(f=>f.at>=0).sort((a,b)=>a.at-b.at)
  if(!fields.length)continue
  let values=nums(l)
  if(!values.length&&fields.length>1){
   values=nums(lines[j+1]||'')
   if(values.length!==fields.length)values=nums(lines[j-1]||'')
  }
  if(values.length!==fields.length)continue
  fields.forEach(({i},k)=>{if(data[i]===null&&values[k]<=(i?1200:12000))data[i]=values[k]})
 }
 return data
}
let engine
async function recognize(img){
 engine??=Tesseract.createWorker('rus',1,{workerPath:'/ocr/worker.min.js',corePath:'/core',langPath:'/lang',workerBlobURL:false})
 try{
  const worker=await engine
  const {data}=await worker.recognize(img)
  return extract(data.text)
 }catch(e){engine=null;throw e}
}
