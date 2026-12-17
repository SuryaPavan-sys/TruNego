(() => {
 const id = name => document.getElementById(name)
 const header = id('identity')
 const home = document.querySelector('.topbar') ? '/' : 'index.html'
 const simulation = new URLSearchParams(location.search).has('demo')
 if(simulation)document.querySelectorAll('a[href="index.html"]').forEach(a=>a.href='index.html?demo')
 const page = name => home === '/' ? '/'+name+'.html' : name+'.html'
 id('links').innerHTML = ['Privacy','Terms','Cookies','How it works'].map((name,i)=>
   '<a href="'+page(['privacy','terms','cookies','how'][i])+(simulation?'?demo':'')+'">'+name+'</a>').join('')
 header.innerHTML = `
 <div id="guest"><button class="authBtn solid" id="login">Log in</button><button class="authBtn" id="signup">Sign up for free</button></div>
 <button id="avatar" aria-label="Profile menu" aria-controls="menuPanel" aria-expanded="false" hidden>
 <svg viewBox="0 0 24 24" fill="currentColor" width="23" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0116 0Z"/></svg></button>
 <div hidden id="menuPanel"><button id="profile">Profile</button><button id="account">Account</button><button id="openLibrary">History</button><button id="openDash">Analytics</button><button id="logout">Log out</button></div>`
 const theme = document.createElement('button')
 theme.id='theme'
 header.prepend(theme)
 const roomTheme=id('roomTheme')
 if(roomTheme){
   document.querySelector('.roomBrand').prepend(document.querySelector('header strong svg').cloneNode(true))
   roomTheme.onclick=()=>theme.click()
 }
 const root=document.documentElement
 function applyTheme(light){
   root.dataset.theme=light?'light':'dark'
   theme.title=light?'Switch to dark mode':'Switch to light mode'
   theme.setAttribute('aria-label',theme.title)
   theme.innerHTML='<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="1.7">'+
     (light?'<path d="M21 14A9 9 0 0110 3a9 9 0 1011 11Z"/>':'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>')+'</svg>'
   if(roomTheme){
     roomTheme.innerHTML=theme.innerHTML
     roomTheme.title=theme.title
     roomTheme.setAttribute('aria-label',theme.title)
   }
 }
 applyTheme(root.dataset.theme==='light')
 theme.onclick=()=>{
   const light=root.dataset.theme!=='light'
   applyTheme(light)
   localStorage.setItem('tn-theme',root.dataset.theme)
 }
 const footer=id('links').parentElement
 footer.insertAdjacentHTML('afterbegin','<span class="copyright">© '+new Date().getFullYear()+' TruNego</span>')
 const how=id('links').lastElementChild
 if(id('scene')) how.onclick=e=>{
   if(e.ctrlKey||e.metaKey||e.shiftKey)return
   e.preventDefault()
   const extra=document.querySelector('meta[name=hosted]')?'<div class="modes"><a href="/live">Advanced controls</a><a href="/?demo">Try a demo</a></div>':''
   card('How it works','<ol class="steps"><li>Create or join a room.</li><li>Set your private price limit.</li><li>Watch the agents negotiate.</li></ol>'+extra)
 }
 const dialog = document.createElement('dialog')
 dialog.id='accountBox'
 dialog.setAttribute('aria-labelledby','authTitle')
 document.body.append(dialog)
 const menu=id('menuPanel'), avatar=id('avatar')
 // Served by the TruNego server (not ?demo): real accounts. Opened as files or ?demo: the preview login.
 const hosted=!!document.querySelector('meta[name=hosted]')&&!simulation
 let active=!hosted&&sessionStorage.getItem('tn-preview')==='yes',user=null,afterLogin=null
 window.previewActive=()=>active
 window.signedIn=()=>!hosted||active
 window.openLogin=then=>{afterLogin=then||null;auth(false)}
 function toggle(show){
   menu.hidden=!show
   avatar.setAttribute('aria-expanded',String(show))
 }
 function update(value){
   active=value
   if(!hosted){if(value) sessionStorage.setItem('tn-preview','yes')
   else sessionStorage.removeItem('tn-preview')}
   id('guest').hidden=active
   avatar.hidden=!active
   toggle(false)
 }
 update(active)
 function card(title,content){
   dialog.innerHTML='<button id="dismissAuth" aria-label="Close">×</button><h2 id="authTitle">'+title+'</h2>'+content
   id('dismissAuth').onclick=()=>dialog.close()
   if(!dialog.open)dialog.showModal()
   dialog.querySelector('.authBtn')?.focus()
 }
 dialog.onclick=e=>{
   const r=dialog.getBoundingClientRect()
   if(e.target===dialog&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom))dialog.close()
 }
 const text=v=>String(v??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';')
 async function call(path,data){
   const res=await fetch('/api/auth/'+path,{method:data?'POST':'GET',headers:{'Content-Type':'application/json'},body:data?JSON.stringify(data):undefined})
   const body=await res.json().catch(()=>({}))
   if(!res.ok)throw Error(typeof body.detail==='string'?body.detail:'Check your details and try again.')
   return body
 }
 function auth(signup){
   if(hosted){
     card(signup?'Sign up for free':'Log in',`<p>${signup?'Create an account to start or join a room.':'Log in to start or join a room.'}</p>
     <form class="authForm">${signup?'<input name="name" required maxlength="60" autocomplete="name" placeholder="Your name">':''}
     <input name="email" type="email" required maxlength="120" autocomplete="email" placeholder="Email">
     <input name="password" type="password" required minlength="${signup?8:1}" maxlength="200" autocomplete="${signup?'new-password':'current-password'}" placeholder="Password${signup?' (8+ characters)':''}">
     <button class="authBtn solid" id="preview">${signup?'Create account':'Log in'}</button><output id="authError" aria-live="polite"></output></form>
     <button id="switchAuth">${signup?'Already registered? Log in':'New here? Sign up for free'}</button>`)
     id('switchAuth').onclick=()=>auth(!signup)
     dialog.querySelector('input').focus()
     dialog.querySelector('form').onsubmit=async e=>{
       e.preventDefault();const b=id('preview');b.disabled=true;id('authError').textContent=''
       try{
         user=(await call(signup?'signup':'login',Object.fromEntries(new FormData(e.target)))).user
         dialog.close();update(true)
         const next=afterLogin;afterLogin=null;if(next)next();else avatar.focus()
       }catch(err){id('authError').textContent=err.message;b.disabled=false}
     }
     return
   }
   card(signup?'Sign up for free':'Log in',`<p>Interface preview only. No account will be created.</p>
   <button class="authBtn solid" id="preview">Continue in preview</button>
   <button id="switchAuth">${signup?'Already registered? Log in':'New here? Sign up for free'}</button>`)
   id('switchAuth').onclick=()=>auth(!signup)
   id('preview').onclick=()=>{dialog.close();update(true);avatar.focus()}
 }
 id('login').onclick=()=>auth(false)
 id('signup').onclick=()=>auth(true)
 avatar.onclick=()=>{toggle(menu.hidden);if(!menu.hidden)id('profile').focus()}
 document.addEventListener('click',e=>{if(!header.contains(e.target)||menu.contains(e.target))toggle(false)})
 document.addEventListener('focusin',e=>{if(!header.contains(e.target))toggle(false)})
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!menu.hidden){toggle(false);avatar.focus()}})
 id('logout').onclick=async()=>{if(hosted){await call('logout',{}).catch(()=>{});user=null}update(false);id('login').focus()}
 if(hosted)call('me').then(r=>{user=r.user;update(!!user)}).catch(()=>{})
 for(const name of ['profile','account'])id(name).onclick=()=>{
   if(!active)return
   avatar.focus()
   if(hosted&&user)return card(name==='account'?'Account':'Profile','<p>'+text(user.name)+'<br>'+text(user.email)+'</p><a class="authBtn solid" href="/account">Open dashboard</a>')
   card(name==='account'?'Account':'Profile',name==='account'?'<p>Preview session. Account settings require a connected login service.</p>':'<p>No profile details yet.</p>')
 }
 for(const name of ['openLibrary','openDash'])id(name).onclick=()=>{if(active)location.assign(home+(simulation?'?demo':'')+'#'+name)}
 function preferences(){
   card('Cookie preferences','<p>Essential storage keeps your rooms available. Allow optional page counts?</p><button class="authBtn" id="noCounts">Decline</button> <button class="authBtn solid" id="yesCounts">Allow counts</button>')
   id('noCounts').onclick=()=>choose(false)
   id('yesCounts').onclick=()=>choose(true)
 }
 function count(){
   if(localStorage.getItem('tn-measurement-v1')!=='yes'||navigator.globalPrivacyControl)return
   const key='tn-count-'+(document.querySelector('#scene')?'arena':document.title)
   localStorage.setItem(key,String(Number(localStorage.getItem(key)||0)+1))
   if(document.querySelector('meta[name=hosted]'))fetch('/api/page-count',{method:'POST',credentials:'omit',referrerPolicy:'no-referrer'}).catch(()=>{})
 }
 function choose(allow){
   localStorage.setItem('tn-measurement-v1',allow?'yes':'no')
   dialog.close()
   id('notice')?.remove()
   count()
 }
 if(id('settings'))id('settings').onclick=preferences
 if(!localStorage.getItem('tn-measurement-v1') && id('scene')){
   footer.insertAdjacentHTML('afterbegin','<aside id="notice" aria-label="Cookie preferences">Allow page counts?<button id="decline">Decline</button><button id="allow">Allow</button></aside>')
   id('decline').onclick=()=>choose(false)
   id('allow').onclick=()=>choose(true)
 }else count()
})()
