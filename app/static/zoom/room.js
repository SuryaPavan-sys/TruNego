(()=>{
const cinema=$('#cinema'),stage=$('#stage'),skip=$('#skip'),start=$('#start')
const actors=Array.from(stage.querySelectorAll('canvas'),(canvas,i)=>({canvas,draw:makeActor(canvas,i)}))
const motion=matchMedia('(prefers-reduced-motion: reduce)')
const create=start.onclick
let raf,origin,finished=false
const clamp=x=>Math.min(1,Math.max(0,x))
const ease=x=>{x=clamp(x);return x*x*x*(x*(x*6-15)+10)}
// Keep the captions outside the magnified WebGL layer to retain crisp type.
const labels=[document.getElementById('buyer'),document.getElementById('seller')]
labels.forEach(el=>cinema.append(el))
const chairs=Array.from(document.querySelectorAll('#chairs use'))
// Zoom toward the speaker, then return to the two-shot between turns.
function frameSpeaker(entry,phase){
 const active=entry&&!motion.matches
 const strength=active?ease(phase/.32)*ease((1-phase)/.28):0
 const drift=.95+.1*phase
 const portrait=innerHeight>innerWidth*1.22
 const amount=strength*drift
 const scale=1+amount*(portrait?1.16:.92)
 const side=entry?.role==='seller'?-1:1
 const x=side*(.233*(scale-1)+.074*amount)
 const y=.207*(scale-1)+.044*amount
 stage.style.setProperty('--panX',x*100+'%')
 stage.style.setProperty('--panY',y*100+'%')
 stage.style.setProperty('--shot',scale)
}

// During contact both bodies share one depth buffer, including the fingers.
function pairedView(enable){
 const [a,b]=actors
 if(!a.draw.renderer||!b.draw.renderer)return null
 if(a.canvas.width!==(enable?2100:1400)){
   a.canvas.width=enable?2100:1400
   a.canvas.style.width=enable?'65.217391%':''
   b.canvas.style.visibility=enable?'hidden':''
 }
 return enable?a.draw.renderer:null
}
function resetSet(){
 pairedView(false)
 stage.style.removeProperty('filter')
 actors.forEach(({canvas})=>canvas.style.removeProperty('opacity'))
 frameSpeaker(null,0)
 stage.style.removeProperty('--zoom')
 stage.style.removeProperty('--detailY')
 delete stage.dataset.settled
 chairs.forEach(el=>el.setAttribute('x',115))
}
// A shared timeline keeps the dolly, chair travel and the final hold in sync.
const departureLength=8.65
function depart(now,seconds){
 const t=motion.matches?departureLength:seconds
 const pull=.4*ease(t/5.9)+.6*ease((t-1.45)/6.95)
 stage.style.setProperty('--zoom',1-.205*pull)
 stage.style.setProperty('--detailY',(-1.55*pull)+'%')
 stage.style.filter='grayscale(1) brightness('+(1-.30*ease((t-6.1)/2.34))+')'
 actors.forEach(({canvas,draw},i)=>{
   const local=Math.max(0,t-(i?.09:.37))
   const beat=clamp((local-.13)/(i?1.21:1.34))
   const refusal=Math.sin(beat*Math.PI)**.85*Math.sin(beat*3.6*Math.PI)
   const look=(i?-.245:.235)*refusal
   const pause=ease((local-.42)/.9)*(1-ease((local-1.6)/1.18))
   const rise=ease((local-1.63)/1.42)
   const sit=1-rise
   const reach=1-ease((local-1.39)/1.25)
   const turnAway=ease((local-3.16)/1.13)
   const headTurn=ease((local-2.99)/1.12)
   const pivot=local-3.18
   const footTurn=[ease((pivot-.4)/.77),ease(pivot/.7)]
   const pivotLift=footTurn.map(v=>4.5*Math.sin(Math.PI*v))
   // A half-length first stride accelerates into alternating planted steps.
   const phase=clamp((local-4.21)/(i?3.12:3.27))*6
   const half=i?21:20
   const f=phase%1,first=phase<1
   const travel=first?half*phase*phase:half*(2*phase-1)
   const swingFoot=Math.floor(phase)%2?1:-1
   const step=first?-travel:half*(2*f-1)*swingFoot
   const lift=8*Math.sin(Math.PI*f)**2
   const weight=ease(phase)
   const stride=phase*Math.PI
   const bob=weight*(1.2+1.55*Math.cos(stride)**2)
   const lean=.085*sit+.245*Math.sin(Math.PI*rise)+pause*.043+.068*weight
   const nod=-.11*pause-.09*Math.sin(Math.PI*rise)-.027*weight
   chairs[i].setAttribute('x',115-23*ease((local-1.94)/1.43))
   canvas.style[i?'right':'left']=(51-travel)/4.6+'%'
   canvas.style.opacity=1-ease((travel-130)/51)
   draw(now,{sit,reach,lean,turnAway,headTurn,footTurn,look,nod,step,bob,
     swing:-.285*Math.cos(stride-.20)*weight,
     lifts:[pivotLift[0]+(swingFoot>0?lift:0),pivotLift[1]+(swingFoot<0?lift:0)]})
 })
}

function ending(now,seconds,deal){
 if(!deal)return depart(now,seconds)
 const t=motion.matches?7.6:seconds
 const pair=pairedView(true)
 // Frame the contact point 122 cm above the floor. The lens eases out
 // before the hands separate, so the release reads in the wider shot.
 const push=ease((t-1.67)/1.57)*ease((6.39-t)/2.07)
 const focal=innerWidth<innerHeight?3.05:2.52
 const zoom=1+push*(focal+.12*ease((t-3.18)/1.21))
 stage.style.setProperty('--zoom',zoom)
 stage.style.setProperty('--detailY',((zoom-1)*13.7+push*10)+'%')
 actors.forEach(({canvas,draw},i)=>{
   const local=Math.max(0,t-i*.12)
   const rise=ease((local-.26)/1.3)
   const sit=1-rise
   const reach=1-ease((local-.16)/1.17)
   const extend=ease((t-1.38-i*.21)/(1.39-i*.21))
   const release=ease((t-4.86-i*.12)/1.29)
   const grip=deal?extend*(1-release):0
   const clasp=ease((t-2.50-i*.045)/.42)*(1-ease((t-4.63-i*.04)/.4))
   const wave=clamp((t-2.94)/1.62)
   // A soft initial compression, two unequal strokes and a settling beat.
   const keys=[[2.55,0],[2.9,-1.2],[3.18,3.65],[3.57,-3.55],[3.95,2.12],[4.28,-1.32],[4.65,0]]
   let pump=0
   for(let k=1;k<keys.length;k++){
     const [a,v]=keys[k-1],[b,w]=keys[k]
     const p=clamp((t-a)/(b-a))
     pump+=(w-v)*p*p*(3-2*p)
   }
   const drift=clasp*(.7*Math.sin(wave*Math.PI*2)-.13*pump)
   const roll=clasp*(.14+.023*pump)
   const brace=.005*pump+drift*(i?-.008:.008)
   const lean=.085*sit+.26*Math.sin(Math.PI*rise)+(.46+brace)*grip
   const nod=grip*(.30+.055*Math.sin(2*wave*Math.PI))-.12*Math.sin(Math.PI*rise)
   chairs[i].setAttribute('x',115-22*ease((local-.74)/1.1))
   canvas.style[i?'right':'left']=(pair?80:51)/4.6+'%'
   draw(now,{pair,sit,reach,lean,grip,clasp,pump,drift,roll,brace,nod,lifts:[0,0]})
 })
}

function paint(ms){
 resetSet()
 const t=ms/1000
 stage.style.transform='scale('+( .89+.13*ease(t/4.9))+')'
 $('#chairs').style.opacity=ease((t-2.25)/.55)
 actors.forEach(({canvas,draw},i)=>{
   const time=Math.max(0,t-i*.17)
   const phase=clamp((time-.15)/2.6)*5
   const stride=Math.PI*phase
   const weight=ease(phase)*ease(5-phase)
   const fraction=phase%1, sign=Math.floor(phase)%2===0?1:-1
   const step=20*(1-2*fraction+Math.sin(fraction*2*Math.PI)*.085)*sign*weight
   const sit=ease((time-2.86)/1.22)
   const reach=ease((time-2.65)/1.15)
   const lean=.23*Math.sin(Math.PI*sit)+.085*sit
   const pos=230-79-200*(1-phase/5)-100
   canvas.style[i?'right':'left']=pos/4.6+'%'
   const lift=-8*Math.sin(stride)*Math.abs(Math.sin(stride))*weight
   draw(ms,{sit,reach,lean,step,swing:.31*Math.cos(stride-.23)*weight,bob:weight*(1+1.75*Math.cos(stride)**2),lifts:[Math.max(0,lift),Math.max(0,-lift)]})
 })
}
function finish(){
 if(finished)return
 finished=true
 cancelAnimationFrame(raf)
 paint(5100)
 skip.hidden=true
 if(pendingReplay){const replay=pendingReplay;pendingReplay=null;window.seatedRoom(replay);return}
 create()
}
function play(now){
 const elapsed=now-origin
 if(elapsed>=5100||motion.matches)return finish()
 paint(elapsed)
 raf=requestAnimationFrame(play)
}
start.onclick=()=>{
 if(room)return create()
 if(needLogin(()=>start.click()))return  // log in before the intro, not after it
 enterScene()
}
function enterScene(){
 finished=false
 cinema.hidden=false
 skip.hidden=false
 for(const el of document.querySelectorAll('header,main,footer'))el.inert=true
 origin=performance.now()
 skip.focus({preventScroll:true})
 play(origin)
}
skip.onclick=finish
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'&&!cinema.hidden&&!finished){e.preventDefault();finish()}
})
dlg.addEventListener('close',()=>{
 if(cinema.hidden||cinema.classList.contains("live"))return
 cinema.hidden=true
 for(const el of document.querySelectorAll('header,main,footer'))el.inert=false
 start.focus({preventScroll:true})
})
// Both local clients derive the same sequence from the shared start time.
const money=n=>'₹'+Number(n).toLocaleString('en-IN',{maximumFractionDigits:2})
function exchange({buyer,seller}){
 const overlap=buyer>=seller
 const goal=Math.round((buyer+seller)/2)
 const cap=overlap?goal:buyer, floor=overlap?goal:seller
 const open=Math.max(1,Math.floor(cap*.78)),ask=Math.ceil(floor*1.23)
 const bid=Math.round(open+(cap-open)*.6),counter=Math.round(ask-(ask-floor)*.56)
 const turns=[]
 function add(role,offer,message,action='offer'){
   turns.push({role,offer,message,action,round:Math.floor(turns.length/2)+1})
 }
 add('buyer',open,'Could we start at '+money(open)+'?')
 add('seller',ask,'I was looking for '+money(ask)+'. How close can you get?')
 if(bid>open)add('buyer',bid,'I can come up to '+money(bid)+'. Would that work?')
 if(bid>open&&counter<ask&&counter>cap)add('seller',counter,'That’s closer. I could bring it down to '+money(counter)+'.')
 if(turns.at(-1).role==='buyer')add('seller',floor,'Would you meet me at '+money(floor)+'?')
 if(overlap&&turns.at(-1).offer===goal)add('buyer',goal,'That works for me. We have a deal.','accept')
 else{
   add('buyer',cap,'I can settle at '+money(cap)+' if we close today.')
   if(overlap)add('seller',cap,'Agreed. Let’s close at '+money(cap)+'.','accept')
   else add('seller',null,'I can’t make that price work. Thanks for your time.','walk_away')
 }
 return turns
}
const panel=$('#panel'),q=[$('#buyer'),$('#seller')],speech=$('#speech'),turn=$('#turn')
const buttons=['opponent','copyRoom','history','replay','reset']
function controls(...names){for(const name of buttons)$('#'+name).hidden=!names.includes(name)}
function caption(title,message){turn.textContent=title;speech.textContent=message;speech.scrollTop=0}
function label(e){return e.role==='buyer'?'Buyer':'Seller'}
const summary=document.createElement('dialog')
summary.id='summary'
summary.setAttribute('aria-labelledby','summaryTitle')
summary.innerHTML=`
<button id="backRoom" aria-label="Close summary">×</button>
<small id="result"></small>
<h2 id="summaryTitle">Negotiation summary</h2>
<div id="summaryItem"></div>
<dl id="numbers">
<div><dt>Final price</dt><dd id="price"></dd></div>
<div><dt>Rounds</dt><dd id="rounds"></dd></div>
<div><dt>Fairness</dt><dd id="fair"></dd></div>
</dl>
<div id="explain"></div>
<div id="plot">
<div id="legend"><h3>Offer history</h3><span>Buyer</span><span>Seller</span></div>
<svg id="chart" tabindex="0" role="slider" aria-label="Inspect round" aria-valuemin="1"></svg>
<div id="reading" aria-live="polite"></div>
</div>
<div id="pdfStatus" role="status"></div><div id="summaryActions"><a href="thank-you.html">Finish session</a><button id="downloadPDF" class="pill">Download PDF</button><button id="again" class="pill">Replay</button><button id="home" class="pill primary">Return home</button></div>`
document.body.append(summary)
const showSummary=document.createElement('button')
showSummary.id='showSummary'
showSummary.className='pill'
showSummary.textContent='Summary'
showSummary.hidden=true
$('#actions').prepend(showSummary)
$('#backRoom').onclick=()=>summary.close()
$('#again').onclick=()=>{summary.close();$('#replay').click()}
$('#summaryActions a').onclick=()=>{
 if(!pendingReplay)delete sessionStorage[demo?'tn-demo':'tn']
}
$('#home').onclick=()=>{summary.close();$('#reset').click()}
summary.addEventListener('keydown',e=>e.stopPropagation())
function reportView(entries,final,report,code){
 const deal=final==='deal'
 const price=deal?(report?.final_price??entries.at(-1)?.offer):null
 const rounds=report?.rounds_used??Math.max(0,...entries.map(e=>e.round))
 const score=report?.fairness_score
 $('#result').textContent=deal?'Agreement reached':final==='stopped'?'Session stopped':'No agreement'
 $('#summaryItem').textContent=$('#subject').textContent
 $('#price').textContent=price!=null?money(price):deal?'Unavailable':'No deal'
 $('#rounds').textContent=rounds
 $('#fair').textContent=score==null?'N/A':Number(score.toFixed(1))
 if(score!=null)$('#fair').insertAdjacentHTML('beforeend','<span> / 100</span>')
 $('#explain').textContent=!deal?'No price was agreed, so fairness is not scored.':score!=null?'A score of 100 means both sides shared the available gains equally.':demo?'There were no gains to split at this price.':'Fairness score unavailable.'
 let box=$('#agreedTerms');if(!box){box=document.createElement('div');box.id='agreedTerms';$('#explain').after(box)}
 const agreed=deal?Object.entries(report?.agreed_terms||{}):[],mine=report?.terms_review?.[room?.role]||{}  // multi-issue result; your must-haves marked
 box.hidden=!agreed.length
 box.innerHTML=agreed.length?'<h3>Agreed terms</h3><ul>'+agreed.map(([k,v])=>{const m=mine[k],must=m?.priority==='must'
   return '<li><span>'+esc(k)+'</span><b>'+esc(v)+'</b>'+(must?'<em class="'+(m.met==='yes'?'met':'miss')+'">'+(m.met==='yes'?'Non-negotiable met':m.met==='no'?'Non-negotiable not met':'Non-negotiable: check')+'</em>':'')+'</li>'}).join('')+'</ul>':''
 $('#again').hidden=!entries.length
 $('#plot').hidden=!rounds
  const download=$('#downloadPDF'),status=$('#pdfStatus')
 status.textContent=''
 download.onclick=async()=>{
   download.disabled=true
   status.textContent='Preparing PDF…'
   try{
     await exportNegotiation({entries,rounds,price,score,code,subject:$('#subject').textContent,result:$('#result').textContent})
     status.textContent='PDF ready. Check your downloads.'
   }catch(error){
     console.error(error)
     status.textContent='PDF could not be created. Please try again.'
   }finally{download.disabled=false}
 }
 if(!summary.open)summary.showModal()
 summary.scrollTop=0
 if(!rounds)return
 const chart=$('#chart')
 let selected=rounds
 const data=Array.from({length:rounds},(_,i)=>entries.filter(e=>e.round===i+1))
 const values=entries.filter(e=>e.offer!=null).map(e=>e.offer)
 if(!values.length){$('#plot').hidden=true;return}
 const low=Math.min(...values),high=Math.max(...values)
 const pad=Math.max(.1,(high-low)*.12,high===low?high*.08:0)
 const min=Math.max(0,low-pad),max=high+pad
 chart.setAttribute('aria-valuemax',rounds)
 function drawChart(){
   const w=chart.clientWidth,h=chart.clientHeight
   const left=Math.min(w*.35,Math.max(45,12+money(high).length*7)),right=w-14
   const x=r=>rounds===1?(left+right)/2:left+(right-left)*(r-1)/(rounds-1)
   const y=v=>12+(h-42)*(max-v)/(max-min)
   chart.setAttribute('viewBox','0 0 '+w+' '+h)
   let svg=''
   for(let i=0;i<=3;i++){
     let v=low+(high-low)*i/3
     if(high===low&&i)break
     svg+='<path stroke="#333" d="M'+left+' '+y(v)+'H'+right+'"/><text x="'+(left-9)+'" y="'+(y(v)+4)+'" text-anchor="end">'+money(Math.round(v*100)/100)+'</text>'
   }
   svg+='<path stroke="#888" stroke-dasharray="2 4" d="M'+x(selected)+' 5V'+(h-26)+'"/>'
   for(let r=1;r<=rounds;r++){
     if(r===selected||((r-1)%Math.ceil(rounds*40/(right-left))===0&&Math.abs(x(r)-x(selected))>26))
       svg+='<text x="'+x(r)+'" y="'+(h-5)+'" text-anchor="middle" fill="'+(r===selected?'white':'#aaa')+'">R'+r+'</text>'
   }
   const read=['Round '+selected]
   for(const role of ['buyer','seller']){
     const points=entries.filter(e=>e.role===role&&e.offer!=null)
     const seller=role==='seller',color=seller?'#bbb':'#fff'
     const current=data[selected-1].find(e=>e.role===role)
     read.push((seller?'Seller ':'Buyer ')+(current?.offer!=null?money(current.offer):current?.action==='walk_away'?'Declined':'—'))
     svg+='<polyline fill="none" stroke="'+color+'" stroke-width="2" stroke-dasharray="'+(seller?'6 5':'none')+'" points="'+points.map(e=>x(e.round)+','+y(e.offer)).join(' ')+'"/>'
     for(const e of points){
       let size=(seller?5:3)+(e.round===selected?2:0)
       svg+=seller?'<rect x="'+(x(e.round)-size)+'" y="'+(y(e.offer)-size)+'" width="'+2*size+'" height="'+2*size+'" stroke="white" fill="none"/>':'<circle cx="'+x(e.round)+'" cy="'+y(e.offer)+'" r="'+size+'" fill="white"/>'
     }
   }
   chart.innerHTML=svg
   chart.setAttribute('aria-valuenow',selected)
   chart.setAttribute('aria-valuetext',read.join(', '))
   $('#reading').textContent=read.join('   ·   ')
   chart.onpointerdown=chart.onpointermove=e=>{
     if(e.type==='pointermove'&&e.pointerType==='touch'&&!e.buttons)return
     select(1+Math.round((rounds-1)*clamp((e.clientX-chart.getBoundingClientRect().left-left)/(right-left))))
   }
 }
 function select(n){n=Math.min(rounds,Math.max(1,n));if(n!==selected){selected=n;drawChart()}}
 chart.onkeydown=e=>{
   const next={ArrowRight:selected+1,ArrowUp:selected+1,ArrowLeft:selected-1,ArrowDown:selected-1,Home:1,End:rounds}[e.key]
   if(next){e.preventDefault();select(next)}
 }
 drawChart()
 const resize=new ResizeObserver(drawChart)
 resize.observe(chart)
 summary.addEventListener('close',()=>resize.disconnect(),{once:true})
}

