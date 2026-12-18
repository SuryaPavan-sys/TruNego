const $=s=>document.querySelector(s),dlg=$('dialog[aria-labelledby=title]'),out=$('output'),body=$('#body'),demo=!document.querySelector('meta[name=hosted]')||new URLSearchParams(location.search).has('demo')
const calm=matchMedia('(prefers-reduced-motion: reduce)')
let goal=0,progress=0,scrollFrame=0,previous=0
const ramp=(p,a,b)=>{const t=Math.max(0,Math.min(1,(p-a)/(b-a)));return t*t*(3-2*t)}
function compose(now){
 const dt=Math.min(64,now-previous||16)
 previous=now
 progress+= (goal-progress)*(calm.matches?1:1-Math.exp(-dt/74))
 if(Math.abs(progress-goal)<.001)progress=goal
 const x=progress,root=document.documentElement.style
 window.travel=calm.matches?0:ramp(x,0,.8)
 root.setProperty('--p',ramp(x,.26,.82))
 root.setProperty('--camera',calm.matches?1:1+Math.min(1,Math.max(.19,(innerWidth/innerHeight-.36)*.84))*(.42*ramp(x,0,.58)+.66*ramp(x,.38,1)))
 root.setProperty('--rise',calm.matches?'0%':(13*ramp(x,0,.83))+'%')
 root.setProperty('--first',ramp(x,.24,.64))
 root.setProperty('--second',ramp(x,.36,.77))
 root.setProperty('--actions',ramp(x,.56,.88))
 root.setProperty('--scroll',x)
 $('article').inert=x<.65
 $('#scene').inert=x>=.32
 $('#scroll').textContent=x>=.65?'Back to top':'Scroll to enter'
 scrollFrame=progress===goal?0:requestAnimationFrame(compose)
}
function render(){
 goal=Math.max(0,Math.min(1,scrollY/Math.max(1,document.documentElement.scrollHeight-innerHeight)))
 if(!scrollFrame)scrollFrame=requestAnimationFrame(compose)
}
onscroll=onresize=render;render()

