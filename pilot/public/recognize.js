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
 const labels=[/калори[ияй]|ккал/,/бел(?:ки|ок|ков|к)/,/жир[ыаов]*/,/углев(?:оды|одов|од[.]?)?/]
 const lines=text.toLowerCase().split('\n').map(l=>l.trim()).filter(Boolean)
 const skip=l=>/цель|цели|норм[аы]|оста(?:лось|ток)|лимит|рекоменд/.test(l)
 const values=[null,null,null,null],priority=[0,0,0,0]
 function numbers(line,fields){
   if(!line||skip(line))return []
   let s=line.replace(/\d+(?:[.,]\d+)?\s*%/g,'')
   // Grouping thousands is unambiguous only for a single calorie label.
   if(fields.length===1&&fields[0].i===0){
    s=s.replace(/\b(\d{1,2})[ \u00a0\u202f.,](\d{3})\b/g,'$1$2')
   }
   s=s.replace(/(\d)\s*\/\s*\d+(?:[.,]\d+)?/g,'$1')
   return (s.match(/\d+(?:[.,]\d+)?/g)||[]).map(v=>Number(v.replace(',','.')))
 }
 for(let j=0;j<lines.length;j++){
  const line=lines[j]
  if(skip(line))continue
  const fields=labels.map((re,i)=>({i,at:line.search(re)})).filter(f=>f.at>=0).sort((a,b)=>a.at-b.at)
  if(!fields.length)continue
  let nums=numbers(line,fields)
  if(!nums.length&&fields.length>1){
   nums=numbers(lines[j+1],fields)
   if(nums.length!==fields.length)nums=numbers(lines[j-1],fields)
  }
  if(nums.length!==fields.length)continue
  const rank=/съедено|потреблено|итого|всего/.test(line)?2:1
  fields.forEach(({i},k)=>{
   if(rank>priority[i]&&nums[k]<=(i?1200:12000)){
    values[i]=nums[k]
    priority[i]=rank
   }
  })
 }
 return values
}
let engine
async function recognize(img){
 // An existing attachment is a private path. Read it with this page's cookies.
 if(img.startsWith('/image/')){
  const res=await fetch(img,{signal:AbortSignal.timeout(20000)})
  if(!res.ok)throw Error('Не удалось открыть сохранённый снимок. Проверь связь и войди заново.')
  img=await res.blob()
 }
 engine??=Tesseract.createWorker('rus',1,{workerPath:'/ocr/worker.min.js',corePath:'/core',langPath:'/lang',workerBlobURL:false})
 try{
  const worker=await engine
  const {data}=await worker.recognize(img)
  return extract(data.text)
 }catch(e){engine=null;throw Error('Не удалось распознать снимок. Введи КБЖУ вручную.')}
}