const archive=document.createElement('dialog')
archive.id='archive'
archive.setAttribute('aria-labelledby','archiveTitle')
archive.innerHTML=`<div class="library">
<div class="libraryNav"><small>TruNego</small><button id="fromHistory">Analytics</button><button class="pill" id="closeLibrary">Back to arena</button></div>
<h2 id="archiveTitle">Negotiation history</h2>
<p>Completed sessions saved in this browser.</p>
<div class="filters"><input type="search" id="searchRecords" aria-label="Search item or room code" placeholder="Search item or room code"><select aria-label="Filter by outcome" id="outcomes"><option value="">All outcomes</option><option value="deal">Agreement</option><option value="other">No agreement</option></select></div>
<div id="recordCount" class="micro" aria-live="polite"></div>
<div id="past"></div></div>`
document.body.append(archive)
const prefix='trunego.history.v1.'
let pendingReplay=null,returnPosition=0
const sessionKey=code=>prefix+(demo?'demo.':'live.')+code
function remember(code,item,entries,final,report,time=Date.now()){
 try{
   const key=sessionKey(code)
   if(localStorage.getItem(key))return
   const price=final==='deal'?(report?.final_price??entries.at(-1)?.offer??null):null
   const rounds=report?.rounds_used??Math.max(0,...entries.map(e=>e.round))
   const score=report?.fairness_score??null
   const subject=(demo?'Simulation · ':'')+code+' · '+item
   const result=final==='deal'?'Agreement reached':final==='stopped'?'Session stopped':'No agreement'
   const turns=entries.map(({role,round,message,action,offer})=>({role,round,message,action,offer}))
   localStorage.setItem(key,JSON.stringify({code,item,subject,result,price,rounds,score,entries:turns,final,time}))
 }catch{return false}
}
function previousSessions(){
 const all=[]
 for(const key of Object.keys(localStorage)){
   try{
     // Older local demos kept the inputs and start time instead of the public turns.
     if(demo&&/^tn-[A-Z0-9]{6}$/.test(key)){
       const r=JSON.parse(localStorage.getItem(key))
       if(!r?.begin||!r.buyer||!r.seller||localStorage.getItem(sessionKey(r.code)))continue
       const turns=exchange(r),end=r.begin+3400*turns.length
       if(end>Date.now())continue
       const deal=turns.at(-1).action==='accept'
       const gap=r.buyer-r.seller
       remember(r.code,r.item,turns,deal?'deal':'walk_away',{fairness_score:gap>0?100*(1-Math.abs(2*turns.at(-1).offer-r.buyer-r.seller)/gap):null},end)
     }
   }catch{}
 }
 for(const key of Object.keys(localStorage).filter(k=>k.startsWith(prefix))){
   try{
     const v=JSON.parse(localStorage.getItem(key))
     if(Array.isArray(v.entries)&&typeof v.item==='string'&&Number.isFinite(v.time))all.push(v)
   }catch{}
 }
 return all.sort((a,b)=>b.time-a.time)
}
function libraryList(){
 let sessions
 const list=$('#past')
 list.replaceChildren()
 try{sessions=previousSessions()}catch{$('#recordCount').textContent='Browser storage unavailable';return}
 const search=$('#searchRecords').value.trim().toLowerCase(),filter=$('#outcomes').value
 const rows=sessions.filter(r=>r.subject.toLowerCase().includes(search)&&(!filter||(filter==='deal')===(r.final==='deal')))
 $('#recordCount').textContent=rows.length+' session'+(rows.length===1?'':'s')
 if(!rows.length){
   list.innerHTML=sessions.length?'<h3>No matching sessions</h3><button class="pill">Clear filters</button>':'<h3>No completed negotiations yet</h3><p>Finish a negotiation to see its transcript, replay and report here.</p><button class="pill">Go to arena</button>'
   list.querySelector('button').onclick=()=>{
     if(!sessions.length){archive.close();window.scrollTo(0,document.body.scrollHeight);return}
     $('#searchRecords').value=$('#outcomes').value='';libraryList()
   }
 }
 for(const r of rows){
   const row=document.createElement('div')
   row.className='session'
   row.innerHTML=`<div class="sessionHead"><div><div class="stamp"></div><h3></h3></div><div class="value"></div></div>
   <div class="sessionMeta"></div>
   <div class="sessionTools"><button class="pill primary">Replay</button><button class="pill">Download PDF</button><span role="status"></span></div>
   <details><summary>Transcript</summary></details>`
   const get=s=>row.querySelector(s)
   get('.stamp').textContent=new Date(r.time).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short'})+'  ·  '+r.code+(r.subject.startsWith('Simulation · ')?'  ·  Simulation':'')
   get('h3').textContent=r.item
   get('.value').textContent=r.price==null?r.result:money(r.price)
   get('.sessionMeta').textContent=r.rounds+' round'+(r.rounds===1?'':'s')+'   ·   Fairness '+(r.score==null?'N/A':Number(r.score.toFixed(1))+'/100')
   const [playback,download]=row.querySelectorAll('button')
   playback.disabled=!r.entries.length
   playback.onclick=()=>{
     returnPosition=archive.scrollTop
     archive.close()
     pendingReplay=r
     enterScene()
   }
   download.onclick=async()=>{
     const state=get('[role=status]')
     download.disabled=true;state.textContent='Preparing…'
     try{await exportNegotiation(r);state.textContent='PDF ready'}
     catch{state.textContent='Download failed. Try again.'}
     finally{download.disabled=false}
   }
   get('details').ontoggle=()=>{
     if(!get('details').open||get('details p'))return
     for(const e of r.entries){
       const p=document.createElement('p')
       p.textContent='R'+e.round+' · '+label(e)+(e.offer==null?'':' · '+money(e.offer))+' — '+e.message
       get('details').append(p)
     }
   }
   list.append(row)
 }
}
function openLibrary(restore=false){
 if(!window.previewActive())return
 if(!restore)libraryList()
 archive.showModal()
 archive.scrollTop=restore?returnPosition:0
}
$('#openLibrary').onclick=()=>openLibrary()
$('#closeLibrary').onclick=()=>archive.close()
$('#searchRecords').oninput=$('#outcomes').onchange=libraryList
window.addEventListener('storage',event=>{
 if(archive.open&&event.key?.startsWith(prefix))libraryList()
})

