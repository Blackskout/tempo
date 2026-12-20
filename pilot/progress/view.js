const $=s=>document.querySelector(s)
if (!$('#lead').textContent.trim()) {
 for (const [id, markup] of Object.entries(renderReport())) document.getElementById(id).innerHTML=markup
}
let stage=0,filter=-1,selected=first[0]===stage ? first : group(stage)[0]
const icons=['M4 10l4 4 8-9','M10 5v5l3 2','M6 10h8','M10 5v6m0 4v.1','M10 9v6m0-10v.1']
const order=[0,1,2,3]
const nav=$('nav')
function draw(){
 $(".work").append($("#detail"))
 nav.innerHTML=order.map(i=>`<button aria-pressed="${stage===i}"><span class="summary"><span>${esc(stages[i])}</span><b>${ready(i)} / ${group(i).length}</b></span><span class="meter">${group(i).map(r=>`<span class="s${r[1]}"></span>`).join('')}</span></button>`).join('')
 ;[...nav.children].forEach((el,pos)=>el.onclick=()=>{const i=order[pos];stage=i;filter=-1;selected=group(i).find(r=>r[1])||group(i)[0];draw();nav.children[pos].focus({preventScroll:true})})
 $('#heading').textContent=stages[stage]
 const set=group(stage)
 $('#counter').textContent=stage===3?'Проверено '+ready(stage)+' из '+set.length:'Осталось '+(set.length-ready(stage))
 const filters=$('.filters')
 filters.replaceChildren()
 ;['Все',...labels].forEach((l,i)=>{
  const count=set.filter(r=>!i||r[1]===i-1).length
  if(!count)return
  const b=document.createElement('button')
  b.innerHTML=l+'<span>'+count+'</span>'
  b.setAttribute('aria-pressed',filter===i-1)
  b.onclick=()=>{filter=i-1;selected=set.find(r=>!i||r[1]===filter);draw();$('.filters [aria-pressed=true]').focus({preventScroll:true})}
  filters.append(b)
 })
 const rows=$('#rows')
 rows.replaceChildren()
 set.filter(r=>filter===-1||r[1]===filter).sort((a,b)=>(a[1]||9)-(b[1]||9)).forEach(r=>{
  const b=document.createElement('button'),status=r[1]
  b.className='row'
  b.setAttribute('aria-pressed',selected===r)
  b.setAttribute('aria-controls','detail')
  b.innerHTML=`<span class="mark s${status}"><svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[status]}"/></svg></span><span><b>${esc(r[2])}</b><span class="desc">${esc(r[3])}</span></span><span class="status s${status}">${labels[status]}</span><span class="arrow">›</span>`
  b.onclick=()=>{selected=r;for(const row of rows.children)row.setAttribute('aria-pressed',row===b);details(true)}
  rows.append(b)
 })
 details(false)
}
function details(scroll){
 const d=$('#detail')
 d.innerHTML=renderDetails(selected)
 if(scroll&&matchMedia('(max-width:770px)').matches){
  $('.row[aria-pressed=true]').after(d)
  d.focus({preventScroll:true})
  d.scrollIntoView({block:'nearest'})
 }
}
function layout(){
 $('.work').append($('#detail'))
 draw()
}
matchMedia('(max-width:770px)').addEventListener('change',layout)
$('#next').onclick=event=>{event.preventDefault();stage=first[0];filter=first[1];selected=first;layout();$('.work').scrollIntoView({block:'start'});details(true)}
draw()
$('#status-interactive').hidden=false
$('#status-fallback').hidden=true
document.querySelectorAll('.roadmap-group').forEach(section=>{section.open=false})
