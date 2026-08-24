const $=s=>document.querySelector(s)
const grid=$('#grid'), tbody=$('#tbody'), searchEl=$('#search'), sortEl=$('#sort'), statsEl=$('#stats')
const dlg=$('#dlg'), form=$('#form'), previews=$('#previews')
const lb=$('#lightbox'), lbImg=$('#lbImg'), lbTop=$('#lbTop')
const cmpA=$('#cmpA'), cmpB=$('#cmpB'), cmpBox=$('#cmpBox')
const detail=$('#detail'), detailMain=$('#detailMain'), detailThumbs=$('#detailThumbs'), detailTitle=$('#detailTitle'), detailSub=$('#detailSub'), detailSpecs=$('#detailSpecs'), detailMeta=$('#detailMeta'), detailFolder=$('#detailFolder'), detailCounter=$('#detailCounter'), detailTimes=$('#detailTimes')
const trackTabsEl=$('#trackTabs')
const connectFileBtn=$('#connectFileBtn'), fileStatus=$('#fileStatus')
let data={tracks:[], activeId:null}
let dataFileHandle=null
let fileReady=false
let saveQueue=Promise.resolve()
const HANDLE_DB='ac_tracker_file_handle'
function requireFile(){
 if(dataFileHandle && fileReady) return true
 alert('Сначала подключите data.json и разрешите чтение и запись')
 return false
}
let editId=null, photoList=[]
let detailChartInst=null, detailIdx=0
function norm(c){ if(c.photos&&Array.isArray(c.photos)) return c; if(c.photo) return {...c, photos:[c.photo]}; return {...c, photos:[]}}
function getTrack(){ return data.tracks.find(t=>t.id===data.activeId) || data.tracks[0] }
function getCars(){ const t=getTrack(); return t? t.cars : [] }
function setFileStatus(text, connected=false){ if(fileStatus){ fileStatus.textContent=text; fileStatus.classList.toggle('connected', connected) } }
function applySource(source){
 if(!source.tracks || !source.tracks.length) throw new Error('В data.json нет треков')
 data={tracks:source.tracks.map(t=> ({...t, cars:(t.cars||[]).map(norm)})), activeId:source.activeId||source.tracks[0].id}
 if(!data.tracks.find(t=>t.id===data.activeId)) data.activeId=data.tracks[0].id
}
async function save(){
 if(!dataFileHandle || !fileReady){
  setFileStatus('Нет доступа на запись')
  alert('Сначала подключите data.json и разрешите чтение и запись')
  return false
 }
 if(!(await requestWriteAccess(dataFileHandle))){
  fileReady=false
  setFileStatus('Нет доступа на запись')
  alert('Браузер не разрешил запись в data.json')
  return false
 }
 saveQueue=saveQueue.then(async()=>{
  try{
   const writable=await dataFileHandle.createWritable()
   await writable.write(JSON.stringify(data,null,2))
   await writable.close()
   setFileStatus(`Сохранено: ${dataFileHandle.name}`, true)
   return true
  }catch(e){
   console.error('save err',e)
   fileReady=false
   setFileStatus('Ошибка сохранения')
   alert(`Не удалось сохранить data.json: ${e.message}`)
   return false
  }
 })
 return saveQueue
}
function handleDb(){
 return new Promise((resolve,reject)=>{
  const request=indexedDB.open(HANDLE_DB,1)
  request.onupgradeneeded=()=> request.result.createObjectStore('handles')
  request.onsuccess=()=>resolve(request.result)
  request.onerror=()=>reject(request.error)
 })
}
async function requestWriteAccess(handle){
 const current=await handle.queryPermission({mode:'readwrite'})
 if(current==='granted') return true
 const requested=await handle.requestPermission({mode:'readwrite'})
 return requested==='granted'
}
async function rememberHandle(handle){
 try{
  const db=await handleDb()
  await new Promise((resolve,reject)=>{
   const request=db.transaction('handles','readwrite').objectStore('handles').put(handle,'data')
   request.onsuccess=resolve
   request.onerror=()=>reject(request.error)
  })
 }catch(e){ console.warn('Не удалось запомнить подключенный файл',e) }
}
async function readHandle(handle){
 if(!(await requestWriteAccess(handle))) throw new Error('Доступ на чтение и запись не разрешен')
 const source=JSON.parse(await (await handle.getFile()).text())
 applySource(source)
 dataFileHandle=handle
 fileReady=true
 setFileStatus(`Подключен: ${handle.name}`, true)
}
connectFileBtn.onclick=async()=>{
 if(!window.showOpenFilePicker){ alert('Прямая запись в файл доступна в Chrome или Edge. Открой сайт через Live Server.'); return }
 try{
  let handle=null
  const db=await handleDb()
  handle=await new Promise((resolve,reject)=>{
   const request=db.transaction('handles','readonly').objectStore('handles').get('data')
   request.onsuccess=()=>resolve(request.result||null)
   request.onerror=()=>reject(request.error)
  })
  if(handle){
   try{ await readHandle(handle) }
   catch{ handle=null }
  }
  if(!handle){
   const [selected]=await window.showOpenFilePicker({
    multiple:false,
    types:[{description:'JSON data file',accept:{'application/json':['.json']}}]
   })
   await readHandle(selected)
   await rememberHandle(selected)
  }
  render()
 }catch(e){
  if(e.name!=='AbortError') alert(`Не удалось подключить data.json: ${e.message}`)
 }
}
async function restoreFileData(){
 if(!window.showOpenFilePicker || !window.indexedDB) return
 try{
  const db=await handleDb()
  const handle=await new Promise((resolve,reject)=>{
   const request=db.transaction('handles','readonly').objectStore('handles').get('data')
   request.onsuccess=()=>resolve(request.result||null)
   request.onerror=()=>reject(request.error)
  })
  if(!handle) return
  const permission=await handle.queryPermission({mode:'readwrite'})
  if(permission==='granted') await readHandle(handle)
  else setFileStatus('Нажмите «Подключить data.json» для выдачи доступа')
 }catch(e){
  console.warn('Не удалось восстановить подключение к data.json',e)
  setFileStatus('Подключите data.json заново')
 }
}
function parseTime(s){ if(!s) return null; s=s.trim().replace(',',''); let m=s.match(/^(\d+):(\d{1,2})\.(\d{1,3})$/); if(m) return (+m[1])*60000+(+m[2])*1000+(+m[3].padEnd(3,'0'))*1; m=s.match(/^(\d+):(\d{1,2})$/); if(m) return (+m[1])*60000+(+m[2])*1000; return null}
function fmtDiff(ms){ if(ms==null) return ''; if(ms===0) return 'лидер'; let s=Math.floor(ms/1000),mil=ms%1000,m=Math.floor(s/60),sec=s%60; return `+${m}:${String(sec).padStart(2,'0')}.${String(mil).padStart(3,'0')}` }
function pwr(hp,kg){ return hp&&kg ? Math.round(hp/kg*1000):null }
function kgph(hp,kg){ return hp&&kg ? (kg/hp).toFixed(2) : null }
function renderTracks(){
 if(!trackTabsEl) return
 trackTabsEl.innerHTML=data.tracks.map(t=> `<button class="track-tab ${t.id===data.activeId?'active':''}" data-id="${t.id}">${t.name} <span style="opacity:.6">(${t.cars.length})</span><div class="track-tip"><div class="trow"><span>Air temp</span><b>${t.air||'20.2±1.3'} °C</b></div><div class="trow"><span>Road temp</span><b>${t.road||'28.0±1.4'} °C</b></div><div class="trow"><span>Wind</span><b>${t.wind||'4.05±4.05'} km/h</b></div></div></button>`).join('')
  trackTabsEl.querySelectorAll('.track-tab').forEach(b=> b.onclick=async()=>{ if(!requireFile()) return; data.activeId=+b.dataset.id; await save(); render() })
}
$('#addTrackBtn').onclick=async()=>{
 if(!requireFile()) return
  const name=prompt('Название нового трека:','Spa'); if(!name) return
 const id=Date.now(); data.tracks.push({id,name:name.trim(),cars:[]}); data.activeId=id; await save(); render()
}
$('#renameTrackBtn').onclick=async()=>{
 if(!requireFile()) return
 const t=getTrack(); if(!t) return
 const name=prompt('Новое название трека:',t.name); if(!name) return
 t.name=name.trim(); await save(); render()
}
$('#delTrackBtn').onclick=async()=>{
 if(!requireFile()) return
 if(data.tracks.length<=1){ alert('Должен остаться хотя бы один трек'); return}
 const t=getTrack(); if(!confirm(`Удалить трек "${t.name}" и все его авто?`)) return
 data.tracks=data.tracks.filter(x=>x.id!==t.id); data.activeId=data.tracks[0].id; await save(); render()
}
searchEl.addEventListener('input',render)
sortEl.addEventListener('change',render)
$('#addBtn').onclick=()=>{ if(requireFile()) openDlg() }
function renderPreviews(){
 previews.innerHTML=photoList.map((src,i)=> `<div class="pwrap"><img src="${src}"><button type="button" class="rm" data-i="${i}">✕</button></div>`).join('')
 previews.querySelectorAll('.rm').forEach(b=> b.onclick=()=>{ photoList.splice(+b.dataset.i,1); renderPreviews() })
}
$('#photoInput').addEventListener('change',e=>{
 const files=[...e.target.files]; if(!files.length) return
 let pending=files.length
 files.forEach(f=>{ const r=new FileReader(); r.onload=()=>{ photoList.push(r.result); if(--pending===0) renderPreviews() }; r.readAsDataURL(f) })
 e.target.value=''
})
$('#photoPath').addEventListener('keydown',e=>{ if(e.key==='Enter'){ e.preventDefault(); addPath() }})
function addPath(){ const v=$('#photoPath').value.trim(); if(!v) return; const parts=v.split(',').map(s=>s.trim()).filter(Boolean); parts.forEach(p=> photoList.push(p)); $('#photoPath').value=''; renderPreviews()}
$('#photoPath').addEventListener('blur',()=>{ const v=$('#photoPath').value.trim(); if(v.includes(',')) addPath() })
function openDlg(car){
 editId=car?car.id:null
 photoList = car ? [...(car.photos||[])] : []
 $('#dlgTitle').textContent=car?'Редактировать':'Добавить авто'
 form.reset()
 if(car){ for(const k of ['name','code','hp','nm','kg','drive','best','avg','note']) form.elements[k].value=car[k]||'' }
 renderPreviews()
 dlg.showModal()
}
form.addEventListener('submit',async e=>{
 e.preventDefault()
 if(!requireFile()) return
 const fd=new FormData(form)
 if(!fd.get('name').trim() || !fd.get('code').trim() || !fd.get('best').trim()){ alert('Заполни: Название, Код и Лучший круг'); return }
 const extra=$('#photoPath').value.trim()
 if(extra){ extra.split(',').map(s=>s.trim()).filter(Boolean).forEach(p=> { if(!photoList.includes(p)) photoList.push(p) }) }
 const obj={ id:editId||Date.now(), name:fd.get('name').trim(), code:fd.get('code').trim(), hp:+fd.get('hp')||0, nm:+fd.get('nm')||0, kg:+fd.get('kg')||0, drive:fd.get('drive'), best:fd.get('best').trim(), avg:fd.get('avg').trim(), note:fd.get('note').trim(), photos:[...photoList] }
 const cars=getCars()
 if(editId){ const i=cars.findIndex(c=>c.id===editId); cars[i]=obj } else cars.push(obj)
 await save(); dlg.close(); render()
})
dlg.addEventListener('click',e=>{ if(e.target===dlg) dlg.close() })
function filtered(){
 let q=searchEl.value.toLowerCase().trim()
 let arr=[...getCars()]
 if(q) arr=arr.filter(c=> (c.name+' '+c.code).toLowerCase().includes(q))
 let s=sortEl.value
 arr.sort((a,b)=>{
  if(s==='best') return (parseTime(a.best)??9e12)-(parseTime(b.best)??9e12)
  if(s==='avg') return (parseTime(a.avg)??9e12)-(parseTime(b.avg)??9e12)
  if(s==='power') return (b.hp||0)-(a.hp||0)
  if(s==='pwr') return (parseFloat(kgph(a.hp,a.kg))||9e12)-(parseFloat(kgph(b.hp,b.kg))||9e12)
  if(s==='name') return a.name.localeCompare(b.name)
  return 0
 })
 return arr
}
let curList=[], curIdx=0
function openLb(list, idx){ curList=list; curIdx=idx; lbImg.src=list[idx]; lbTop.textContent=`${idx+1} / ${list.length}`; lb.classList.add('open') }
function step(d){ if(!curList.length) return; curIdx=(curIdx+d+curList.length)%curList.length; lbImg.src=curList[curIdx]; lbTop.textContent=`${curIdx+1} / ${curList.length}` }
function closeLb(){ lb.classList.remove('open') }
$('#lbClose').onclick=closeLb
$('#lbPrev').onclick=()=> step(-1)
$('#lbNext').onclick=()=> step(1)
lb.addEventListener('click',e=>{ if(e.target===lb) closeLb() })
document.addEventListener('keydown',e=>{ if(!lb.classList.contains('open')) return; if(e.key==='Escape') closeLb(); if(e.key==='ArrowLeft') step(-1); if(e.key==='ArrowRight') step(1) })
let sx=0
lb.addEventListener('touchstart',e=> sx=e.touches[0].clientX, {passive:true})
lb.addEventListener('touchend',e=>{ const dx=e.changedTouches[0].clientX - sx; if(Math.abs(dx)>40) step(dx<0?1:-1) }, {passive:true})
window.openGallery=(id,idx)=>{ const c=getCars().find(x=>x.id===id); if(!c||!c.photos.length) return; openLb(c.photos, idx||0) }
function acData(c){ const brand=(c.brand||c.name.split(' ')[0]||'—'); const year=c.year||'—'; const country=c.country||'Italy'; const top=c.topSpeed||'270+'; const accel=c.accel||'—'; const range=c.range||'182'; return {brand, year, country, top, accel, range}}
function openDetail(id){
 const c=getCars().find(x=>x.id===id); if(!c) return
 const ph=c.photos||[]
 detailPhotos=ph
 detailTitle.textContent=c.name
 detailSub.textContent=`${c.code} • ${c.drive||''} • ${c.best||'—'} лучший / ${c.avg||'—'} средний`
 detailFolder.textContent=c.code
 const ac=acData(c); const pw=pwr(c.hp,c.kg)
 detailMeta.innerHTML=`<div class="row"><span>Brand</span><b>${ac.brand}</b></div><div class="row"><span>Country</span><b>${ac.country}</b></div><div class="row"><span>Year</span><b>${ac.year}</b></div><div class="row"><span>Version</span><b>${c.version||'1.0d'}</b></div><div class="row"><span>Category</span><b>${c.category||'Race'}</b></div><div class="row"><span>Folder</span><b style="font-family:monospace;color:#93c5fd">${c.code}</b></div><div class="row"><span>Best / Avg</span><b>${c.best||'—'} / ${c.avg||'—'}</b></div>`
 detailSpecs.innerHTML=`<div class="sp"><b>${c.hp||'—'}</b><span>Power</span></div><div class="sp"><b>${c.nm||'—'}</b><span>Torque</span></div><div class="sp"><b>${c.kg||'—'}</b><span>Weight</span></div><div class="sp"><b>${ac.top}</b><span>Top Speed</span></div><div class="sp"><b>${ac.accel}</b><span>0-100</span></div><div class="sp"><b>${kgph(c.hp,c.kg)||'—'}</b><span>KG/HP</span></div><div class="sp"><b>${ac.range}</b><span>Range</span></div>`
 const code=c.code
 const rows=[]
 for(const tr of data.tracks){
  const found=tr.cars.find(x=> x.code===code)
  if(found){
   const isActive = tr.id===getTrack().id
   const best=found.best||'—', avg=found.avg||'—'
   rows.push(`<div class="times-row ${isActive?'active':''}"><div><div class="times-track">${tr.name} ${isActive?'<span style="color:#ef4444">• сейчас</span>':''}</div><div class="times-avg">${found.name}</div></div><div style="text-align:right"><div class="times-best">${best}</div><div class="times-avg">${avg} avg</div></div></div>`)
  }
 }
 if(!rows.length) detailTimes.innerHTML='<div style="color:#9aa3b8;font-size:13px">Пока только на этом треке. Добавь эту же машину (тот же код) на другой трек — здесь появятся времена для сравнения.</div>'
 else detailTimes.innerHTML=`<div class="times-list">${rows.join('')}</div><div style="margin-top:10px;color:#9aa3b8;font-size:11px">Подсказка: одинаковый <code style="color:#93c5fd">${code}</code> на разных треках связывает результаты</div>`
 function showDetailIdx(i){ detailIdx=i; detailMain.src=ph[i]; detailCounter.textContent=`${i+1} / ${ph.length}`; detailThumbs.querySelectorAll('img').forEach((x,xi)=> x.classList.toggle('active', xi===i)) }
 if(ph.length){
  detailThumbs.innerHTML=ph.map((s,i)=> `<img src="${s}" class="${i===0?'active':''}" data-i="${i}">`).join('')
  detailThumbs.querySelectorAll('img').forEach(im=> im.onclick=()=> showDetailIdx(+im.dataset.i))
  showDetailIdx(0)
  $('#detailPrev').onclick=(e)=>{ e.stopPropagation(); showDetailIdx((detailIdx-1+ph.length)%ph.length) }
  $('#detailNext').onclick=(e)=>{ e.stopPropagation(); showDetailIdx((detailIdx+1)%ph.length) }
  let sx2=0; detailMain.addEventListener('touchstart',e=> sx2=e.touches[0].clientX, {passive:true}); detailMain.addEventListener('touchend',e=>{ const dx=e.changedTouches[0].clientX - sx2; if(Math.abs(dx)>40) showDetailIdx((detailIdx + (dx<0?1:-1) + ph.length)%ph.length) }, {passive:true})
 } else { detailMain.src=''; detailThumbs.innerHTML='<span style="color:#9aa3b8;font-size:12px">нет фото — добавь через Изм.</span>'; detailCounter.textContent=''}
 detail.classList.add('open'); setTimeout(()=> renderDetailChart(c), 50); document.body.style.overflow='hidden'; detail.dataset.cid=c.id
}
function closeDetail(){ detail.classList.remove('open'); document.body.style.overflow=''; if(detailChartInst) {detailChartInst.destroy(); detailChartInst=null} }
function renderDetailChart(c){
 const cv=document.getElementById('detailChart'); if(!cv||typeof Chart==='undefined') return
 if(detailChartInst) detailChartInst.destroy()
 const hp=c.hp||526, nm=c.nm||604; const pts=20
 const pwrCurve=[...Array(pts)].map((_,i)=>{ const r=i/(pts-1); const v= hp* (0.15 + 0.85*Math.sin(r*Math.PI*0.92) + 0.08*r); return Math.round(v) })
 const tqCurve=[...Array(pts)].map((_,i)=>{ const r=i/(pts-1); const v= nm* (0.35 + 0.65*Math.sin(r*Math.PI*0.85+0.18)); return Math.round(v) })
 const labels=[...Array(pts)].map((_,i)=> Math.round(1200 + i*(8350-1200)/(pts-1)))
 Chart.defaults.color='#9aa3b8'; Chart.defaults.borderColor='#1c2333'
 detailChartInst=new Chart(cv,{type:'line', data:{labels, datasets:[{label:`Power - ${hp} hp`, data:pwrCurve, borderColor:'#ff6b35', backgroundColor:'rgba(255,107,53,.1)', tension:.4, pointRadius:0},{label:`Torque - ${nm} Nm`, data:tqCurve, borderColor:'#3b82f6', borderDash:[6,4], tension:.4, pointRadius:0, yAxisID:'y1'}]}, options:{interaction:{mode:'index',intersect:false}, plugins:{legend:{labels:{boxWidth:12}}}, scales:{x:{title:{display:true,text:'RPM'}}, y:{title:{display:true,text:'hp'}}, y1:{position:'right', grid:{display:false}, title:{display:true,text:'Nm'}}}}})
}
$('#detailClose').onclick=closeDetail
detail.addEventListener('click',e=>{ if(e.target===detail) closeDetail() })
document.addEventListener('keydown',e=>{ if(e.key==='Escape'&&detail.classList.contains('open')) closeDetail() })
$('#detailEdit').onclick=()=>{ if(!requireFile()) return; const id=+detail.dataset.cid; closeDetail(); const cc=getCars().find(x=>x.id===id); openDlg(cc) }
$('#detailAc').onclick=async()=>{
 if(!requireFile()) return
 const id=+detail.dataset.cid; const c=getCars().find(x=>x.id===id); if(!c) return
 const inp=document.createElement('input'); inp.type='file'; inp.accept='.json'; inp.onchange=async()=>{
  const f=inp.files[0]; if(!f) return
  try{ const t=await f.text(); const j=JSON.parse(t); c.brand=j.brand||j.Brand||c.brand; c.name=j.name||c.name; c.desc=j.description||c.desc; c.hp=Math.round(j.power||j.bhp||c.hp); c.nm=Math.round(j.torque||c.nm); c.kg=Math.round(j.weight||c.kg); c.year=j.year||c.year; c.country=j.country||c.country; await save(); render(); openDetail(id); alert('Данные из ui_car.json подтянуты')}catch(e){ alert('Не удалось прочитать ui_car.json: '+e.message)}
 }; inp.click()
}
window.openDetail=openDetail
let chartTime=null, chartScatter=null
function fmtSec(ms){ if(ms==null) return '—'; const s=ms/1000, m=Math.floor(s/60), sec=(s%60).toFixed(3); return `${m}:${String(sec).padStart(6,'0')}` }
function renderCharts(arr){
 const sorted=[...arr].filter(c=>parseTime(c.best)!=null).sort((a,b)=>parseTime(a.best)-parseTime(b.best))
 const labels=sorted.map(c=>c.name)
 const timesSec=sorted.map(c=>parseTime(c.best)/1000)
 const scatterData=arr.filter(c=>kgph(c.hp,c.kg) && parseTime(c.best)).map(c=>({x:parseFloat(kgph(c.hp,c.kg)), y:parseTime(c.best)/1000, label:c.name}))
 if(typeof Chart==='undefined') return
 const ctx1=document.getElementById('chartTime'), ctx2=document.getElementById('chartScatter')
 if(!ctx1||!ctx2) return
 if(chartTime) chartTime.destroy()
 if(chartScatter) chartScatter.destroy()
 Chart.defaults.color='#9aa3b8'; Chart.defaults.borderColor='#1c2333'
 chartTime=new Chart(ctx1,{type:'bar', data:{labels, datasets:[{label:'Лучший круг (сек)', data:timesSec, backgroundColor:labels.map((_,i)=> i===0?'#10b981':'#334155'), borderRadius:6}]}, options:{indexAxis:'y', responsive:true, plugins:{legend:{display:false}, tooltip:{callbacks:{label:c=> ` ${c.raw.toFixed(3)} сек (${fmtSec(c.raw*1000)})`}}}, scales:{x:{grid:{color:'#162033'}}, y:{grid:{display:false}}}}})
 chartScatter=new Chart(ctx2,{type:'scatter', data:{datasets:[{label:'Авто', data:scatterData, backgroundColor:'#ef4444', pointRadius:6, pointHoverRadius:8}]}, options:{responsive:true, plugins:{tooltip:{callbacks:{label:c=> ` ${c.raw.label}: ${c.raw.x} кг/л.с., ${c.raw.y.toFixed(3)} сек`}}}, scales:{x:{title:{display:true,text:'кг / л.с.'}, grid:{color:'#162033'}}, y:{title:{display:true,text:'Время круга (сек)'}, grid:{color:'#162033'}}}}})
}
function render(){
 renderTracks()
 const arr=filtered()
 const times=arr.map(c=>parseTime(c.best)).filter(v=>v!=null)
 const bestMin=times.length?Math.min(...times):null
 const tName=getTrack()?.name||'—'
 statsEl.textContent=`Трек: ${tName} • Авто: ${arr.length} • Лидер: ${bestMin!=null?arr.find(c=>parseTime(c.best)===bestMin).name:'—'}`
 renderCharts(arr)
 grid.innerHTML=arr.map((c,i)=>{
  const ms=parseTime(c.best), diff=ms!=null&&bestMin!=null? ms-bestMin:null
  const pw=pwr(c.hp,c.kg)
  const ph=c.photos||[]
  const first=ph[0]||''
   return `<div class="card">
    <div class="card-img-wrap" onclick="openDetail(${c.id})">
     ${first?`<img src="${first}" loading="lazy">`:`<div style="height:160px;display:grid;place-items:center;color:#4b5563;background:#0b0f1a">нет фото</div>`}
     ${ph.length>1?`<span class="badge-count">+${ph.length-1}</span>`:''}
    </div>
   <div class="card-body">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><b>${c.name}</b><span class="diff ${diff===0?'leader':'other'}">${diff!=null?fmtDiff(diff):''}</span></div>
    <span class="code">${c.code}</span>
    <div class="meta"><span><b>${c.hp||'—'}</b> л.с.</span><span><b>${c.kg||'—'}</b> кг</span><span><b>${kgph(c.hp,c.kg)||'—'}</b> кг/л.с.</span><span>${c.drive||''}</span></div>
    <div class="time">${c.best||'—'} <small>лучший</small> <span style="color:#475569">/</span> ${c.avg||'—'} <small>средний</small></div>
    <div class="card-actions"><button class="ghost" onclick="edit(${c.id})">Изм.</button><button class="ghost" onclick="cmpSelect(${c.id})">VS</button><button class="ghost" onclick="dup(${c.id})">Дубль</button><button onclick="del(${c.id})">Удалить</button></div>
   </div>
  </div>`
 }).join('')
 tbody.innerHTML=arr.map((c,i)=>{
  const ms=parseTime(c.best), diff=ms!=null&&bestMin!=null? ms-bestMin:null
  const ph=c.photos||[]
  return `<tr>
   <td>${i+1}</td>
    <td>${ph[0]?`<img class="thumb" src="${ph[0]}" style="cursor:pointer" onclick="openDetail(${c.id})">`:'—'}${ph.length>1?`<div style="font-size:10px;color:#9aa3b8">+${ph.length-1}</div>`:''}</td>
   <td><b>${c.name}</b><br><span style="font-family:monospace;color:#93c5fd">${c.code}</span></td>
   <td>${c.hp||'—'} л.с. / ${c.kg||'—'} кг<br><span style="color:#9aa3b8">${kgph(c.hp,c.kg)||'—'} кг/л.с.</span></td>
   <td style="font-weight:800;${diff===0?'color:#10b981':''}">${c.best||'—'}</td>
   <td>${c.avg||'—'}</td>
   <td class="${diff===0?'leader':''}" style="font-weight:800">${diff!=null?fmtDiff(diff):''}</td>
   <td><button class="ghost" onclick="edit(${c.id})">✎</button> <button class="ghost" onclick="del(${c.id})">✕</button></td>
  </tr>`
 }).join('')
 cmpOpts()
}
function cmpOpts(){
 if(!cmpA||!cmpB) return
 const cars=getCars()
 const prevA=cmpA.value, prevB=cmpB.value
 const opts=cars.map(c=> `<option value="${c.id}">${c.name} — ${c.best||'—'}</option>`).join('')
 cmpA.innerHTML=opts||'<option>— нет авто —</option>'; cmpB.innerHTML=opts||'<option>— нет авто —</option>'
 if(prevA && cars.find(c=>c.id==prevA)) cmpA.value=prevA
 else if(cars[0]) cmpA.value=cars[0].id
 if(prevB && cars.find(c=>c.id==prevB)) cmpB.value=prevB
 else if(cars[1]) cmpB.value=cars[1].id
 else if(cars[0]) cmpB.value=cars[0].id
 renderCmp()
}
function renderCmp(){
 if(!cmpA||!cmpB||!cmpBox) return
 const cars=getCars()
 const a=cars.find(c=>c.id==cmpA.value), b=cars.find(c=>c.id==cmpB.value)
 if(!a||!b){ cmpBox.innerHTML='<div style="color:#9aa3b8">Выбери 2 авто (добавь авто на этот трек)</div>'; return }
 const pa=pwr(a.hp,a.kg), pb=pwr(b.hp,b.kg), ta=parseTime(a.best), tb=parseTime(b.best)
 const dBest = (ta!=null && tb!=null) ? tb-ta : null
 const row=(label, va, vb, better)=>{
  let ca='', cb=''
  if(better==='min'){ if(va<vb){ca='cmp-better';cb='cmp-worse'} else if(vb<va){cb='cmp-better';ca='cmp-worse'} }
  if(better==='max'){ if(va>vb){ca='cmp-better';cb='cmp-worse'} else if(vb>va){cb='cmp-better';ca='cmp-worse'} }
  return `<div class="cmp-row"><span class="${ca}">${va}</span><span style="color:#9aa3b8">${label}</span><span class="${cb}">${vb}</span></div>`
 }
 cmpBox.innerHTML=`
  <div class="cmp-card"><img src="${(a.photos[0]||'')}" onerror="this.style.display='none'" onclick="openDetail(${a.id})"><div class="pad"><b>${a.name}</b><div style="font-family:monospace;color:#93c5fd;font-size:12px">${a.code}</div>
   ${row('Мощность', (a.hp||'—')+' л.с.', (b.hp||'—')+' л.с.', 'max')}
   ${row('Вес', (a.kg||'—')+' кг', (b.kg||'—')+' кг', 'min')}
   ${row('кг/л.с.', (a.hp&&a.kg?(a.kg/a.hp).toFixed(2):'—'), (b.hp&&b.kg?(b.kg/b.hp).toFixed(2):'—'), 'min')}
   ${row('Лучший', a.best||'—', b.best||'—', 'min')}
   ${row('Средний', a.avg||'—', b.avg||'—', 'min')}
   ${row('Отставание', dBest==null?'—':(dBest>0?`+${fmtDiff(dBest)}`:`${fmtDiff(-dBest)}`), dBest==null?'—':(dBest<0?`+${fmtDiff(-dBest)}`:`${fmtDiff(dBest)}`), null)}
   </div></div>
  <div class="cmp-vs">VS<br><span style="font-size:11px">${dBest!=null? (dBest===0?'равно': dBest>0? `${a.name} быстрее на ${fmtDiff(dBest)}` : `${b.name} быстрее на ${fmtDiff(-dBest)}`) : ''}</span></div>
  <div class="cmp-card"><img src="${(b.photos[0]||'')}" onerror="this.style.display='none'" onclick="openDetail(${b.id})"><div class="pad"><b>${b.name}</b><div style="font-family:monospace;color:#93c5fd;font-size:12px">${b.code}</div>
   ${row('Мощность', (a.hp||'—')+' л.с.', (b.hp||'—')+' л.с.', 'max')}
   ${row('Вес', (a.kg||'—')+' кг', (b.kg||'—')+' кг', 'min')}
   ${row('кг/л.с.', (a.hp&&a.kg?(a.kg/a.hp).toFixed(2):'—'), (b.hp&&b.kg?(b.kg/b.hp).toFixed(2):'—'), 'min')}
   ${row('Лучший', a.best||'—', b.best||'—', 'min')}
   ${row('Средний', a.avg||'—', b.avg||'—', 'min')}
   ${row('Отставание', dBest==null?'—':(dBest>0?`+${fmtDiff(dBest)}`:`${fmtDiff(-dBest)}`), dBest==null?'—':(dBest<0?`+${fmtDiff(-dBest)}`:`${fmtDiff(dBest)}`), null)}
   </div></div>`
}
if(cmpA) cmpA.addEventListener('change',renderCmp)
if(cmpB) cmpB.addEventListener('change',renderCmp)
if($('#cmpSwap')) $('#cmpSwap').onclick=()=>{ const t=cmpA.value; cmpA.value=cmpB.value; cmpB.value=t; renderCmp() }
window.cmpSelect=(id)=>{ if(!cmpA||!cmpB) return; cmpA.value=id; renderCmp(); document.querySelector('.compare').scrollIntoView({behavior:'smooth'}) }
window.edit=id=>{ if(!requireFile()) return; const c=getCars().find(x=>x.id===id); openDlg(c); }
window.dup=async id=>{ if(!requireFile()) return; const c=getCars().find(x=>x.id===id); const n={...c,id:Date.now(),name:c.name+' copy'}; getCars().push(n); await save(); render() }
window.del=async id=>{ if(!requireFile()) return; if(!confirm('Удалить?')) return; const t=getTrack(); t.cars=t.cars.filter(c=>c.id!==id); await save(); render() }
restoreFileData().then(()=>{ render() })