const dash=document.createElement('dialog')
dash.id='analytics'
dash.setAttribute('aria-labelledby','analyticsTitle')
dash.innerHTML=`<div class="dashWrap">
<nav><small>TruNego</small><button id="toHistory">History</button><button class="pill" id="exitDash">Back to arena</button></nav>
<div class="dashHead"><div><h2 id="analyticsTitle">Negotiation analytics</h2><p>Completed sessions in this browser, including simulations.</p></div>
<div class="exportTools"><select id="period" aria-label="Reporting period"><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option><option value="0" selected>All time</option></select><button class="primary pill" id="exportStats">Download PDF</button></div></div><div id="statsStatus" role="status"></div>
<div id="totals" aria-live="polite"></div>
<div id="insights">
<div class="plotBox">
<h3>Negotiation trends</h3>
<div id="metrics"><button data-m="0">Volume</button><button data-m="1">Success rate</button><button data-m="2">Fairness</button></div>
<svg id="series" role="slider" aria-label="Inspect time period" tabindex="0" aria-valuemin="1"></svg>
<div id="pointInfo" aria-live="polite"></div></div>
<div class="plotBox outcomeBox"><h3>Outcomes</h3>
<div id="ring"><div><div id="ratio"></div><div id="outcomeName"></div></div></div>
<div id="outcomeKeys"></div>
</div></div>
<div id="noRecords" hidden><h3></h3><p></p><button class="pill primary"></button></div>
</div>`
document.body.append(dash)
const dayNumber=t=>{const d=new Date(t);return Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())/86400000}
const fmt=n=>n==null?'—':n.toLocaleString('en-IN',{maximumFractionDigits:1})
function stats(rows){
 const won=rows.filter(r=>r.final==='deal').length
 const rated=rows.filter(r=>r.final==='deal'&&Number.isFinite(r.score))
 return [rows.length,rows.length?100*won/rows.length:null,rated.length?rated.reduce((a,r)=>a+r.score,0)/rated.length:null,won,rated.length]
}
let snapshot=null,busyPDF=false
let metric=0,points=[],selected=0,segments=[]
function updateDash(){
 let all=[]
 let error=false
 try{all=previousSessions()}catch{error=true}
 const today=dayNumber(Date.now()),days=Number($('#period').value)
 const first=days?today-days+1:Math.min(today-6,dayNumber(all.at(-1)?.time??Date.now()))
 const rows=all.filter(r=>dayNumber(r.time)>=first&&dayNumber(r.time)<=today)
 const [count,rate,avg,won,rated]=stats(rows)
 $('#totals').innerHTML=[
   ['Total negotiations',fmt(count),won+' agreed · '+(count-won)+' without a deal'],
   ['Success rate',count?fmt(rate)+'%':'—','Agreements across all outcomes'],
   ['Average fairness',avg==null?'—':fmt(avg)+'<span> / 100</span>',rated+' scored '+(rated===1?'agreement':'agreements')]
 ].map(([title,value,note])=>'<div><div>'+title+'</div><div class="big">'+value+'</div><div>'+note+'</div></div>').join('')
 snapshot=null
 $('#exportStats').disabled=!count||busyPDF
 if(!busyPDF)$('#statsStatus').textContent=''
 $('#insights').hidden=!count
 $('#noRecords').hidden=!!count
 if(!count){
   $('#noRecords h3').textContent=error?'History unavailable':all.length?'No sessions in this period':'No completed negotiations yet'
   $('#noRecords p').textContent=error?'Allow browser storage to see your analytics.':all.length?'Choose a wider time range to see your results.':'Finish a negotiation to see your trends and outcomes.'
   const b=$('#noRecords button')
   b.textContent=all.length?'Show all time':'Go to arena'
   b.onclick=()=>{if(all.length){$('#period').value='0';updateDash()}else{dash.close();window.scrollTo(0,document.body.scrollHeight)}}
   return
 }
 const span=today-first+1
 const step=span<=31?1:span<=100?7:Math.ceil(span/24)
 const date=n=>new Date(n*86400000).toLocaleDateString('en-GB',{day:'numeric',month:'short',...(span>365?{year:'2-digit'}:{}),timeZone:'UTC'})
 points=[]
 for(let start=first;start<=today;start+=step){
   const end=Math.min(today,start+step-1)
   const sample=rows.filter(r=>dayNumber(r.time)>=start&&dayNumber(r.time)<=end)
   points.push({title:date(start)+(end>start?' – '+date(end):''),tick:date(start),data:stats(sample)})
 }
 selected=points.findLastIndex(p=>p.data[0]>0)
 segments=[['Agreement',won,'#fff'],['No agreement',rows.filter(r=>r.final!=='deal'&&r.final!=='stopped').length,'#888'],['Stopped',rows.filter(r=>r.final==='stopped').length,'#444']]
 $('#outcomeKeys').replaceChildren()
 let from=0
 $('#ring').style.background='conic-gradient('+segments.map(([name,n,color],i)=>{
   const b=document.createElement('button')
   b.innerHTML='<em style="background:'+color+'"></em>'+name+'<span>'+n+'</span>'
   b.onclick=()=>pickOutcome(i)
   $('#outcomeKeys').append(b)
   const arc=color+' '+from+'% '+(from+=100*n/count)+'%'
   return arc
 }).join(',')+')'
 snapshot={period:$('#period').selectedOptions[0].textContent,first,today,step,points,segments,totals:stats(rows)}
 pickOutcome(0);drawSeries()
}
function pickOutcome(i){
 const [name,n]=segments[i],count=segments.reduce((s,v)=>s+v[1],0)
 $('#ratio').textContent=fmt(n*100/count)+'%'
 $('#outcomeName').textContent=name
 $('#outcomeKeys').querySelectorAll('button').forEach((b,j)=>b.setAttribute('aria-pressed',i===j))
}
$('#ring').onclick=e=>{
 const rect=$('#ring').getBoundingClientRect()
 const angle=(Math.atan2(e.clientX-rect.left-rect.width/2,rect.top+rect.height/2-e.clientY)/(2*Math.PI)+1)%1
 let n=angle*segments.reduce((s,v)=>s+v[1],0)
 pickOutcome(segments.findIndex(v=>(n-=v[1])<0))
}
function drawSeries(){
 const svg=$('#series'),w=svg.clientWidth,h=svg.clientHeight
 if(!w||!points.length||!dash.open||$('#insights').hidden)return
 $('#metrics').querySelectorAll('button').forEach((b,i)=>b.setAttribute('aria-pressed',i===metric))
 const values=points.map(p=>p.data[metric])
 const max=metric?100:Math.max(4,Math.ceil(Math.max(...values)/4)*4)
 const left=metric?44:36,right=w-12,base=h-33,unit=(right-left)/points.length
 const x=i=>left+unit*(i+.5),y=v=>base-(base-15)*v/max
 let body=''
 for(let i=0;i<=4;i++){
   const n=i*max/4
   body+='<path d="M'+left+' '+y(n)+'H'+right+'" stroke="#303030"/><text x="'+(left-8)+'" y="'+(y(n)+4)+'" text-anchor="end">'+fmt(n)+(metric===1?'%':'')+'</text>'
 }
 const gap=Math.ceil((points.at(-1).tick.length>7?85:63)/unit)
 let prev=-1
 points.forEach(({tick},i)=>{
   const v=values[i],cx=x(i),cy=y(v)
   if(i%gap===0&&cx<w-23)body+='<text x="'+cx+'" y="'+(h-7)+'" text-anchor="middle">'+tick+'</text>'
   if(selected===i)body+='<path d="M'+cx+' 10V'+base+'" stroke="#aaa" stroke-dasharray="3 4"/>'
   if(v==null)return
   if(!metric){
     const width=unit*.64
     body+='<rect rx="2" x="'+(cx-width/2)+'" y="'+cy+'" width="'+width+'" height="'+(base-cy)+'" fill="'+(selected===i?'white':'#aaa')+'"/>'
   }else{
     if(prev>=0)body+='<path stroke="#ccc" stroke-width="1.7" '+(i-prev>1?'stroke-dasharray="3 5"':'')+' d="M'+x(prev)+' '+y(values[prev])+'L'+cx+' '+cy+'"/>'
     body+='<circle cx="'+cx+'" cy="'+cy+'" r="'+(selected===i?5:3)+'" fill="#fff"/>'
     prev=i
   }
 })
 svg.setAttribute('viewBox','0 0 '+w+' '+h)
 svg.innerHTML=body
 const point=points[selected],v=values[selected]
 const info=point.title+'   ·   '+(v==null?(metric===2?'No scored deals':'No sessions'):fmt(v)+(metric===1?'% success':metric===2?' / 100 fairness':v===1?' negotiation':' negotiations'))
 $('#pointInfo').textContent=info
 svg.setAttribute('aria-valuemax',points.length);svg.setAttribute('aria-valuenow',selected+1);svg.setAttribute('aria-valuetext',info)
 function move(i){const next=Math.min(points.length-1,Math.max(0,i));if(next!==selected){selected=next;drawSeries()}}
 svg.onpointerdown=svg.onpointermove=e=>move(Math.floor((e.clientX-svg.getBoundingClientRect().left-left)/unit))
 svg.onkeydown=e=>{
   const next={ArrowLeft:selected-1,ArrowRight:selected+1,ArrowDown:selected-1,ArrowUp:selected+1,Home:0,End:points.length-1}[e.key]
   if(next!=null){e.preventDefault();move(next)}
 }
}
new ResizeObserver(drawSeries).observe($('#series'))
$('#period').onchange=updateDash
$('#exportStats').onclick=async()=>{
 if(busyPDF)return
 updateDash()
 if(!snapshot)return
 const data=snapshot, status=$('#statsStatus')
 busyPDF=true
 $('#exportStats').disabled=true
 status.textContent='Preparing analytics report…'
 try{
   await exportAnalytics(data)
   status.textContent=data.period+' PDF ready. Check your downloads.'
 }catch(err){
   console.error(err)
   status.textContent='Could not create the PDF. Please try again.'
 }finally{busyPDF=false;$('#exportStats').disabled=!snapshot}
}
$('#metrics').onclick=e=>{if(e.target.dataset.m!=null){metric=+e.target.dataset.m;drawSeries()}}
$('#exitDash').onclick=()=>dash.close()
$('#toHistory').onclick=()=>{dash.close();openLibrary()}
function openDash(){if(!window.previewActive())return;archive.close();dash.showModal();dash.scrollTop=0;updateDash()}
$('#openDash').onclick=$('#fromHistory').onclick=openDash
window.addEventListener('storage',()=>{if(dash.open)updateDash()})

