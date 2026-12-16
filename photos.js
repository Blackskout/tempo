const maxShots=4
const savedShots=r=>r?.images??(r?.image?[r.image]:[])
const shots=p=>p.imageDraft??savedShots(p.report)
let importing=false,album=[],slide=0
function thumbnails(images,edit){
  return '<div class="shots">'+images.map((url,i)=>
    '<div><button type="button" class="thumb" onclick="showShot('+i+','+edit+')"><img alt="Открыть снимок '+(i+1)+'" src="'+esc(url)+'"><b>'+(i+1)+'</b></button>'+
    (edit?'<button class="remove" aria-label="Убрать снимок '+(i+1)+'" onclick="removePic('+i+')">'+I('x')+'</button>':'')+'</div>').join('')+'</div>'
}
function showShot(i,editing){
  album=editing?shots(a()):savedShots(a().report)
  const modal=$('#viewer')
  if(!modal.open)modal.showModal()
  moveShot(i)
}
function moveShot(i){
  slide=(i+album.length)%album.length
  const viewer=$('#viewer'),img=viewer.querySelector('img')
  img.src=album[slide]
  img.classList.remove('zoom')
  viewer.querySelector('b').textContent=(slide+1)+' из '+album.length
  viewer.querySelectorAll('.arrow').forEach(el=>el.disabled=album.length===1)
  viewer.querySelector('div').scrollTop=0
}
$('#viewer').onkeydown=e=>{
  if(['ArrowRight','ArrowLeft'].includes(e.key)){e.preventDefault();moveShot(slide+(e.key==='ArrowRight'?1:-1))}
}
$('#viewer').onclose=()=>{album=[];$('#viewer img').removeAttribute('src')}
function attachment(p){
  const images=shots(p)
  return '<div id="attachments"><div class="spread"><h3>Скриншоты питания</h3><span class="num">'+images.length+' из '+maxShots+'</span></div><div id="preview">'+thumbnails(images,true)+'</div>'+
    (images.length<maxShots?'<label class="secondary picker" for="attach">'+I('image')+(importing?'Подготовка…':images.length?'Добавить ещё':'Выбрать снимки')+'</label><input id="attach" hidden multiple type="file" accept="image/png,image/jpeg,image/webp" onchange="attachFile(this)">':'')+
    '<p role="status" id="photoHint">До 4 снимков · до 10 МБ каждый</p></div>'
}
function redrawShots(){
  if(!$('#attachments'))return
  $('#attachments').outerHTML=attachment(a())
  $('#a form button').disabled=importing
}
function removePic(i){
  if(importing)return
  a().imageDraft=shots(a()).filter((_,j)=>j!==i)
  redrawShots()
}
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
async function attachFile(el){
  const files=Array.from(el.files),idx=who
  if(!files.length||importing)return
  el.value=''
  if(files.length+shots(a()).length>maxShots){
    $('#photoHint').textContent='Можно добавить ещё '+(maxShots-shots(a()).length)+'. Выбери меньше файлов.'
    return
  }
  importing=true
  redrawShots()
  let error=''
  try{
    const added=[]
    for(const f of files)added.push(await encodeShot(f))
    db[idx].imageDraft=[...shots(db[idx]),...added]
  }catch(e){error=e.message+'. Выбранные файлы не добавлены.'}
  finally{
    importing=false
    redrawShots()
    if(error&&$('#photoHint'))$('#photoHint').textContent=error
  }
}
function diary(r){
  const images=savedShots(r)
  return images.length?'<details style="margin-top:12px"><summary class="green">Дневник питания · '+images.length+' фото</summary>'+thumbnails(images,false)+'</details>':''
}
