const $=s=>document.querySelector(s)
const grid=$('#grid'), tbody=$('#tbody'), searchEl=$('#search'), sortEl=$('#sort'), statsEl=$('#stats')
const dlg=$('#dlg'), form=$('#form'), previews=$('#previews')
const lb=$('#lightbox'), lbImg=$('#lbImg'), lbTop=$('#lbTop')
const detail=$('#detail'), detailMain=$('#detailMain'), detailThumbs=$('#detailThumbs'), detailTitle=$('#detailTitle'), detailSub=$('#detailSub'), detailSpecs=$('#detailSpecs'), detailMeta=$('#detailMeta'), detailFolder=$('#detailFolder'), detailCounter=$('#detailCounter'), detailTimes=$('#detailTimes')
const trackTabsEl=$('#trackTabs')
const connectFileBtn=$('#connectFileBtn'), fileStatus=$('#fileStatus')
let data={tracks:[], activeId:null}
let dataFileHandle=null
let fileReady=false
let dataFileFormat='json'
let dataStorageMode='monolith'
let saveQueue=Promise.resolve()
const telemetryLoadPromises=new Map()
const HANDLE_DB='ac_tracker_file_handle'
function requireFile(){
 if(dataFileHandle && fileReady) return true
 alert('Сначала подключите data.json и разрешите чтение и запись')
 return false
}
let editId=null, photoList=[], dlgParsedTelemetry=null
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
function parseJsonLenient(text){
 // убираем BOM
 if(text.charCodeAt(0)===0xFEFF) text=text.slice(1)
 try{ return JSON.parse(text) }catch(e){
  // пробуем вычистить управляющие символы внутри строк (Bad control character)
  const cleaned=text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, '')
  try{ return JSON.parse(cleaned) }catch(e2){
   // еще попытка — экранируем переводы строк внутри строк
   const esc=text.replace(/[\n\r]/g, m=> m==='\n'?'\\n':'\\r').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g,'')
   return JSON.parse(esc)
  }
 }
}
function isGzip(bytes){ return bytes.length>=2 && bytes[0]===0x1f && bytes[1]===0x8b }
async function decodeDataFile(file){
 const bytes=new Uint8Array(await file.arrayBuffer())
 if(isGzip(bytes)){
  if(!window.DecompressionStream) throw new Error('Этот браузер не умеет распаковывать gzip. Используйте Chrome или Edge.')
  const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
  const decoded=await new Response(stream).arrayBuffer()
  return {text:new TextDecoder().decode(decoded),format:'gzip'}
 }
 return {text:new TextDecoder().decode(bytes),format:'json'}
}
async function encodeDataFile(text,format){
 if(format!=='gzip') return text
 if(!window.CompressionStream) throw new Error('Этот браузер не умеет сжимать gzip. Используйте Chrome или Edge.')
 const stream=new Blob([new TextEncoder().encode(text)]).stream().pipeThrough(new CompressionStream('gzip'))
 return await new Response(stream).arrayBuffer()
}
function isLightSource(source){
 return !source.tracks.some(t=>(t.cars||[]).some(c=>c.telemetry?.trace))
}
function dataForSave(){
 if(dataStorageMode!=='light') return data
 const snapshot=JSON.parse(JSON.stringify(data))
 snapshot.tracks.forEach(track=>track.cars.forEach(car=>{ if(car.telemetry) delete car.telemetry.trace }))
 return snapshot
}
function telemetryFolderName(track){
 return track.name.trim().replace(/[\\/:*?"<>|]+/g,'_').replace(/\s+/g,'_')
}
async function loadTelemetrySidecar(car,track=getTrack()){
 if(dataStorageMode!=='light' || !track || car.telemetry?.trace) return false
 const key=`${track.id}:${car.code}`
 if(telemetryLoadPromises.has(key)) return telemetryLoadPromises.get(key)
 const promise=(async()=>{
  const folder=encodeURIComponent(telemetryFolderName(track))
  const names=[car.code,car.code.replace(/\./g,'_')].filter((name,i,all)=>name && all.indexOf(name)===i)
  for(const name of names){
   for(const ext of ['.json','.json.gz']){
    try{
     const response=await fetch(`telemetry/${folder}/${encodeURIComponent(name)}${ext}`,{cache:'no-store'})
     if(!response.ok) continue
     const decoded=await decodeDataFile(await response.blob())
     const sidecar=parseJsonLenient(decoded.text)
     if(!sidecar.trace) continue
     car.telemetry={...(car.telemetry||{}),...sidecar,trace:sidecar.trace}
     return true
    }catch(e){ console.warn(`Не удалось загрузить telemetry для ${car.code}`,e) }
   }
  }
  return false
 })()
 telemetryLoadPromises.set(key,promise)
 return promise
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
   const payload=await encodeDataFile(JSON.stringify(dataForSave(),null,2),dataFileFormat)
   const writable=await dataFileHandle.createWritable()
   await writable.write(payload)
   await writable.close()
   setFileStatus(`Сохранено: ${dataFileHandle.name}`, true)
   return true
  }catch(e){
   console.error('save err',e)
   fileReady=false
   setFileStatus('Ошибка сохранения')
   alert(`Не удалось сохранить ${dataFileFormat==='gzip'?'data.json.gz':'data.json'}: ${e.message}`)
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
 const decoded=await decodeDataFile(await handle.getFile())
 const source=parseJsonLenient(decoded.text)
 applySource(source)
 dataFileHandle=handle
 dataFileFormat=decoded.format
 dataStorageMode=isLightSource(source)?'light':'monolith'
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
   catch(e){ handle=null }
  }
  if(!handle){
   const [selected]=await window.showOpenFilePicker({
    multiple:false,
     types:[{description:'JSON data file',accept:{'application/json':['.json','.json.gz'],'application/gzip':['.gz']}}]
   })
   await readHandle(selected)
   await rememberHandle(selected)
  }
  render()
 }catch(e){
   if(e.name!=='AbortError') alert(`Не удалось подключить файл данных: ${e.message}`)
 }
}
async function restoreFileData(){
 // пробуем IndexedDB handle
 if(window.showOpenFilePicker && window.indexedDB){
  try{
   const db=await handleDb()
   const handle=await new Promise((resolve,reject)=>{
    const request=db.transaction('handles','readonly').objectStore('handles').get('data')
    request.onsuccess=()=>resolve(request.result||null)
    request.onerror=()=>reject(request.error)
   })
   if(handle){
    const permission=await handle.queryPermission({mode:'readwrite'})
    if(permission==='granted'){ await readHandle(handle); return }
    else setFileStatus('Нажмите «Подключить data.json» для выдачи доступа')
   }
  }catch(e){
   console.warn('Не удалось восстановить подключение к data.json',e)
   setFileStatus('Подключите data.json заново')
  }
 }
 // fallback: загрузка через fetch (без записи) чтобы сайт не был пустым
  for(const name of ['data_light.json','data.json','data.json.gz']){
   try{
    const r=await fetch(name, {cache:'no-store'})
    if(!r.ok) continue
    const decoded=await decodeDataFile(await r.blob())
    applySource(parseJsonLenient(decoded.text))
    dataFileFormat=decoded.format
    dataStorageMode=name==='data_light.json'?'light':'monolith'
    fileReady=false
    setFileStatus('Открыт через fetch (только чтение) — для записи подключите файл', false)
    break
   }catch(e){ console.warn(`fetch ${name} failed`, e) }
  }
}
function parseTime(s){ if(!s) return null; s=s.trim().replace(',','.').replace(/:(\d{3})$/, '.$1'); let m=s.match(/^(\d+):(\d{1,2})\.(\d{1,3})$/); if(m) return (+m[1])*60000+(+m[2])*1000+(+m[3].padEnd(3,'0'))*1; m=s.match(/^(\d+):(\d{1,2})$/); if(m) return (+m[1])*60000+(+m[2])*1000; m=s.match(/^(\d+):(\d{1,2}):(\d{1,3})$/); if(m) return (+m[1])*60000+(+m[2])*1000+(+m[3].padEnd(3,'0'))*1; return null}
let celebrationFrame=null, celebrationTimer=null
let compareIds=[]
function playFanfare(){
 try{
  const AudioCtx=window.AudioContext||window.webkitAudioContext
  if(!AudioCtx) return
  const ctx=new AudioCtx(), now=ctx.currentTime
  const notes=[523.25,659.25,783.99,1046.5,783.99,1046.5]
  notes.forEach((frequency,index)=>{
   const osc=ctx.createOscillator(), gain=ctx.createGain(), start=now+index*.12
   osc.type='triangle'; osc.frequency.value=frequency
   gain.gain.setValueAtTime(.0001,start); gain.gain.exponentialRampToValueAtTime(.16,start+.025); gain.gain.exponentialRampToValueAtTime(.0001,start+.28)
   osc.connect(gain).connect(ctx.destination); osc.start(start); osc.stop(start+.3)
  })
  setTimeout(()=>ctx.close(),1100)
 }catch(e){ console.warn('Не удалось проиграть фанфару',e) }
}
function startFireworks(canvas){
 const ctx=canvas.getContext('2d'), particles=[]
 if(canvas._celebrationCleanup) canvas._celebrationCleanup()
 const resize=()=>{ const ratio=window.devicePixelRatio||1; canvas.width=innerWidth*ratio; canvas.height=innerHeight*ratio; ctx.setTransform(ratio,0,0,ratio,0,0) }
 const burst=(x,y,color)=>{ for(let i=0;i<42;i++){ const angle=Math.random()*Math.PI*2, speed=1.2+Math.random()*4.5; particles.push({x,y,vx:Math.cos(angle)*speed,vy:Math.sin(angle)*speed,life:1,color,size:1+Math.random()*2}) } }
 resize(); window.addEventListener('resize',resize)
 const started=performance.now()
 const draw=now=>{
  const elapsed=now-started
  if(elapsed<3600 && Math.random()<.08) burst(innerWidth*(.12+Math.random()*.76),innerHeight*(.1+Math.random()*.45),['#ff9b54','#f05252','#46d39a','#7db7ff'][Math.floor(Math.random()*4)])
  ctx.clearRect(0,0,innerWidth,innerHeight)
  for(let i=particles.length-1;i>=0;i--){ const p=particles[i]; p.x+=p.vx; p.y+=p.vy; p.vy+=.045; p.life-=.014; if(p.life<=0){particles.splice(i,1);continue} ctx.globalAlpha=p.life;ctx.fillStyle=p.color;ctx.beginPath();ctx.arc(p.x,p.y,p.size,0,Math.PI*2);ctx.fill() }
  ctx.globalAlpha=1
  if(elapsed<4300) celebrationFrame=requestAnimationFrame(draw); else { window.removeEventListener('resize',resize); canvas._celebrationCleanup=null }
 }
 canvas._celebrationCleanup=()=>{ window.removeEventListener('resize',resize); if(celebrationFrame) cancelAnimationFrame(celebrationFrame) }
 celebrationFrame=requestAnimationFrame(draw)
}
function closeCelebration(){
 const el=document.getElementById('celebration'); if(!el) return
 el.classList.remove('open'); el.setAttribute('aria-hidden','true')
 if(celebrationFrame) cancelAnimationFrame(celebrationFrame)
 const canvas=document.getElementById('celebrationCanvas'); if(canvas?._celebrationCleanup) canvas._celebrationCleanup()
 if(celebrationTimer) clearTimeout(celebrationTimer)
}
function celebrateNewRecord(car){
 const el=document.getElementById('celebration'); if(!el) return
 const carEl=document.getElementById('celebrationCar'), timeEl=document.getElementById('celebrationTime'), canvas=document.getElementById('celebrationCanvas')
 if(carEl) carEl.textContent=car.name
 if(timeEl) timeEl.textContent=car.best||'Лучший круг'
 el.classList.add('open'); el.setAttribute('aria-hidden','false'); startFireworks(canvas); playFanfare()
 celebrationTimer=setTimeout(closeCelebration,5200)
}
document.getElementById('celebrationClose')?.addEventListener('click',closeCelebration)
document.addEventListener('keydown',e=>{ if(e.key==='Escape') closeCelebration() })
function addRecordHistory(car,previousBest,previousText=null){
 const nextBest=parseTime(car.best)
 if(nextBest==null || (previousBest!=null && nextBest>=previousBest)) return
 const history=Array.isArray(car.recordHistory)?car.recordHistory:[]
 car.recordHistory=[...history,{previous:previousText,time:car.best,at:new Date().toISOString()}].slice(-20)
}
function stabilityInfo(car){
 const best=parseTime(car.best), avg=parseTime(car.avg)
 if(best==null || avg==null || avg<best) return null
 return {gap:avg-best,text:`+${((avg-best)/1000).toFixed(3)} сек`}
}
function renderCompareBar(){
 const bar=document.getElementById('compareBar'), count=document.getElementById('compareCount')
 if(!bar||!count) return
 compareIds=compareIds.filter(id=>getCars().some(car=>car.id===id))
 count.textContent=compareIds.length
 bar.hidden=!compareIds.length
}
function toggleCompare(id){
 if(compareIds.includes(id)) compareIds=compareIds.filter(x=>x!==id)
 else if(compareIds.length<2) compareIds.push(id)
 else { alert('Для сравнения выберите не больше двух машин'); return }
 renderCompareBar(); render()
}
function comparisonMetric(label,a,b,format=v=>v??'—'){
 return `<div class="compare-row"><span>${label}</span><b>${format(a)}</b><b>${format(b)}</b></div>`
}
function openComparison(){
 const cars=compareIds.map(id=>getCars().find(car=>car.id===id)).filter(Boolean)
 if(cars.length!==2){ alert('Выберите две машины'); return }
 const [a,b]=cars, content=document.getElementById('compareContent'), dlg=document.getElementById('compareDlg')
 if(!content||!dlg) return
 const score=(car)=>{ const s=stabilityInfo(car); return s?s.text:'—' }
 content.innerHTML=`<div class="compare-names"><div>${a.name}<small>${a.code}</small></div><div>${b.name}<small>${b.code}</small></div></div><div class="compare-table">${comparisonMetric('Лучший круг',a.best,b.best)}${comparisonMetric('Средний круг',a.avg,b.avg)}${comparisonMetric('Отрыв среднего',score(a),score(b))}${comparisonMetric('Мощность',a.hp?`${a.hp} л.с.`:'—',b.hp?`${b.hp} л.с.`:'—')}${comparisonMetric('Вес',a.kg?`${a.kg} кг`:'—',b.kg?`${b.kg} кг`:'—')}${comparisonMetric('Кг/л.с.',kgph(a.hp,a.kg)||'—',kgph(b.hp,b.kg)||'—')}${comparisonMetric('Рейтинг',a.rating?`${a.rating}/5`:'—',b.rating?`${b.rating}/5`:'—')}${comparisonMetric('Рекорды',a.recordHistory?.length||0,b.recordHistory?.length||0)}</div>`
 if(dlg.showModal) dlg.showModal(); else dlg.setAttribute('open','')
}
document.getElementById('compareBtn')?.addEventListener('click',openComparison)
document.getElementById('compareClear')?.addEventListener('click',()=>{ compareIds=[]; renderCompareBar(); render() })
document.getElementById('compareClose')?.addEventListener('click',()=>document.getElementById('compareDlg')?.close())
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
 const files=[...e.target.files]
 const txtEl=document.getElementById('photoInputText'); if(txtEl) txtEl.textContent=files.length? `${files.length} файл(ов) выбрано` : 'Не выбран ни один файл'
 if(!files.length) return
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
 dlgParsedTelemetry=null
 const preview=document.getElementById('dlgTelemPreview'); if(preview) preview.textContent=''
 const tf=document.getElementById('dlgTelemetryFile'); if(tf) tf.value=''
 const ttxt=document.getElementById('dlgTelemFileText'); if(ttxt) ttxt.textContent='Не выбран ни один файл'
 const ptxt=document.getElementById('dlgPullAcText'); if(ptxt) ptxt.textContent='Не выбран ни один файл'
 const photoTxt=document.getElementById('photoInputText'); if(photoTxt) photoTxt.textContent='Не выбран ни один файл'
 $('#dlgTitle').textContent=car?'Редактировать':'Добавить авто'
 form.reset()
 if(car){ for(const k of ['name','code','hp','nm','kg','drive','best','avg','note']) form.elements[k].value=car[k]||'' }
 const dl=document.getElementById('carCodeList'); if(dl){ const codes=[...new Set(data.tracks.flatMap(t=>t.cars.map(c=>c.code).filter(Boolean)))]; dl.innerHTML=codes.map(c=>`<option value="${c}">`).join('') }
 renderPreviews()
 if(car && car.telemetry){
  if(preview) preview.textContent=`Текущая телеметрия: ${car.telemetry.bestLapTimeStr} • ${car.telemetry.trace? car.telemetry.trace.dist.length+' точек':''} — загрузка нового файла заменит её`
 }
 dlg.showModal()
}
const dlgTelemFile=document.getElementById('dlgTelemetryFile')
if(dlgTelemFile){
 dlgTelemFile.addEventListener('change', async e=>{
  const f=e.target.files[0]; const preview=document.getElementById('dlgTelemPreview'); const txtEl=document.getElementById('dlgTelemFileText')
  if(txtEl) txtEl.textContent=f? f.name : 'Не выбран ни один файл'
  if(!f){ dlgParsedTelemetry=null; if(preview) preview.textContent=''; return }
  try{
   const text=await f.text()
   const parsed=parseTelemetryText(text)
   dlgParsedTelemetry=parsed
   const best=parsed.best? fmtLapSec(parsed.best.lapTime):'—'
   const complete=parsed.laps.filter(l=>l.isComplete)
   const avg=complete.length? fmtLapSec(complete.reduce((s,l)=>s+l.lapTime,0)/complete.length):'—'
   const ideal=parsed.idealTimeStr||'—'
   if(preview) preview.textContent=`Файл: ${parsed.laps.length} кругов, лучший ${best}, среднее ${avg}, идеальный ${ideal} • будет записан только лучший (${parsed.best?parsed.best.lapTime.toFixed(3):'—'}с)`
   if(!form.elements['best'].value.trim() && parsed.best) form.elements['best'].value=fmtLapSec(parsed.best.lapTime)
   if(!form.elements['avg'].value.trim() && complete.length) form.elements['avg'].value=fmtLapSec(complete.reduce((s,l)=>s+l.lapTime,0)/complete.length)
   if(!form.elements['code'].value.trim() && parsed.carId) form.elements['code'].value=parsed.carId
  }catch(err){ dlgParsedTelemetry=null; if(preview) preview.textContent='Ошибка: '+err.message }
 })
}
const dlgPullAcBtn=document.getElementById('dlgPullAc')
if(dlgPullAcBtn){
 dlgPullAcBtn.onclick=async()=>{
  const inp=document.createElement('input'); inp.type='file'; inp.accept='.json'
   inp.onchange=async()=>{
    const f=inp.files[0]; if(!f) return
    try{
     const t=await f.text(); const j=parseJsonLenient(t)
     const specs=j.specs||{}
     const getVal=(obj,...keys)=>{ for(const k of keys){ if(obj[k]!=null && obj[k]!=='') return obj[k]; const lk=k.toLowerCase(); for(const jk of Object.keys(obj)){ if(jk.toLowerCase()===lk && obj[jk]!=='') return obj[jk] } } return null }
     if(j.brand||j.Brand) form.elements['name'].value=j.name||form.elements['name'].value
    const hpVal=getVal(j,'bhp','power') ?? getVal(specs,'bhp','power'); if(hpVal!=null) form.elements['hp'].value=Math.round(parseFloat(String(hpVal))||0)
    const tqVal=getVal(j,'torque') ?? getVal(specs,'torque'); if(tqVal!=null) form.elements['nm'].value=Math.round(parseFloat(String(tqVal))||0)
    const kgVal=getVal(j,'weight','mass','kerbWeight','totalWeight') ?? getVal(specs,'weight','mass','kerbWeight','totalWeight'); if(kgVal!=null) form.elements['kg'].value=Math.round(parseFloat(String(kgVal))||0)
    const tags=j.tags||[]; let driveVal=null; if(tags.includes('rwd')) driveVal='Задний'; else if(tags.includes('awd')) driveVal='Полный'; else if(tags.includes('fwd')) driveVal='Передний'; if(driveVal) form.elements['drive'].value=driveVal
     ;['hp','nm','kg','code','name'].forEach(k=>{ const el=form.elements[k]; if(el) el.dispatchEvent(new Event('input',{bubbles:true})) })
     alert('Данные из ui_car.json подтянуты: '+(hpVal?'bhp '+hpVal:'')+' '+(tqVal?'torque '+tqVal:'')+' '+(kgVal?'weight '+kgVal:''))
    }catch(err){ alert('Не удалось прочитать ui_car.json: '+err.message)}
   }; inp.click()
 }
}
form.addEventListener('submit',async e=>{
 e.preventDefault()
 if(!requireFile()) return
 const fd=new FormData(form)
 if(!fd.get('name').trim() || !fd.get('code').trim()){ alert('Заполни: Название и Код'); return }
 const extra=$('#photoPath').value.trim()
 if(extra){ extra.split(',').map(s=>s.trim()).filter(Boolean).forEach(p=> { if(!photoList.includes(p)) photoList.push(p) }) }
 let bestVal=fd.get('best').trim()
 let avgVal=fd.get('avg').trim()
 let telemetryToSave=null
 if(dlgParsedTelemetry){
  const tel=buildTelemetryForSave(dlgParsedTelemetry)
  if(tel){
   telemetryToSave=tel
   if(!bestVal) bestVal=tel.bestLapTimeStr
   if(!avgVal){
    const comp=dlgParsedTelemetry.laps.filter(l=>l.isComplete)
    if(comp.length) avgVal=fmtLapSec(comp.reduce((s,l)=>s+l.lapTime,0)/comp.length)
   }
  }
 }
  if(!bestVal && !telemetryToSave){ alert('Укажи Лучший круг или загрузи телеметрию'); return }
  const existing=editId ? getCars().find(c=>c.id===editId) : null
  const previousBest=parseTime(existing?.best)
  const nextBest=parseTime(bestVal)
  const newRecord=nextBest!=null && (previousBest==null || nextBest<previousBest)
 const obj={ ...(existing||{}), id:editId||Date.now(), name:fd.get('name').trim(), code:fd.get('code').trim(), hp:+fd.get('hp')||0, nm:+fd.get('nm')||0, kg:+fd.get('kg')||0, drive:fd.get('drive'), best:bestVal, avg:avgVal, note:fd.get('note').trim(), photos:[...photoList] }
 if(telemetryToSave){
  if(editId){
    const oldCount=existing?.telemetry?.cumCount, oldSum=existing?.telemetry?.cumSum
   const comp=dlgParsedTelemetry.laps.filter(l=>l.isComplete)
   if(comp.length && oldCount!=null && oldSum!=null){
    const sumSec=comp.reduce((s,l)=>s+l.lapTime,0)
    const cumCount=comp.length+oldCount, cumSum=sumSec+oldSum
    telemetryToSave.cumCount=cumCount; telemetryToSave.cumSum=cumSum; telemetryToSave.cumAvgStr=fmtLapSec(cumSum/cumCount)
    obj.avg=telemetryToSave.cumAvgStr
    const curSB=dlgParsedTelemetry.sectorBests
    const oldSB=existing?.telemetry?.cumSectorBests || existing?.telemetry?.sectorBests
    if(curSB && curSB.s1!=null && oldSB && oldSB.s1!=null){
     const cumSB={s1:Math.min(oldSB.s1,curSB.s1), s2:Math.min(oldSB.s2,curSB.s2), s3:Math.min(oldSB.s3,curSB.s3)}
     cumSB.s1Str=fmtLapSec(cumSB.s1); cumSB.s2Str=fmtLapSec(cumSB.s2); cumSB.s3Str=fmtLapSec(cumSB.s3)
     telemetryToSave.cumSectorBests=cumSB; telemetryToSave.cumIdeal=cumSB.s1+cumSB.s2+cumSB.s3; telemetryToSave.cumIdealStr=fmtLapSec(telemetryToSave.cumIdeal)
    }
   }
  }
  obj.telemetry=telemetryToSave
 } else if(editId){
   if(existing && existing.telemetry) obj.telemetry=existing.telemetry
  }
  const cars=getCars()
  const index=editId ? cars.findIndex(c=>c.id===editId) : -1
  if(newRecord) addRecordHistory(obj,previousBest,existing?.best||null)
  if(editId) cars[index]=obj; else cars.push(obj)
  if(await save()){ dlg.close(); render(); if(newRecord) celebrateNewRecord(obj) }
 else if(editId) cars[index]=existing
 else cars.pop()
})
dlg.addEventListener('click',e=>{
 if(e.target===dlg){
  const hasData=[...form.elements].some(el=> (el.tagName==='INPUT'||el.tagName==='TEXTAREA'||el.tagName==='SELECT') && el.value && el.value.trim()!=='' ) || photoList.length>0 || dlgParsedTelemetry
  if(hasData && !confirm('Закрыть окно добавления? Введенные данные и выбранная телеметрия будут потеряны.')) return
  dlg.close()
 }
})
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
function getRatingForCode(code){ const found=data.tracks.flatMap(t=>t.cars).find(c=>c.code===code); return found? {rating:found.rating||0, review:found.review||''} : {rating:0, review:''} }
function setRatingForCode(code, rating, review){
 let changed=false
 for(const tr of data.tracks){ for(const car of tr.cars){ if(car.code===code){ car.rating=rating; car.review=review; changed=true } } }
 return changed
}
let reviewSaveTimer=null
async function saveCurrentRating(){
 if(!dataFileHandle || !fileReady){
  const status=document.getElementById('ratingSaveStatus')
  if(status) status.textContent='Подключите файл для сохранения'
  return
 }
 const code=document.getElementById('detailFolder')?.textContent?.trim()
 if(!code) return
 const starsEl=document.getElementById('detailStars')
 const pending=starsEl?.dataset?.pending ? +starsEl.dataset.pending : null
 const cur=getRatingForCode(code)
 const rating=pending!=null ? pending : cur.rating
 const review=document.getElementById('detailReview')?.value?.trim()||''
 if(!rating && !review) return
 const previous=data.tracks.flatMap(t=>t.cars).filter(c=>c.code===code).map(c=>({car:c,rating:c.rating,review:c.review}))
 setRatingForCode(code,rating||cur.rating||0,review)
 if(!await save()){
  previous.forEach(({car,rating,review})=>{ if(rating==null) delete car.rating; else car.rating=rating; if(review==null) delete car.review; else car.review=review })
  return
 }
 const status=document.getElementById('ratingSaveStatus')
 if(status) status.textContent='Сохранено автоматически'
}
function renderStars(el, rating, interactive){
 if(!el) return
 const full='★', empty='☆'
 // рисуем один раз без рекурсии
 let html=''
 for(let i=1;i<=5;i++){ html+=`<span data-v="${i}" style="cursor:${interactive?'pointer':'default'};color:${i<=rating?'#f59e0b':'#334155'}">${i<=rating?full:empty}</span>` }
 el.innerHTML=html
 const valEl=document.getElementById('detailRatingVal')
 if(valEl) valEl.textContent=rating? `${rating}/5` : 'нет оценки'
 if(!interactive) return
 // ховер — только меняем цвет без перерисовки всего
 el.querySelectorAll('span').forEach(s=>{
  s.onmouseenter=()=>{
   const v=+s.dataset.v
   el.querySelectorAll('span').forEach((sp,idx)=>{ sp.textContent=idx < v ? full : empty; sp.style.color=idx < v ? '#f59e0b' : '#334155' })
   if(valEl) valEl.textContent=v+'/5'
  }
  s.onclick=()=>{
   const v=+s.dataset.v
   el.dataset.pending=v
   // зафиксировать выбор
   el.querySelectorAll('span').forEach((sp,idx)=>{ sp.textContent=idx < v ? full : empty; sp.style.color=idx < v ? '#f59e0b' : '#334155' })
    if(valEl) valEl.textContent=v+'/5 — сохраняется...'
    saveCurrentRating()
  }
 })
 el.onmouseleave=()=>{
  const code=(document.getElementById('detailFolder') && document.getElementById('detailFolder').textContent || '').trim()
  const cur=(function(){ try{ return getRatingForCode(code).rating }catch(e){ return 0 }})()
  const pending=el.dataset.pending ? parseInt(el.dataset.pending,10) : null
  const use=pending!=null ? pending : cur
  el.querySelectorAll('span').forEach((sp,idx)=>{ sp.textContent=idx < use ? full : empty; sp.style.color=idx < use ? '#f59e0b' : '#334155' })
   if(valEl) valEl.textContent=use? use+'/5' : (cur? cur+'/5' : 'нет оценки')
 }
}
function openDetail(id){
 const c=getCars().find(x=>x.id===id); if(!c) return
 const ph=c.photos||[]
 detailPhotos=ph
 detailTitle.textContent=c.name
  detailSub.textContent=`${c.code} • ${c.drive||''} • ${c.best||'—'} best / ${c.avg||'—'} avg`
 detailFolder.textContent=c.code
 const ac=acData(c); const pw=pwr(c.hp,c.kg)
   if(detailMeta) detailMeta.innerHTML=`<div class="row"><span>Brand</span><b>${ac.brand}</b></div><div class="row"><span>Country</span><b>${ac.country}</b></div><div class="row"><span>Year</span><b>${ac.year}</b></div><div class="row"><span>Version</span><b>${c.version||'—'}</b></div><div class="row"><span>Category</span><b>${c.category||'Race'}</b></div><div class="row"><span>Folder</span><b style="font-family:monospace;color:#93c5fd">${c.code}</b></div><div class="row"><span>Best / Avg</span><b>${c.best||'—'} / ${c.avg||'—'}</b></div>`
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
  const stability=stabilityInfo(c), stabilityEl=document.getElementById('detailStability')
  if(stabilityEl) stabilityEl.innerHTML=stability?`<span>Стабильность</span><b>${stability.text}</b><small>разница между средним и лучшим кругом</small>`:'<span>Стабильность</span><small>нужно лучшее и среднее время</small>'
  const historyEl=document.getElementById('detailHistory'), history=Array.isArray(c.recordHistory)?c.recordHistory:[]
  if(historyEl) historyEl.innerHTML=history.length?`<h3>История рекордов</h3><div class="history-list">${history.slice().reverse().map(item=>`<div class="history-row"><span>${item.at?new Date(item.at).toLocaleDateString('ru-RU'):''}</span><b>${item.time||'—'}</b><small>${item.previous?`было ${item.previous}`:'первый результат'}</small></div>`).join('')}</div>`:'<div class="history-empty">История улучшений появится после нового рекорда</div>'
 function showDetailIdx(i){ detailIdx=i; detailMain.src=ph[i]; detailCounter.textContent=`${i+1} / ${ph.length}`; detailThumbs.querySelectorAll('img').forEach((x,xi)=> x.classList.toggle('active', xi===i)) }
 if(ph.length){
  detailThumbs.innerHTML=ph.map((s,i)=> `<img src="${s}" class="${i===0?'active':''}" data-i="${i}">`).join('')
  detailThumbs.querySelectorAll('img').forEach(im=> im.onclick=()=> showDetailIdx(+im.dataset.i))
  showDetailIdx(0)
  $('#detailPrev').onclick=(e)=>{ e.stopPropagation(); showDetailIdx((detailIdx-1+ph.length)%ph.length) }
  $('#detailNext').onclick=(e)=>{ e.stopPropagation(); showDetailIdx((detailIdx+1)%ph.length) }
  let sx2=0; detailMain.addEventListener('touchstart',e=> sx2=e.touches[0].clientX, {passive:true}); detailMain.addEventListener('touchend',e=>{ const dx=e.changedTouches[0].clientX - sx2; if(Math.abs(dx)>40) showDetailIdx((detailIdx + (dx<0?1:-1) + ph.length)%ph.length) }, {passive:true})
 } else { detailMain.src=''; detailThumbs.innerHTML='<span style="color:#9aa3b8;font-size:12px">нет фото — добавь через Изм.</span>'; detailCounter.textContent=''}
    detail.classList.add('open'); setTimeout(()=> renderDetailChart(c), 50); setTimeout(()=> updateTelemetryBox(c), 80); document.body.style.overflow='hidden'; detail.dataset.cid=c.id
    loadTelemetrySidecar(c).then(loaded=>{
     if(loaded && detail.dataset.cid==c.id){ updateTelemetryBox(c); renderCharts(filtered()) }
    })
   // рейтинг общий по коду — после открытия чтобы элемент был видим
   setTimeout(()=>{
    const rd2=getRatingForCode(c.code)
    const starsEl2=document.getElementById('detailStars')
    if(starsEl2){ starsEl2.dataset.pending=''; renderStars(starsEl2, rd2.rating, true) }
    const revEl2=document.getElementById('detailReview'); if(revEl2) revEl2.value=rd2.review
   }, 100)
}
function closeDetail(){ detail.classList.remove('open'); document.body.style.overflow=''; if(detailChartInst) {detailChartInst.destroy(); detailChartInst=null} if(telemetryChartInst){ telemetryChartInst.destroy(); telemetryChartInst=null } }
 document.getElementById('detailReview')?.addEventListener('input',()=>{
  const status=document.getElementById('ratingSaveStatus')
  if(status) status.textContent='Изменения сохраняются...'
  clearTimeout(reviewSaveTimer)
  reviewSaveTimer=setTimeout(saveCurrentRating,700)
 })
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
let telemetryChartInst=null
function fmtLapSec(s){ if(s==null||isNaN(s)) return '—'; const m=Math.floor(s/60), sec=(s%60).toFixed(3); return `${m}:${String(sec).padStart(6,'0')}` }
function calcSpeed(vx,vy,vz){ return Math.sqrt(vx*vx+vy*vy+vz*vz)*3.6 }
function detectDelimiter(header){ if(header.includes('\t')) return '\t'; if(header.includes(';')) return ';'; return ',' }
function parseTelemetryText(text){
 const lines=text.trim().split(/\r?\n/); if(lines.length<2) throw new Error('Файл пустой')
 const delim=detectDelimiter(lines[0])
 const headers=lines[0].split(delim).map(s=>s.trim())
 const need=['binIndex','velocity_X','velocity_Y','velocity_Z','throttle','brake']
 for(const n of need){ if(!headers.includes(n)) throw new Error('Нет колонки '+n+' в CSV. Заголовки: '+headers.join(', ')) }
 const idx={}; headers.forEach((h,i)=> idx[h]=i)
 const hasXY = headers.includes('world_position_X') && headers.includes('world_position_Y')
 const hasXZ = headers.includes('world_position_X') && headers.includes('world_position_Z')
 // расширенные каналы для подписки — авто-детект
 const extHeaders=headers.filter(h=> /^(tyre_|brake_temp_|susp_pos_|rideHeight_|wheelSlip_|wheelLoad_|tyre_press_|tyre_temp|brake_temp)/.test(h))
 const extIdx=extHeaders.map(h=> idx[h])
 const rowsByLap=new Map()
 let trackLength=null, carId=null, trackId=null
 for(let i=1;i<lines.length;i++){
  if(!lines[i].trim()) continue
  const cols=lines[i].split(delim)
  if(cols.length < headers.length) continue
  const lapNum=cols[idx['lapNum']]||'0'
  const bin=+cols[idx['binIndex']]
  const vx=+cols[idx['velocity_X']], vy=+cols[idx['velocity_Y']], vz=+cols[idx['velocity_Z']]
  const thr=+cols[idx['throttle']], brk=+cols[idx['brake']]
  const ste=+cols[idx['steering']]||0
  const gear=+cols[idx['gear']]||0
  const rpm=+cols[idx['rpm']]||0
  const gforce=+cols[idx['gforce_Y']]||0
   const lap_time_raw = idx['lap_time']!=null ? cols[idx['lap_time']] : ''
   const lap_t=parseFloat(lap_time_raw)
   const pit = idx['pit_status']!=null ? (+cols[idx['pit_status']]||0) : 0
   const invalid = idx['lap_time_invalid']!=null ? (+cols[idx['lap_time_invalid']]||0) : 0
   if(!trackLength && idx['trackLength']!=null) trackLength=parseFloat(cols[idx['trackLength']])
   if(!carId && idx['carId']!=null) carId=cols[idx['carId']]
   if(!trackId && idx['trackId']!=null) trackId=cols[idx['trackId']]
   const speed=calcSpeed(vx,vy,vz)
   let wx=null, wz=null
   if(hasXY){ wx=parseFloat(cols[idx['world_position_X']]); wz=parseFloat(cols[idx['world_position_Y']]) }
   else if(hasXZ){ wx=parseFloat(cols[idx['world_position_X']]); wz=parseFloat(cols[idx['world_position_Z']]) }
  // соберем расширенные значения для этой точки
  let ext=null
  if(extHeaders.length){
   ext={}
   for(let ei=0; ei<extHeaders.length; ei++){
    const h=extHeaders[ei]; const v=parseFloat(cols[extIdx[ei]])
    ext[h]=isNaN(v)?null:Math.round(v*100)/100
   }
  }
   if(!rowsByLap.has(lapNum)) rowsByLap.set(lapNum, [])
   rowsByLap.get(lapNum).push({bin, speed, thr, brk, ste, gear, rpm, gforce, lap_t, wx, wz, ext, pit, invalid})
 }
  const laps=[]
  for(const [lapNum, pts] of rowsByLap.entries()){
   pts.sort((a,b)=>a.bin-b.bin)
   const valid=pts.filter(p=>!isNaN(p.lap_t)&&p.lap_t>=0)
    const maxT=valid.length? Math.max(...valid.map(p=>p.lap_t)) : null
    const hasPit = pts.some(p=> p.pit===1 || p.invalid===1)
    const isComplete = !hasPit && valid.length >= (trackLength ? trackLength*0.95 : 5000) && maxT!=null && maxT>30 && maxT<300
    laps.push({lapNum, points:pts, lapTime:maxT, isComplete, count:pts.length, validCount:valid.length})
  }
 laps.sort((a,b)=> +a.lapNum - +b.lapNum)
 const complete=laps.filter(l=>l.isComplete && l.lapTime!=null)
 let best=null
 if(complete.length) best=complete.slice().sort((a,b)=>a.lapTime-b.lapTime)[0]
 else if(laps.length) best=laps.slice().sort((a,b)=>(a.lapTime??9e12)-(b.lapTime??9e12))[0]
 // сектора — берем из data.json tracks.sectors или трети
 let sectorSplits=[Math.round((trackLength||5758)*0.333), Math.round((trackLength||5758)*0.666)]
 try{
  const tr=data.tracks.find(t=> (t.name||'').toLowerCase()===String(trackId||'').toLowerCase() || (String(trackId).toLowerCase()==='monza' && t.name==='Monza'))
  if(tr && Array.isArray(tr.sectors) && tr.sectors.length===2) sectorSplits=tr.sectors
 }catch(e){}
 function timeAt(points, dist){
  let bestIdx=0, bestD=Infinity
  for(let i=0;i<points.length;i++){ const d=Math.abs(points[i].bin - dist); if(d<bestD){bestD=d; bestIdx=i} }
  return points[bestIdx].lap_t
 }
 for(const l of complete){
  const t1=timeAt(l.points, sectorSplits[0]), t2=timeAt(l.points, sectorSplits[1])
  const s1=t1, s2=t2!=null&&t1!=null? t2-t1:null, s3=l.lapTime!=null&&t2!=null? l.lapTime-t2:null
  l.sectors={s1,s2,s3, s1Str: s1!=null?fmtLapSec(s1):'—', s2Str: s2!=null?fmtLapSec(s2):'—', s3Str: s3!=null?fmtLapSec(s3):'—'}
 }
 let sectorBests=null, idealTime=null
 if(complete.length){
  const s1Vals=complete.map(l=>l.sectors.s1).filter(v=>v!=null), s2Vals=complete.map(l=>l.sectors.s2).filter(v=>v!=null), s3Vals=complete.map(l=>l.sectors.s3).filter(v=>v!=null)
  const b1=s1Vals.length?Math.min(...s1Vals):null, b2=s2Vals.length?Math.min(...s2Vals):null, b3=s3Vals.length?Math.min(...s3Vals):null
  sectorBests={s1:b1,s2:b2,s3:b3, s1Str:b1!=null?fmtLapSec(b1):'—', s2Str:b2!=null?fmtLapSec(b2):'—', s3Str:b3!=null?fmtLapSec(b3):'—'}
  if(b1!=null&&b2!=null&&b3!=null){ idealTime=b1+b2+b3 }
 }
 return {carId, trackId, trackLength, laps, best, headers, extHeaders, sectorSplits, sectorBests, idealTime, idealTimeStr: idealTime!=null?fmtLapSec(idealTime):null}
}
function downsampleTrace(points, target=520){
 if(points.length <= target) return points
 const step=Math.ceil(points.length/target)
 const out=[]
 for(let i=0;i<points.length;i+=step) out.push(points[i])
 if(out[out.length-1].bin !== points[points.length-1].bin) out.push(points[points.length-1])
 return out
}
function buildTelemetryForSave(parsed){
 // храним только 1 лучший круг для этой машины на этой трассе — шаг 1м для плавности
 const lap=parsed.best
 if(!lap) return null
 const ds=downsampleTrace(lap.points, 6000)
 const hasMap = ds.some(p=> p.wx!=null && p.wz!=null && !isNaN(p.wx) && !isNaN(p.wz))
  // сектора лучшего круга
  let bestSectors=null
  if(parsed.sectorSplits && lap){
   const t1=(()=>{ let bi=0,bd=Infinity; for(let i=0;i<lap.points.length;i++){const d=Math.abs(lap.points[i].bin-parsed.sectorSplits[0]); if(d<bd){bd=d; bi=i}} return lap.points[bi].lap_t })()
   const t2=(()=>{ let bi=0,bd=Infinity; for(let i=0;i<lap.points.length;i++){const d=Math.abs(lap.points[i].bin-parsed.sectorSplits[1]); if(d<bd){bd=d; bi=i}} return lap.points[bi].lap_t })()
   const s1=t1, s2=t2!=null&&t1!=null?t2-t1:null, s3=lap.lapTime!=null&&t2!=null?lap.lapTime-t2:null
   bestSectors={s1,s2,s3, s1Str:s1!=null?fmtLapSec(s1):'—', s2Str:s2!=null?fmtLapSec(s2):'—', s3Str:s3!=null?fmtLapSec(s3):'—'}
  }
  let extData=undefined
  if(parsed.extHeaders && parsed.extHeaders.length){
   extData={}
   for(const h of parsed.extHeaders){
    extData[h]=ds.map(p=> p.ext && p.ext[h]!=null? p.ext[h] : null)
   }
  }
  return {
  carId: parsed.carId,
  trackId: parsed.trackId,
  trackLength: parsed.trackLength,
  bestLapNum: lap.lapNum,
  bestLapTime: lap.lapTime,
  bestLapTimeStr: fmtLapSec(lap.lapTime),
  sectorSplits: parsed.sectorSplits,
  sectorBests: parsed.sectorBests,
  idealTime: parsed.idealTime,
  idealTimeStr: parsed.idealTimeStr,
  bestSectors,
  trace: {
   dist: ds.map(p=>p.bin),
   speed: ds.map(p=> Math.round(p.speed*10)/10),
   throttle: ds.map(p=> Math.round(p.thr*100)/100),
   brake: ds.map(p=> Math.round(p.brk*100)/100),
   rpm: ds.map(p=> Math.round(p.rpm)),
   gear: ds.map(p=> p.gear),
   gforce: ds.map(p=> Math.round(p.gforce*1000)/1000),
   steer: ds.map(p=> p.ste!=null? Math.round(p.ste*100)/100 : 0),
   wx: hasMap ? ds.map(p=> p.wx!=null&&!isNaN(p.wx)? Math.round(p.wx*100)/100 : null) : undefined,
   wz: hasMap ? ds.map(p=> p.wz!=null&&!isNaN(p.wz)? Math.round(p.wz*100)/100 : null) : undefined,
   ext: extData
  }
 }
}
let stackedCharts=[]
function renderTelemetryChart(car){
 if(typeof Chart==='undefined') return
 const tel=car.telemetry; if(!tel||!tel.trace) return
 const trace=tel.trace
 // прореживание для скорости — 900 точек, шаг 1м храним для скруббера
 const DISPLAY=900
 const step=Math.max(1, Math.ceil(trace.dist.length/DISPLAY))
 const idxs=[]; for(let i=0;i<trace.dist.length;i+=step) idxs.push(i); if(idxs[idxs.length-1]!==trace.dist.length-1) idxs.push(trace.dist.length-1)
 const dist=idxs.map(i=>trace.dist[i])
 // уничтожаем старые
 stackedCharts.forEach(c=>{ try{c.destroy()}catch(e){}}); stackedCharts=[]
 const mkChart=(id, data, color, yOpts={})=>{
  const cv=document.getElementById(id); if(!cv) return null
  const ch=new Chart(cv,{
   type:'line',
   data:{ labels:dist, datasets:[{ data:data, borderColor:color, backgroundColor:color+'18', tension:.15, pointRadius:0, borderWidth:1.4, fill:false }]},
   options:{
    animation:false, responsive:true, maintainAspectRatio:false,
    interaction:{mode:'index', intersect:false},
    plugins:{ legend:{display:false}, tooltip:{enabled:false} },
    scales:{
     x:{ display: id==='chartSteer', grid:{color:'#1c2333', drawTicks:false}, ticks:{color:'#6b7280', font:{size:8}, maxRotation:45, maxTicksLimit:12} },
     y:{ grid:{color:'#1e293b'}, ticks:{color:'#9aa3b8', font:{size:9}}, ...yOpts }
    }
   }
  })
  stackedCharts.push(ch); return ch
 }
 // цвета как на скрине
 const g=idxs.map(i=>trace.gforce[i]), v=idxs.map(i=>trace.speed[i]), rpm=idxs.map(i=>trace.rpm[i]), gear=idxs.map(i=>trace.gear[i]), thr=idxs.map(i=>trace.throttle[i]*100), brk=idxs.map(i=>trace.brake[i]*100), steer=idxs.map(i=> (trace.steer!=null? trace.steer[i]*100 : (tel.trace.ext&&tel.trace.ext['steering']? tel.trace.ext['steering'][i]*100:0)) )
 mkChart('chartG', g, '#ff8c00', {min:-3, max:3})
 mkChart('chartV', v, '#e040fb', {min:0})
 mkChart('chartRpm', rpm, '#66bb6a', {min:0})
 mkChart('chartGear', gear, '#ffeb3b', {min:0, max:6, ticks:{stepSize:1}})
 mkChart('chartThr', thr, '#42a5f5', {min:0, max:100})
 mkChart('chartBrk', brk, '#ffa000', {min:0, max:100})
 mkChart('chartSteer', steer, '#ec49a6', {min:-60, max:60})
 tel._chartStep=step
 tel._stackIdxs=idxs
 const info=document.getElementById('telemetryLapInfo')
 if(info) info.textContent=`${tel.trackId||''} • лучший круг ${tel.bestLapTimeStr} • ${tel.trackLength? Math.round(tel.trackLength)+' м':''}`
 const stats=document.getElementById('telemetryStats')
 if(stats){
  const mx=Math.max(...trace.speed).toFixed(1)
  stats.textContent=`max ${mx} км/ч • точек ${trace.dist.length} • шаг ${step}м`
 }
 // бинд общего скруббера стека
 const stackScrub=document.getElementById('stackScrub')
 if(stackScrub){
  stackScrub.min=0; stackScrub.max=trace.dist.length-1; stackScrub.value=scrubIdx
  const sv=document.getElementById('stackScrubVal'); if(sv) sv.textContent=String(trace.dist[scrubIdx]||0)
  stackScrub.oninput=()=>{
   const idx=parseInt(stackScrub.value,10)
   if(window.updateScrubUI) updateScrubUI(car, idx)
  }
 }
}
function updateExtValues(car, idx){
 const box=document.getElementById('extBox'), grid=document.getElementById('extValues'), distInfo=document.getElementById('extDistInfo')
 if(!box||!grid) return
 const tel=car.telemetry; if(!tel||!tel.trace||!tel.trace.ext){ box.style.display='none'; return }
 box.style.display='block'
 if(distInfo) distInfo.textContent=String(tel.trace.dist[idx]??'')
 const ext=tel.trace.ext
 const wheels=['FL','FR','RL','RR']
 const rows=[
  {label:'Износ %', keys:['tyre_wear_0','tyre_wear_1','tyre_wear_2','tyre_wear_3'], fmt:v=> (v!=null? (v*100).toFixed(1)+'%':'—'), cls:v=> v>0.5?'color:#ef4444':''},
  {label:'Давление PSI', keys:['tyre_press_0','tyre_press_1','tyre_press_2','tyre_press_3'], fmt:v=> {
    if(v==null) return '—'
    // в CSV давление в Па (144364 ≈ 20.9 PSI), в игре PSI
    const psi = v>5000 ? v/6894.76 : v
    return psi.toFixed(1)+' PSI'
  }},
  {label:'Темп. ядра °C', keys:['tyre_tempCore_0','tyre_tempCore_1','tyre_tempCore_2','tyre_tempCore_3'], fmt:v=> v!=null? v.toFixed(1):'—'},
  {label:'Темп. внутр. °C', keys:['tyre_temp_I_0','tyre_temp_I_1','tyre_temp_I_2','tyre_temp_I_3'], fmt:v=> v!=null? Math.round(v):'—'},
  {label:'Тормоз °C', keys:['brake_temp_0','brake_temp_1','brake_temp_2','brake_temp_3'], fmt:v=> v!=null? Math.round(v):'—'},
  {label:'Подвеска', keys:['susp_pos_0','susp_pos_1','susp_pos_2','susp_pos_3'], fmt:v=> v!=null? v.toFixed(3):'—'},
  {label:'Пробуксовка', keys:['wheelSlip_0','wheelSlip_1','wheelSlip_2','wheelSlip_3'], fmt:v=> v!=null? v.toFixed(3):'—'},
 ]
 let html=`<table style="width:100%;border-collapse:collapse;font-size:11px"><thead><tr style="color:#6b7280"><th style="text-align:left;padding:4px">Параметр</th>${wheels.map(w=>`<th style="text-align:center;padding:4px">${w}</th>`).join('')}</tr></thead><tbody>`
 for(const r of rows){
  if(!r.keys.some(k=> ext[k] && ext[k][idx]!=null)) continue
  html+=`<tr><td style="padding:4px;color:#9aa3b8">${r.label}</td>`
  for(const k of r.keys){
   const v=ext[k]? ext[k][idx]:null
   const txt=v!=null? r.fmt(v):'—'
   html+=`<td style="text-align:center;font-family:monospace;padding:4px">${txt}</td>`
  }
  html+=`</tr>`
 }
 html+=`</tbody></table>`
 grid.innerHTML=html
}
function updateExtBox(car){
 const box=document.getElementById('extBox')
 if(!box) return
 const tel=car.telemetry; if(!tel||!tel.trace||!tel.trace.ext){ box.style.display='none'; return }
 box.style.display='block'
 updateExtValues(car, scrubIdx)
}
let trackMapZoom=1, scrubIdx=0, trackPanX=0, trackPanY=0, isDragging=false, dragStartX=0, dragStartY=0, dragBasePanX=0, dragBasePanY=0
function renderTrackMap(car, idx){
 const canvas=document.getElementById('trackMap'); if(!canvas) return
 // подгоняем canvas под реальный размер контейнера и центрируем
 const rect=canvas.getBoundingClientRect()
 const dpr=window.devicePixelRatio||1
 const W=Math.round(rect.width), H=Math.round(rect.height)
 if(canvas.width!==Math.round(W*dpr) || canvas.height!==Math.round(H*dpr)){
  canvas.width=Math.round(W*dpr); canvas.height=Math.round(H*dpr)
 }
 const ctx=canvas.getContext('2d'); ctx.setTransform(dpr,0,0,dpr,0,0)
 const tel=car.telemetry; if(!tel||!tel.trace) return
 const wx=tel.trace.wx, wz=tel.trace.wz
 if(!wx||!wz||wx.length!==wz.length){ ctx.clearRect(0,0,W,H); ctx.fillStyle='#9aa3b8'; ctx.font='12px monospace'; ctx.fillText('нет координат трассы в файле — загрузите CSV с world_position', 20, 30); return }
 const pts=wx.map((x,i)=> ({x,y:wz[i], thr:tel.trace.throttle[i], brk:tel.trace.brake[i]}))
 let minX=Math.min(...wx), maxX=Math.max(...wx), minZ=Math.min(...wz), maxZ=Math.max(...wz)
 // центрируем с отступом 28px + панорамирование
 const pad=28
 const spanX=maxX-minX||1, spanZ=maxZ-minZ||1
 const scaleX=(W-pad*2)/spanX, scaleZ=(H-pad*2)/spanZ
 const baseScale=Math.min(scaleX, scaleZ)
 const scale=baseScale * trackMapZoom
 const offX=(W - spanX*scale)/2 + trackPanX, offY=(H - spanZ*scale)/2 + trackPanY
 function proj(p){ return {x: offX + (p.x-minX)*scale, y: offY + (maxZ - p.y)*scale} }
 ctx.clearRect(0,0,W,H)
 ctx.fillStyle='#0a0e14'; ctx.fillRect(0,0,W,H)
 // draw segments with color by throttle/brake
 for(let i=0;i<pts.length-1;i++){
  const a=proj(pts[i]), b=proj(pts[i+1])
  const thr=pts[i].thr, brk=pts[i].brk
  let col='#ffeb3b' // yellow like screenshot default
  if(brk>0.1) col='#ff3b30'
  else if(thr<0.2) col='#1b8a3d' // green braking/off throttle
  else if(thr>0.8) col='#ffeb3b'
  else col='#ffeb3b'
  // small green dashes for braking zones as in screenshot
  if(brk>0.5) { ctx.strokeStyle='#0a7a2e'; ctx.lineWidth=5; ctx.setLineDash([6,6]) } else { ctx.strokeStyle=col; ctx.lineWidth=4; ctx.setLineDash([]) }
  ctx.beginPath(); ctx.moveTo(a.x,a.y); ctx.lineTo(b.x,b.y); ctx.stroke()
 }
 ctx.setLineDash([])
 // sector markers 1,2 — берем из телеметрии или трека, иначе трети
  const total=tel.trackLength||5758.66
  let sectors=tel.sectorSplits || [Math.round(total/3), Math.round(total*2/3)]
  if(!tel.sectorSplits){
   const tr=data.tracks.find(t=> (t.name||'').toLowerCase()===String(tel.trackId||'').toLowerCase())
   if(tr && Array.isArray(tr.sectors)) sectors=tr.sectors
  }
 sectors.forEach((d,i)=>{
  const nearestIdx = tel.trace.dist.reduce((bestIdx, val, idx2, arr)=> Math.abs(val-d)<Math.abs(arr[bestIdx]-d)?idx2:bestIdx, 0)
  const p=proj(pts[nearestIdx])
  ctx.strokeStyle='#ff8c00'; ctx.lineWidth=2; ctx.beginPath(); ctx.moveTo(p.x-8,p.y); ctx.lineTo(p.x+8,p.y); ctx.stroke()
  ctx.fillStyle='#fff'; ctx.font='10px monospace'; ctx.fillText(String(i+1), p.x+10, p.y-4)
 })
 // current position marker (scrub)
 if(typeof idx==='number' && idx>=0 && idx<pts.length){
  const p=proj(pts[idx])
  ctx.fillStyle='#ff8c00'; ctx.beginPath(); ctx.arc(p.x,p.y,6,0,Math.PI*2); ctx.fill()
  ctx.strokeStyle='#fff'; ctx.lineWidth=2; ctx.stroke()
  // small cross
  ctx.strokeStyle='#fff'; ctx.beginPath(); ctx.moveTo(p.x-4,p.y); ctx.lineTo(p.x+4,p.y); ctx.moveTo(p.x,p.y-4); ctx.lineTo(p.x,p.y+4); ctx.stroke()
 }
 // finish line
 if(pts.length){ const p0=proj(pts[0]); ctx.fillStyle='#fff'; ctx.fillRect(p0.x-6,p0.y-2,12,4) }
}
function renderScrubMini(car){
 const c=document.getElementById('scrubMini'); if(!c) return
 const ctx=c.getContext('2d'); const tel=car.telemetry; if(!tel) return
 const rect=c.getBoundingClientRect(); const dpr=window.devicePixelRatio||1
 if(c.width!==Math.round(rect.width*dpr) || c.height!==Math.round(rect.height*dpr)){ c.width=Math.round(rect.width*dpr); c.height=Math.round(rect.height*dpr); ctx.setTransform(dpr,0,0,dpr,0,0) }
 const W=rect.width, H=rect.height
 ctx.clearRect(0,0,W,H)
 const n=tel.trace.dist.length
 const step=Math.max(1, Math.ceil(n/W))
 for(let i=0;i<n;i+=step){
  const thr=tel.trace.throttle[i], brk=tel.trace.brake[i]
  let col='#ffeb3b'
  if(brk>0.1) col='#0a7a2e'
  ctx.fillStyle=col
  const x=Math.round(i/n*W), w=Math.max(1, Math.round(step/n*W))
  ctx.fillRect(x,0,w,H)
 }
 const x=Math.round(scrubIdx/n*W)
 ctx.fillStyle='#ff8c00'; ctx.fillRect(x-1,0,2,H)
}
function updateScrubUI(car, idx){
 const tel=car.telemetry; if(!tel) return
 if(idx<0) idx=0; if(idx>=tel.trace.dist.length) idx=tel.trace.dist.length-1
 scrubIdx=idx
  const dist=tel.trace.dist[idx]
  const el=document.getElementById('trackScrub'); if(el){ el.min=0; el.max=tel.trace.dist.length-1; el.value=idx; document.getElementById('scrubVal').textContent=String(dist); document.getElementById('scrubMax').textContent=String(Math.round(tel.trackLength||5758)) }
  const extEl=document.getElementById('extScrub'); if(extEl){ extEl.min=0; extEl.max=tel.trace.dist.length-1; extEl.value=idx; const ev=document.getElementById('extScrubVal'); if(ev) ev.textContent=String(dist) }
 const pvG=document.getElementById('pvG'), pvThr=document.getElementById('pvThr'), pvBrk=document.getElementById('pvBrk')
 if(pvG) pvG.textContent=(tel.trace.gforce[idx]??0).toFixed(3)
 if(pvThr) pvThr.textContent=((tel.trace.throttle[idx]??0)*100).toFixed(1)+' %'
 if(pvBrk) pvBrk.textContent=((tel.trace.brake[idx]??0)*100).toFixed(1)+' %'
 const tvTrack=document.getElementById('tvTrack'), tvVeh=document.getElementById('tvVehicle')
 if(tvTrack) tvTrack.textContent='Track: '+(tel.trackId||'monza')
 if(tvVeh) tvVeh.textContent='Vehicle: '+(tel.carId||car.code)
 renderTrackMap(car, idx)
 renderScrubMini(car)
 if(tel.trace.ext) updateExtValues(car, idx)
 // бейджи стека как на скрине
 const vG=document.getElementById('valGStack'), vV=document.getElementById('valVStack'), vRpm=document.getElementById('valRpmStack'), vGear=document.getElementById('valGearStack'), vThr=document.getElementById('valThrStack'), vBrk=document.getElementById('valBrkStack'), vSteer=document.getElementById('valSteerStack')
 if(vG) vG.textContent=(tel.trace.gforce[idx]??0).toFixed(3)
 if(vV) vV.textContent=(tel.trace.speed[idx]??0).toFixed(1)+' Km/h'
 if(vRpm) vRpm.textContent=Math.round(tel.trace.rpm[idx]??0)
 if(vGear) vGear.textContent=String(tel.trace.gear[idx]??0)
 if(vThr) vThr.textContent=((tel.trace.throttle[idx]??0)*100).toFixed(1)+' %'
 if(vBrk) vBrk.textContent=((tel.trace.brake[idx]??0)*100).toFixed(1)+' %'
 if(vSteer){
  const sv=tel.trace.steer!=null? tel.trace.steer[idx] : (tel.trace.ext&&tel.trace.ext['steering']? tel.trace.ext['steering'][idx]:0)
  vSteer.textContent=(sv!=null? (sv*100).toFixed(1):'0.0')+' %'
 }
 const stackScrub=document.getElementById('stackScrub'); if(stackScrub){ stackScrub.value=idx; const sv2=document.getElementById('stackScrubVal'); if(sv2) sv2.textContent=String(tel.trace.dist[idx]??idx) }
 // подсветка всех стеков
 if(stackedCharts.length){
  const step=tel._chartStep||1
  const chartIdx=Math.round(idx/step)
  stackedCharts.forEach(ch=>{
   const maxIdx=ch.data.labels.length-1
   const ci=Math.min(chartIdx, maxIdx)
   ch.setActiveElements([{datasetIndex:0, index:ci}])
   ch.update()
  })
 } else if(telemetryChartInst){
  const step=tel._chartStep||1
  const chartIdx=Math.round(idx/step)
  const maxChartIdx=telemetryChartInst.data.labels.length-1
  const ci=Math.min(chartIdx, maxChartIdx)
  telemetryChartInst.setActiveElements([{datasetIndex:0, index:ci}])
  telemetryChartInst.update()
 }
}
let scrubRaf=null, trackRaf=null
function bindScrub(car){
 const el=document.getElementById('trackScrub'), prev=document.getElementById('scrubPrev'), next=document.getElementById('scrubNext'), zin=document.getElementById('tvZoomIn'), zout=document.getElementById('tvZoomOut')
 if(!el) return
 const scheduleScrub=(idx)=>{
   if(scrubRaf) cancelAnimationFrame(scrubRaf)
   scrubRaf=requestAnimationFrame(()=>{ scrubRaf=null; updateScrubUI(car, idx) })
  }
  el.oninput=()=> scheduleScrub(parseInt(el.value,10))
  const extScrubEl=document.getElementById('extScrub'); if(extScrubEl) extScrubEl.oninput=()=> scheduleScrub(parseInt(extScrubEl.value,10))
 if(prev) prev.onclick=()=> updateScrubUI(car, scrubIdx-1)
 if(next) next.onclick=()=> updateScrubUI(car, scrubIdx+1)
 if(zin) zin.onclick=()=>{ trackMapZoom=Math.min(2.5, trackMapZoom+0.2); renderTrackMap(car, scrubIdx) }
 if(zout) zout.onclick=()=>{ trackMapZoom=Math.max(0.6, trackMapZoom-0.2); renderTrackMap(car, scrubIdx) }
 const cmap=document.getElementById('trackMap')
 if(cmap){
  cmap.style.cursor='grab'
  const getNearest=(clientX, clientY)=>{
   const rect=cmap.getBoundingClientRect()
   const x=clientX-rect.left, y=clientY-rect.top
   const tel=car.telemetry; if(!tel||!tel.trace.wx) return null
   const wx=tel.trace.wx, wz=tel.trace.wz
   let minX=Math.min(...wx), maxX=Math.max(...wx), minZ=Math.min(...wz), maxZ=Math.max(...wz)
   const W=rect.width, H=rect.height, pad=28
   const spanX=maxX-minX||1, spanZ=maxZ-minZ||1
   const baseScale=Math.min((W-pad*2)/spanX, (H-pad*2)/spanZ)
   const scale=baseScale * trackMapZoom
   const offX=(W - spanX*scale)/2 + trackPanX, offY=(H - spanZ*scale)/2 + trackPanY
   let best=0, bestD=Infinity
   for(let i=0;i<wx.length;i++){
    const px=offX+(wx[i]-minX)*scale, py=offY+(maxZ-wz[i])*scale
    const dx=px - x, dy=py - y
    const d=dx*dx+dy*dy; if(d<bestD){bestD=d; best=i}
   }
   return best
  }
  let moved=false
  cmap.onmousedown=(e)=>{
   isDragging=true; moved=false; dragStartX=e.clientX; dragStartY=e.clientY; dragBasePanX=trackPanX; dragBasePanY=trackPanY; cmap.style.cursor='grabbing'; e.preventDefault()
  }
  window.addEventListener('mousemove', (e)=>{
   if(!isDragging) return
   const dx=e.clientX-dragStartX, dy=e.clientY-dragStartY
   if(Math.abs(dx)>2||Math.abs(dy)>2) moved=true
   trackPanX=dragBasePanX+dx; trackPanY=dragBasePanY+dy
   if(trackRaf) return
   trackRaf=requestAnimationFrame(()=>{ trackRaf=null; renderTrackMap(car, scrubIdx) })
  })
  window.addEventListener('mouseup', (e)=>{
   if(!isDragging) return
   isDragging=false; cmap.style.cursor='grab'
   if(!moved){
    const idx=getNearest(e.clientX, e.clientY)
    if(idx!=null) updateScrubUI(car, idx)
   }
  })
  cmap.addEventListener('touchstart', (e)=>{
   const t=e.touches[0]; isDragging=true; moved=false; dragStartX=t.clientX; dragStartY=t.clientY; dragBasePanX=trackPanX; dragBasePanY=trackPanY
  }, {passive:true})
  cmap.addEventListener('touchmove', (e)=>{
   if(!isDragging) return
   const t=e.touches[0]; const dx=t.clientX-dragStartX, dy=t.clientY-dragStartY
   if(Math.abs(dx)>2||Math.abs(dy)>2) moved=true
   trackPanX=dragBasePanX+dx; trackPanY=dragBasePanY+dy
   if(trackRaf) return
   trackRaf=requestAnimationFrame(()=>{ trackRaf=null; renderTrackMap(car, scrubIdx) })
  }, {passive:true})
  cmap.addEventListener('touchend', (e)=>{
   if(!isDragging) return
   isDragging=false
   if(!moved && e.changedTouches[0]){
    const idx=getNearest(e.changedTouches[0].clientX, e.changedTouches[0].clientY)
    if(idx!=null) updateScrubUI(car, idx)
   }
  })
  cmap.addEventListener('wheel', (e)=>{
   e.preventDefault()
   const delta = e.deltaY>0 ? 0.9 : 1.1
   trackMapZoom=Math.min(3, Math.max(0.5, trackMapZoom*delta))
   renderTrackMap(car, scrubIdx)
  }, {passive:false})
  cmap.ondblclick=()=>{
   trackPanX=0; trackPanY=0; trackMapZoom=1; renderTrackMap(car, scrubIdx)
  }
 }
 // клик по любому из стеков — синхрон
  ;['chartG','chartV','chartRpm','chartGear','chartThr','chartBrk','chartSteer'].forEach(id=>{
   const cv=document.getElementById(id)
   if(!cv) return
   cv.style.cursor='crosshair'
   cv.onclick=(e)=>{
    const tel=car.telemetry; if(!tel) return
    const rect=cv.getBoundingClientRect()
    const ratio=(e.clientX-rect.left)/rect.width
    const idx=Math.round(ratio*(tel.trace.dist.length-1))
    updateScrubUI(car, idx)
   }
  })
}
function renderSectorTable(car){
 const box=document.getElementById('sectorBox'), tbl=document.getElementById('sectorTable'), info=document.getElementById('sectorSplitsInfo')
 if(!box||!tbl) return
 const tel=car.telemetry; if(!tel){ box.style.display='none'; return }
 const splits=tel.sectorSplits || tel.sectorSplits===0 ? tel.sectorSplits : null
 if(info && tel.sectorSplits) info.textContent=tel.sectorSplits.map(v=>Math.round(v)+'м').join(' / ') + ` • длина ${Math.round(tel.trackLength||0)}м`
 const best=tel.bestSectors, ideal=tel.sectorBests, idealTime=tel.idealTimeStr
 const cumIdeal=tel.cumIdealStr || idealTime
 const cumSectors=tel.cumSectorBests || ideal
 // also show cumulative ideal if exists
 const rows=[]
 if(best){
  rows.push(`<tr><td style="color:#9aa3b8">Лучший круг <b style="color:#10b981">${tel.bestLapTimeStr}</b></td><td style="text-align:right;font-family:monospace">${best.s1Str}</td><td style="text-align:right;font-family:monospace">${best.s2Str}</td><td style="text-align:right;font-family:monospace">${best.s3Str}</td></tr>`)
 }
 if(ideal){
  rows.push(`<tr><td style="color:#9aa3b8">Идеальный (в файле) <b style="color:#93c5fd">${idealTime||'—'}</b></td><td style="text-align:right;font-family:monospace;color:#93c5fd">${ideal.s1Str}</td><td style="text-align:right;font-family:monospace;color:#93c5fd">${ideal.s2Str}</td><td style="text-align:right;font-family:monospace;color:#93c5fd">${ideal.s3Str}</td></tr>`)
 }
 if(cumSectors && cumSectors!==ideal && tel.cumIdealStr){
  rows.push(`<tr><td style="color:#9aa3b8">Идеальный накопительный <b style="color:#f59e0b">${tel.cumIdealStr}</b></td><td style="text-align:right;font-family:monospace;color:#f59e0b">${cumSectors.s1Str}</td><td style="text-align:right;font-family:monospace;color:#f59e0b">${cumSectors.s2Str}</td><td style="text-align:right;font-family:monospace;color:#f59e0b">${cumSectors.s3Str}</td></tr>`)
 }
 if(!rows.length){ box.style.display='none'; return }
 box.style.display='block'
 tbl.innerHTML=`<table style="width:100%;border-collapse:collapse;font-size:12px"><thead><tr style="color:#6b7280;font-size:10px;text-transform:uppercase"><th style="text-align:left;padding:4px 6px">Круг</th><th style="text-align:right">S1</th><th style="text-align:right">S2</th><th style="text-align:right">S3</th></tr></thead><tbody>${rows.join('')}</tbody></table>`
}
function updateTelemetryBox(car){
 const box=document.getElementById('telemetryBox')
 if(!box) return
 if(car.telemetry && car.telemetry.trace){
  box.style.display='block'
  setTimeout(()=> { renderTelemetryChart(car); renderTrackMap(car, 0); renderScrubMini(car); bindScrub(car); updateScrubUI(car, Math.round(car.telemetry.trace.dist.length*0.06)); renderSectorTable(car); updateExtBox(car); }, 80)
 } else {
  box.style.display='none'
  if(telemetryChartInst){ try{telemetryChartInst.destroy()}catch(e){}; telemetryChartInst=null }
  stackedCharts.forEach(c=>{ try{c.destroy()}catch(e){}}); stackedCharts=[]
  const sb=document.getElementById('sectorBox'); if(sb) sb.style.display='none'
  const eb=document.getElementById('extBox'); if(eb) eb.style.display='none'
 }
}
document.addEventListener('click', async (e)=>{
 if(e.target && e.target.id==='editSectorsBtn'){
  if(!requireFile()) return
  const car=getCars().find(x=>x.id===+detail.dataset.cid); if(!car) return
  const tr=getTrack()
  const cur=(tr.sectors||[Math.round((car.telemetry?.trackLength||5758)*0.333), Math.round((car.telemetry?.trackLength||5758)*0.666)]).join(',')
  const inp=prompt('Границы секторов S1,S2 в метрах (через запятую), напр. 1917,3835 для Монцы:', cur)
  if(!inp) return
  const parts=inp.split(',').map(s=>parseInt(s.trim(),10)).filter(n=>!isNaN(n))
  if(parts.length!==2 || parts[0]<=0 || parts[1]<=parts[0] || parts[1]>= (car.telemetry?.trackLength||6000)){ alert('Нужно 2 числа S1<S2<длина трассы'); return }
  tr.sectors=parts
  await save(); renderSectorTable(car); renderTrackMap(car, scrubIdx); alert('Сектора сохранены — для пересчета идеального круга перезагрузите телеметрию этого авто')
 }
})
$('#detailClose').onclick=closeDetail
detail.addEventListener('click',e=>{ if(e.target===detail) closeDetail() })
document.addEventListener('keydown',e=>{ if(e.key==='Escape'&&detail.classList.contains('open')) closeDetail() })
$('#detailEdit').onclick=()=>{ if(!requireFile()) return; const id=+detail.dataset.cid; closeDetail(); const cc=getCars().find(x=>x.id===id); openDlg(cc) }
$('#detailAc').onclick=async()=>{
 if(!requireFile()) return
 const id=+detail.dataset.cid; const c=getCars().find(x=>x.id===id); if(!c) return
 const tryDirPicker=async()=>{
  if(window.showDirectoryPicker){
   try{
    const dirHandle=await window.showDirectoryPicker({mode:'read'})
    const code=dirHandle.name
    let fileHandle=null
    try{ const uiDir=await dirHandle.getDirectoryHandle('ui'); fileHandle=await uiDir.getFileHandle('ui_car.json') }catch{ fileHandle=await dirHandle.getFileHandle('ui_car.json') }
    const file=await fileHandle.getFile(); const text=await file.text()
    return {code, text}
   }catch(e){ if(e.name==='AbortError') throw e; return null }
  }
  return null
 }
  let codeHint=null, jsonText=null
  try{
   const dirRes=await tryDirPicker()
   if(dirRes){ codeHint=dirRes.code; jsonText=dirRes.text }
  }catch(e){ if(e.name==='AbortError') return }
  if(!jsonText){
   const inp=document.createElement('input'); inp.type='file'; inp.accept='.json'
   const picked=await new Promise(res=>{
    inp.onchange=async()=>{ const f=inp.files[0]; if(!f) res(null); else { const t=await f.text(); const hint=f.webkitRelativePath? f.webkitRelativePath.split('/').slice(-3,-1)[0]:null; res({text:t, hint}) } }
    inp.click()
   })
   if(!picked) return
   jsonText=picked.text; codeHint=picked.hint
  }
  const ptxtUpd=document.getElementById('dlgPullAcText'); if(ptxtUpd) ptxtUpd.textContent=codeHint? codeHint+'/ui_car.json' : 'Файл выбран'
  try{
   const j=parseJsonLenient(jsonText)
  const specs=j.specs||{}
  const getVal=(obj,...keys)=>{ for(const k of keys){ if(obj[k]!=null && obj[k]!=='') return obj[k]; const lk=k.toLowerCase(); for(const jk of Object.keys(obj)){ if(jk.toLowerCase()===lk && obj[jk]!=='') return obj[jk] } } return null }
  c.brand=j.brand||j.Brand||c.brand; c.name=j.name||c.name; c.desc=j.description||c.desc
   const hpVal=getVal(j,'bhp','power') ?? getVal(specs,'bhp','power'); if(hpVal!=null) c.hp=Math.round(parseFloat(String(hpVal))||c.hp)
    const tqVal=getVal(j,'torque') ?? getVal(specs,'torque'); if(tqVal!=null) c.nm=Math.round(parseFloat(String(tqVal))||c.nm)
    const kgVal=getVal(j,'weight','mass','kerbWeight','totalWeight') ?? getVal(specs,'weight','mass','kerbWeight','totalWeight'); if(kgVal!=null) c.kg=Math.round(parseFloat(String(kgVal))||c.kg)
    const tags=j.tags||[]; let driveVal=null; if(tags.includes('rwd')) driveVal='Задний'; else if(tags.includes('awd')) driveVal='Полный'; else if(tags.includes('fwd')) driveVal='Передний'; if(driveVal) c.drive=driveVal
    c.year=j.year||c.year; c.country=j.country||c.country; c.version=j.version||c.version; c.category=j.category||j.class||c.category; c.author=j.author||c.Author||c.author; c.topSpeed=j.topSpeed||c.topSpeed
    await save(); render(); openDetail(id); alert('Данные из ui_car.json подтянуты: bhp→'+(getVal(j,'bhp','power') ?? getVal(specs,'bhp','power') ?? '?')+' л.с., torque→'+(getVal(j,'torque') ?? getVal(specs,'torque') ?? '?')+' Нм, weight→'+(getVal(j,'weight') ?? getVal(specs,'weight') ?? '?')+' кг'+(driveVal?`, привод→${driveVal}`:''))
 }catch(e){ alert('Не удалось прочитать ui_car.json: '+e.message)}
}
const telemetryFileEl=document.getElementById('telemetryFile')
const detailImportBtn=document.getElementById('detailImportTelemetry')
if(detailImportBtn && telemetryFileEl){
  detailImportBtn.onclick=()=>{ if(!requireFile()) return; telemetryFileEl.click() }
  telemetryFileEl.onchange=async()=>{
   const f=telemetryFileEl.files[0]; if(!f) return
   const id=+detail.dataset.cid; const c=getCars().find(x=>x.id===id); if(!c) return
   if(dataStorageMode==='light'){
    alert('Для сохранения новой полной телеметрии подключите data.json или data.json.gz. В data_light.json доступны уже сохраненные telemetry sidecar-файлы.')
    telemetryFileEl.value=''
    return
   }
   try{
   const text=await f.text()
   const parsed=parseTelemetryText(text)
   if(parsed.carId && parsed.carId !== c.code){
    if(!confirm(`В файле carId=${parsed.carId}, а у авто код=${c.code}. Импортировать всё равно?`)) { telemetryFileEl.value=''; return }
   }
   const oldCumCount = (c.telemetry && typeof c.telemetry.cumCount==='number') ? c.telemetry.cumCount : null
   const oldCumSum = (c.telemetry && typeof c.telemetry.cumSum==='number') ? c.telemetry.cumSum : null
    const tel=buildTelemetryForSave(parsed)
    if(!tel) throw new Error('Не удалось построить телеметрию')
    const bestStr=tel.bestLapTimeStr
    const previousBestText=c.best||null
    const previousBest=parseTime(c.best)
    const newRecord=tel.bestLapTime!=null && (previousBest==null || parseTime(bestStr)<previousBest)
    const isBetter = !c.best || c.best.trim()==='`' || c.best.trim()==='' || parseTime(c.best)==null || (tel.bestLapTime && parseTime(bestStr) < parseTime(c.best)) || !c.telemetry
   if(isBetter) c.best=bestStr
   // накопительное среднее/идеальный — считаем всегда, даже если файл медленнее
   const complete = parsed.laps.filter(l=>l.isComplete && l.lapTime!=null)
   let newCumCount=null, newCumSum=null, newCumAvgStr=null, newCumSB=null, newCumIdeal=null, newCumIdealStr=null
   if(complete.length){
    const sumSec = complete.reduce((s,l)=>s+l.lapTime,0)
    let cumCount = complete.length, cumSum = sumSec
    if(oldCumCount!=null && oldCumSum!=null){ cumCount+=oldCumCount; cumSum+=oldCumSum }
    const cumAvg=cumSum/cumCount
    c.avg=fmtLapSec(cumAvg)
    newCumCount=cumCount; newCumSum=cumSum; newCumAvgStr=c.avg
    tel.cumCount=cumCount; tel.cumSum=cumSum; tel.cumAvgStr=c.avg
    tel.lastFileComplete=complete.length; tel.lastFileAvgStr=fmtLapSec(sumSec/complete.length)
   } else if(oldCumCount!=null && oldCumSum!=null){
    tel.cumCount=oldCumCount; tel.cumSum=oldCumSum; tel.cumAvgStr=fmtLapSec(oldCumSum/oldCumCount)
    newCumCount=oldCumCount; newCumSum=oldCumSum; newCumAvgStr=tel.cumAvgStr
   }
   if(parsed.sectorBests && parsed.sectorBests.s1!=null){
    const curBest=parsed.sectorBests
    let cumSB={...curBest}, cumIdeal=parsed.idealTime
    const oldSB=c.telemetry?.cumSectorBests || c.telemetry?.sectorBests
    if(oldSB && oldSB.s1!=null){
     cumSB.s1=Math.min(oldSB.s1, curBest.s1); cumSB.s2=Math.min(oldSB.s2, curBest.s2); cumSB.s3=Math.min(oldSB.s3, curBest.s3)
     cumSB.s1Str=fmtLapSec(cumSB.s1); cumSB.s2Str=fmtLapSec(cumSB.s2); cumSB.s3Str=fmtLapSec(cumSB.s3)
     cumIdeal=cumSB.s1+cumSB.s2+cumSB.s3
    }
    tel.cumSectorBests=cumSB; tel.cumIdeal=cumIdeal; tel.cumIdealStr=cumIdeal!=null?fmtLapSec(cumIdeal):null
    newCumSB=cumSB; newCumIdeal=cumIdeal; newCumIdealStr=tel.cumIdealStr
   } else if(c.telemetry?.cumSectorBests){
    tel.cumSectorBests=c.telemetry.cumSectorBests; tel.cumIdeal=c.telemetry.cumIdeal; tel.cumIdealStr=c.telemetry.cumIdealStr
    newCumSB=tel.cumSectorBests; newCumIdeal=tel.cumIdeal; newCumIdealStr=tel.cumIdealStr
   }
    if(isBetter){
     c.telemetry=tel
   } else {
    // файл медленнее — траекторию лучшего не трогаем, только накопительные поля обновляем
    if(c.telemetry){
     if(newCumCount!=null){ c.telemetry.cumCount=newCumCount; c.telemetry.cumSum=newCumSum; c.telemetry.cumAvgStr=newCumAvgStr; c.telemetry.lastFileComplete=tel.lastFileComplete; c.telemetry.lastFileAvgStr=tel.lastFileAvgStr }
     if(newCumSB){ c.telemetry.cumSectorBests=newCumSB; c.telemetry.cumIdeal=newCumIdeal; c.telemetry.cumIdealStr=newCumIdealStr }
    } else {
     c.telemetry=tel
     }
    }
    if(newRecord) addRecordHistory(c,previousBest,previousBestText)
    if(await save()){ render(); openDetail(id); if(newRecord) celebrateNewRecord(c) }
   const cumInfo = complete.length ? ` • среднее накопительное ${c.avg} по ${tel.cumCount} кругам ( +${complete.length} из файла)` : ''
   alert(`Телеметрия сохранена: из ${parsed.laps.length} кругов взят только лучший ${tel.bestLapTimeStr} — он теперь на сайте для этой машины на этой трассе${cumInfo}`)
  }catch(e){ alert('Ошибка импорта телеметрии: '+e.message); console.error(e) }
  telemetryFileEl.value=''
 }
}
const telClear=document.getElementById('telemetryClear')
if(telClear){
 telClear.onclick=async()=>{
  if(!requireFile()) return
  const id=+detail.dataset.cid; const c=getCars().find(x=>x.id===id); if(!c) return
  if(!c.telemetry) return
  if(!confirm('Удалить телеметрию для этого авто?')) return
  delete c.telemetry
  if(telemetryChartInst){ telemetryChartInst.destroy(); telemetryChartInst=null }
  await save(); render(); openDetail(id)
 }
}
window.openDetail=openDetail
let chartTime=null, chartScatter=null
function fmtSec(ms){ if(ms==null) return '—'; const s=ms/1000, m=Math.floor(s/60), sec=(s%60).toFixed(3); return `${m}:${String(sec).padStart(6,'0')}` }
function renderCharts(arr){
  const sorted=[...arr].filter(c=>parseTime(c.best)!=null).sort((a,b)=>parseTime(a.best)-parseTime(b.best))
  const labels=sorted.map(c=>c.name)
  const timesSec=sorted.map(c=>parseTime(c.best)/1000)
  const carIds=sorted.map(c=>c.id)
  const scatterData=arr.filter(c=>c.telemetry && c.telemetry.idealTime && c.telemetry.bestLapTime).map(c=>({x:c.telemetry.idealTime, y:c.telemetry.bestLapTime, label:c.name, carId:c.id, bestStr:c.telemetry.bestLapTimeStr, idealStr:c.telemetry.idealTimeStr}))
  // для машин без телеметрии — пусто, покажет только с телеметрией
  if(typeof Chart==='undefined') return
  const ctx1=document.getElementById('chartTime'), ctx2=document.getElementById('chartScatter')
  if(!ctx1||!ctx2) return
  if(chartTime) chartTime.destroy()
  if(chartScatter) chartScatter.destroy()
  Chart.defaults.color='#9aa3b8'; Chart.defaults.borderColor='#1c2333'
   chartTime=new Chart(ctx1,{type:'bar', data:{labels, datasets:[{label:'Лучший круг (сек)', data:timesSec, backgroundColor:labels.map((_,i)=> i===0?'#10b981':'#334155'), borderRadius:6}]}, options:{indexAxis:'y', responsive:true, onClick:(event,elements)=>{ const el=elements[0]; if(el) openDetail(carIds[el.index]) }, onHover:(event,elements)=>{ if(event.native) event.native.target.style.cursor=elements.length?'pointer':'default' }, plugins:{legend:{display:false}, tooltip:{callbacks:{label:c=> ` ${c.raw.toFixed(3)} сек (${fmtSec(c.raw*1000)})`}}}, scales:{x:{grid:{color:'#162033'}}, y:{grid:{display:false}}}}})
  // диагональ y=x для идеала
  const allX=scatterData.map(d=>d.x), allY=scatterData.map(d=>d.y)
  const minVal=Math.min(...allX, ...allY, 60), maxVal=Math.max(...allX, ...allY, 70)
  const diag=[{x:minVal, y:minVal},{x:maxVal, y:maxVal}]
  chartScatter=new Chart(ctx2,{type:'scatter', data:{datasets:[
    {label:'Авто', data:scatterData, backgroundColor:'#ef4444', pointRadius:6, pointHoverRadius:8},
    {label:'Идеал', data:diag, showLine:true, borderColor:'#334155', borderDash:[6,4], pointRadius:0, fill:false}
   ]}, options:{responsive:true, onClick:(event,elements)=>{ const el=elements[0]; if(el && el.datasetIndex===0) openDetail(scatterData[el.index].carId) }, onHover:(event,elements)=>{ if(event.native) event.native.target.style.cursor=elements.some(el=>el.datasetIndex===0)?'pointer':'default' }, plugins:{tooltip:{callbacks:{label:c=> c.datasetIndex===0 ? ` ${c.raw.label}: идеал ${c.raw.x.toFixed(3)}с / лучший ${c.raw.y.toFixed(3)}с` : ' диагональ'}}}, scales:{x:{title:{display:true,text:'Идеальный круг (сек)'}, grid:{color:'#162033'}}, y:{title:{display:true,text:'Лучший круг (сек)'}, grid:{color:'#162033'}}}}})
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
       ${c.telemetry?`<span class="telemetry-badge">Телеметрия</span>`:''}
     </div>
     <div class="card-body">
      <div class="card-title"><b>${c.name}</b><span class="diff ${diff===0?'leader':'other'}">${diff!=null?fmtDiff(diff):''}</span></div>
     <span class="code">${c.code}</span> ${c.telemetry?`<span style="font-size:10px;color:#10b981;border:1px solid #10b981;padding:2px 6px;border-radius:999px">1:${c.telemetry.bestLapTimeStr.split(':')[1]||''} ✓</span>`:''}
      ${c.rating? `<div class="card-rating">${'★'.repeat(c.rating)}${'☆'.repeat(5-c.rating)} <span>${c.rating}/5</span>${c.review? `<div title="${c.review.replace(/"/g,'&quot;')}">${c.review.slice(0,70)}${c.review.length>70?'…':''}</div>`:''}</div>`:''}
    <div class="meta"><span><b>${c.hp||'—'}</b> л.с.</span><span><b>${c.kg||'—'}</b> кг</span><span><b>${kgph(c.hp,c.kg)||'—'}</b> кг/л.с.</span><span>${c.drive||''}</span></div>
     <div class="time">${c.best||'—'} <small>best</small> <span style="color:#475569">/</span> ${c.avg||'—'} <small>avg</small></div>
    <div class="card-actions"><button class="ghost" onclick="edit(${c.id})">Изм.</button><button class="ghost compare-select ${compareIds.includes(c.id)?'selected':''}" onclick="toggleCompare(${c.id})">${compareIds.includes(c.id)?'Выбрано':'Сравнить'}</button><button onclick="del(${c.id})">Удалить</button></div>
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
  renderCompareBar()
 }
window.edit=id=>{ if(!requireFile()) return; const c=getCars().find(x=>x.id===id); openDlg(c); }
window.dup=async id=>{ if(!requireFile()) return; const c=getCars().find(x=>x.id===id); const n={...c,id:Date.now(),name:c.name+' copy'}; getCars().push(n); await save(); render() }
window.del=async id=>{ if(!requireFile()) return; if(!confirm('Удалить?')) return; const t=getTrack(); t.cars=t.cars.filter(c=>c.id!==id); await save(); render() }
restoreFileData().then(()=>{ render() })