$('#scroll').onclick=()=>scrollTo({top:$('article').inert?document.body.scrollHeight:0,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})
document.querySelectorAll('.agent').forEach(a=>{a.onclick=()=>a.classList.toggle('on');a.onblur=a.onpointerleave=()=>a.classList.remove('on')})
let timer,room
function show(title,html){
 clearInterval(timer);out.textContent='';$('#title').textContent=title;body.innerHTML=html
 if(!dlg.open)dlg.showModal()
 body.querySelector('input,button')?.focus()
}
$('#close').onclick=()=>dlg.close()
dlg.onclose=()=>clearInterval(timer)
function form(title,fields,label,submit){
 show(title,(demo&&title!=='Join a room'?'<p>Local simulation · Use sample values only. Both tabs share browser storage.</p>':'')+'<form>'+fields+'<button class="pill primary">'+label+'</button></form>')
 const code=body.querySelector('[name=code]')
 if(code){
   code.oninput=()=>{
     code.value=code.value.toUpperCase().replace(/[^A-Z0-9]/g,'')
     out.textContent=''
   }
   code.onpaste=e=>{
     e.preventDefault()
     code.value=e.clipboardData.getData('text').replace(/[^A-Za-z0-9]/g,'').slice(0,6)
     code.oninput()
   }
   code.oninvalid=()=>out.textContent='Enter all six letters or numbers.'
 }
 body.querySelector('form').onsubmit=async e=>{
 e.preventDefault();let b=body.querySelector('form button.primary');b.disabled=true;out.textContent='Working…'
 try{await submit(Object.fromEntries(new FormData(e.target)))}catch(err){out.textContent=err.message;b.disabled=false}
 }
}
async function api(path,data){
 let res=await fetch('/api/rooms'+path,{method:data===undefined?'GET':'POST',headers:{'Content-Type':'application/json',...(room?{'X-Player-Token':room.token}:{})},body:data?JSON.stringify(data):undefined,signal:AbortSignal.timeout(10000)})
 if(res.status===401){dlg.close();window.openLogin?.();throw Error('Log in to continue.')}
 if(!res.ok)throw Error(res.status===404?'Room not found. Check the code.':res.status===409?'This room is full.':'Request failed. Check your details and try again.')
 return res.json()
}
const read=c=>JSON.parse(localStorage.getItem('tn-'+c)),save=r=>localStorage.setItem('tn-'+r.code,JSON.stringify(r))
function openRoom(r){room=r;sessionStorage[demo?'tn-demo':'tn']=JSON.stringify(r);$('#start').firstChild.data='Resume room ';brief()}
// Rooms on the server need an account: log in first, then carry on with what was clicked.
const needLogin=then=>!demo&&window.signedIn&&!window.signedIn()&&(window.openLogin(then),true)
$('#start').onclick=()=>{
 if(room)return brief()
 if(needLogin(()=>$('#start').click()))return
 form('Start negotiation','<label>Item<input required maxlength=120 pattern=".*\\S.*" name=item placeholder="e.g. Studio camera"></label><label>Your role<select name=role><option value=buyer>Buyer</option><option value=seller>Seller</option></select></label>'+(demo?'':'<label>Other terms to negotiate<input name=terms maxlength=300 placeholder="Optional, e.g. Warranty, Delivery date, Payment terms"></label>'),'Create room',async d=>{
 if(!demo)return openRoom(await api('',{item:d.item,role:d.role,template:'olx',max_rounds:8,
   terms:(d.terms||'').split(',').map(t=>t.trim()).filter(Boolean).slice(0,6)}))  // multi-issue: price plus these terms
 let code=crypto.randomUUID().slice(0,6).toUpperCase();save({...d,code});openRoom({code,role:d.role})
 })
}
document.querySelectorAll('[data-join]').forEach(b=>b.onclick=()=>needLogin(()=>b.click())||form('Join a room','<label>Enter the six-character room code<input required name=code maxlength=6 autocomplete="off" autocapitalize="characters" spellcheck="false" pattern="[A-Za-z0-9]{6}" placeholder="ABC123"></label>','Join room',async d=>{
 let c=d.code.toUpperCase()
 if(!demo)return openRoom(await api('/'+c+'/join',null))
 let r=read(c);if(!r)throw Error('Room not found in this browser.')
 if(r.joined)throw Error('This room is full.')
 r.joined=true;save(r);openRoom({code:c,role:r.role==='buyer'?'seller':'buyer'})
}))
let roomTerms=[]
const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
function brief(){
 if(room.ready)return watch()
 roomTerms=[]
 form('Your '+room.role+' brief','<code>'+room.code+'</code><button type=button id=copy>Copy code</button><p id=item></p><label>'+(room.role==='buyer'?'Maximum spend':'Minimum sale price')+' (₹)<input name=limit type=number required min=1></label><p>Your agent can accept a deal within this limit automatically.</p><label>What do you want from this deal?<textarea name=goal rows=2 placeholder=Optional maxlength=400></textarea></label><label>Starting offer (₹)<input name=opening placeholder=Optional type=number min=1></label><label>Ideal price (₹)<input name=target placeholder=Optional type=number min=1></label><label>Priorities, conditions and limitations<textarea name=priorities rows=2 placeholder=Optional maxlength=500></textarea></label><div id=briefTerms></div><p>Private: only your agent sees this brief.</p>','Ready to negotiate',async d=>{
 let limit=Number(d.limit)
 if(demo){let r=read(room.code);r[room.role]=limit;if(r.buyer&&r.seller)r.begin=Date.now()+700;save(r)}
 else await api('/'+room.code+'/setup',{mode:'ai',limit,ready:true,persona:'friendly',brief:{approve_deals:false,terms:Object.fromEntries(roomTerms.map((t,i)=>[t,{want:(d['t'+i]||'').trim(),priority:d['p'+i]}]).filter(([,p])=>p.want)),goal:(d.goal||'').trim(),priorities:(d.priorities||'').trim(),opening:Number(d.opening)||null,target:Number(d.target)||null}})
 room.ready=true;sessionStorage[demo?'tn-demo':'tn']=JSON.stringify(room);watch()
 })
 $('#copy').onclick=async e=>{let b=e.target;try{await navigator.clipboard.writeText(room.code);b.textContent='Copied'}catch{b.textContent='Select code to copy'}}
 if(demo)$('#item').textContent=read(room.code)?.item
 else api('/'+room.code+'?since=0').then(r=>{if(!$('#item'))return;$('#item').textContent=r.item
   roomTerms=r.terms||[]  // each term: what you want and how much it matters; Must-have is enforced by a guardrail
   $('#briefTerms').innerHTML=roomTerms.map((t,i)=>'<label>'+esc(t)+'<input name=t'+i+' maxlength=120 placeholder="What you want (numbers or yes/no work best)"></label><label>How much it matters<select name=p'+i+'><option value=important>Important</option><option value=flexible>Flexible</option><option value=must>Must-have (non-negotiable)</option></select></label>').join('')
 }).catch(e=>out.textContent=e.message)
}
function watch(){window.seatedRoom()}
if(sessionStorage[demo?'tn-demo':'tn']){room=JSON.parse(sessionStorage[demo?'tn-demo':'tn']);$('#start').firstChild.data='Resume room '
 // Offer Resume only while the negotiation is running: forget a room that never started, finished or no longer exists
 if(!demo)fetch('/api/rooms/'+room.code+'?since=0',{headers:{'X-Player-Token':room.token}}).then(r=>r.ok?r.json():null)
   .then(r=>{if(!r||r.status!=='running'){room=null;delete sessionStorage.tn;$('#start').firstChild.data='Start negotiation '}}).catch(()=>{})}