let run=0
window.seatedRoom=function(saved=null){
 showSummary.hidden=true;let report=null
 const serial=++run,code=saved?.code??room.code
 let item='',saveFailed=false
 $('#home').textContent=saved?'Back to history':'Return home'
 $('#reset').textContent=saved?'Back to history':'Return home'
 $('#leave').textContent=saved?'Exit replay':'Exit room'
 cinema.classList.add('live')
 cinema.hidden=panel.hidden=skip.hidden=false
 skip.hidden=true
 finished=true
 if(dlg.open)dlg.close()
 for(const el of document.querySelectorAll('header,main,footer'))el.inert=true
 paint(5100)
 q.forEach(el=>el.hidden=true)
 $('#record').hidden=true
 $('#leave').focus({preventScroll:true})
 $('#subject').textContent='Room '+code
 caption('Room '+code,'Connecting…')
 controls()
 let entries=[],begin=0,index=-1,final='',ended=false,endingStart=0,lastFrame=-100,started=0,poll,localReady=false
 const duration=3400
 function exit(reset){
   run++;clearTimeout(poll);cancelAnimationFrame(raf)
   cinema.classList.remove('live')
   cinema.hidden=panel.hidden=true
   for(const el of document.querySelectorAll('header,main,footer'))el.inert=false
   if(saved){openLibrary(true);return}
   if(!reset&&!final&&!demo&&room)api('/'+room.code+'/leave',{}).catch(()=>{})  // Exit room: tell the server, like /live
   room=null;delete sessionStorage[demo?'tn-demo':'tn'];start.firstChild.data='Start negotiation '  // exiting forgets the room; only a refresh resumes
   start.focus({preventScroll:true})
 }
 $('#leave').onclick=()=>exit(false)
 $('#reset').onclick=()=>exit(true)
 $('#copyRoom').onclick=async e=>{
   const b=e.currentTarget
   try{await navigator.clipboard.writeText(code);b.textContent='Copied'}catch{b.textContent=code}
 }
 $('#copyRoom').textContent='Copy code'
 $('#opponent').onclick=()=>{
   const r=read(code)
   if(r.joined)return
   r.joined=true
   if(room.role==='buyer')r.seller=Math.max(1,Math.round(r.buyer*.84))
   else r.buyer=Math.ceil(r.seller*1.18)
   r.begin=Date.now()+400
   save(r);clearTimeout(poll);refresh()
 }
 $('#history').onclick=()=>{
   $('#record').hidden=false
   $('#dismiss').focus()
 }
 $('#dismiss').onclick=()=>{$('#record').hidden=true;$('#history').focus()}
 $('#replay').onclick=()=>{
   showSummary.hidden=true;paint(5100);ended=false;begin=Date.now();index=-1;started=0
   q.forEach(el=>el.hidden=true)
   controls('history')
   $('#leave').focus()
 }
 $('#lines').replaceChildren()
 function display(n){
   const e=entries[n]
   for(let i=0;i<2;i++){
     const el=q[i],role=i?'seller':'buyer'
     const last=entries.slice(0,n+1).findLast(v=>v.role===role)
     el.hidden=!last
     if(!last)continue
     el.classList.toggle('active',last===e)
     el.textContent=label(last)+' · '+(last.action==='accept'?'Agreed':last.action==='walk_away'?'Declined':last===entries[0]?'Offer':'Counter')
     const price=document.createElement('span')
     price.textContent=last.offer==null?'No deal':money(last.offer)
     el.append(price)
     if(last===e&&!motion.matches)el.animate([{opacity:.45,translate:'0 8px'},{opacity:1,translate:'0 0'}],{duration:330})
   }
   caption('Round '+e.round+'   /   '+label(e),e.message)
   $('#lines').replaceChildren(...entries.slice(0,n+1).map(v=>{
     const line=document.createElement('p')
     line.textContent=label(v)+(v.offer!=null?' · '+money(v.offer):'')+' — '+v.message
     return line
   }))
   controls('history')
 }
 async function refresh(){
   if(serial!==run)return
   try{
     const r=demo?read(code):await api('/'+code+'?since=0')
     if(serial!==run)return
     item=r.item
     $('#subject').textContent=(demo?'Simulation · ':'Room ')+code+' · '+r.item
     if(demo&&r.buyer&&r.seller){
       entries=exchange(r);begin=r.begin||Date.now()
       final=entries.at(-1).action==='accept'?'deal':'walk_away'
       const gap=r.buyer-r.seller,price=entries.at(-1).offer
       report={fairness_score:gap>0&&price!=null?100*(1-Math.abs(2*price-r.buyer-r.seller)/gap):null}
       localReady=true
     }else if(!demo){
       entries=r.events.filter(e=>e.type==='turn'&&e.entry).map(e=>e.entry)
       if(entries.length&&!begin)begin=Date.now()
       report=r.events.find(e=>e.type==='report')?.report??r.report??null
       if(report?.outcome)final=report.outcome
       if(['deal','walk_away','stopped','no_deal','deadlock'].includes(r.status))final=r.status
       if(r.status==='paused')caption('Paused','Waiting for the room to resume.')
     }
     if(!entries.length&&!final){
       caption('Room '+code,demo&&!r.joined?'Invite someone with your code or try a demo opponent.':'Waiting for the other side to get ready.')
       controls(...(demo&&!r.joined?['opponent','copyRoom']:['copyRoom']))
     }
   }catch(err){caption('Reconnecting',err.message)}
   if(!final&&!localReady)poll=setTimeout(refresh,800)
 }
 function animate(now){
   if(serial!==run)return
   raf=requestAnimationFrame(animate)
   if(now-lastFrame<15)return
   lastFrame=now
   const elapsed=Date.now()-begin
   const n=demo?Math.min(entries.length-1,Math.floor(elapsed/duration)):Math.min(entries.length-1,index+(now-started>=duration||index<0?1:0))
   if(!ended&&n>=0&&n!==index){
     index=n;started=demo?now-(elapsed%duration):now
     display(index)
   }
   const age=now-started
   if(!ended&&final&&index===entries.length-1&&(!entries.length||age>=duration)){
     ended=true;endingStart=now;frameSpeaker(null,0)
     if(!saved)saveFailed=remember(code,item,entries,final,report)===false
     const deal=final==='deal',price=entries.at(-1)?.offer
     caption(deal?'Agreement reached':final==='stopped'?'Session stopped':'No agreement',deal&&price!=null?'Deal at '+money(price):'The negotiation has ended.')
     q.forEach(el=>el.hidden=true)
     controls(...(entries.length?['history','replay','reset']:['reset']))
   }
   if(ended){
     const seconds=(now-endingStart)/1000
     if(!stage.dataset.settled){
       ending(now,seconds,final==='deal')
       if(motion.matches||seconds>=(final==='deal'?7.25:departureLength)){
         stage.dataset.settled='true'
         showSummary.hidden=false
         showSummary.onclick=()=>{reportView(entries,final,report,code);if(saveFailed)$('#pdfStatus').textContent='Browser storage full or unavailable. Download a PDF to keep this result.'}
         if($('#record').hidden)showSummary.click()
       }
     }
     return
   }
   const e=entries[index],p=clamp(age/duration)
   frameSpeaker(e,p)
   if(motion.matches)return
   const envelope=e&&!ended?ease(p*5)*ease((1-p)*3):0
   actors.forEach(({draw},i)=>{
     const speaking=e&&e.role===(i?'seller':'buyer')
     const beat=Math.sin(p*Math.PI*2)
     const emphasis=.44+.24*Math.sin(p*Math.PI*2+index*.93)+.15*Math.sin(p*Math.PI*4-index*.7)
     const gesture=speaking?envelope*emphasis:envelope*.045*(1-beat)
     const nod=envelope*(speaking?.055*beat:-.09*Math.sin(Math.PI*ease((p-.45)*3.4)))
     draw(now,{sit:1,reach:1,lean:.085+(speaking?.06:-.015)*envelope,gesture,nod,look:envelope*(speaking?.13:-.045),lifts:[0,0]})
   })
 }
 if(saved){
   entries=saved.entries;final=saved.final;begin=Date.now();started=performance.now()-duration
   report={final_price:saved.price,rounds_used:saved.rounds,fairness_score:saved.score}
   $('#subject').textContent='Replay · '+saved.subject
 }else refresh()
 raf=requestAnimationFrame(animate)
}
document.addEventListener('keydown',e=>{
 if(e.key!=='Escape'||panel.hidden)return
 if(!$('#record').hidden)$('#dismiss').click()
 else $('#leave').click()
})

})()




if(window.previewActive() && ['#openDash','#openLibrary'].includes(location.hash)){
 document.querySelector(location.hash).click()
 history.replaceState(null,'',location.pathname+location.search)
}
