// Orthographic mesh renderer. Geometry in centimetres, +X forward, +Y up.
// Each profile row describes height, rear edge, front edge and half-width.
(()=>{
const reduced=matchMedia('(prefers-reduced-motion: reduce)')
const {sin,cos,pow,max}=Math
function person(canvas,id,stage=false){
 const renderer=studio(canvas,stage),ctx=renderer?null:canvas.getContext('2d',{willReadFrequently:true}),button=document.querySelectorAll('.agent')[id]
 canvas.width=stage?1400:720;canvas.height=stage?1505:1680
 const parts=[]
 function loft(joint,rows,z=0,tone=1){
   const sides=renderer&&joint==='head'?40:24
   const rings=rows.map(([y,l,r,w])=>Array.from({length:sides},(_,i)=>{
     const a=i*Math.PI*2/sides
     return [(l+r+(r-l)*cos(a))/2,y,z+w*sin(a)]
   }))
   parts.push({joint,rings,tone})
 }
 function leg(s){
   let x=s*(id?4:6),z=s*10
   loft('base',[[0,-8,20,5],[1,-8,20,5.5],[3,-8,19,5.4],[4,-7,17,5],[6,-7,10,5],[10,-6,6,4]].map(([y,l,r,w])=>[y,l+x,r+x,w]),z,2.2)
   loft('base',[[6,-7,9,7],[9,-7,7,7],[10,-6,8,6],[13,-7,7,7],[34,-8,7,7],[43,-7,7,7],[48,-7,8,7],[50,-7,8,7],[52,-7,8,7],[54,-7,9,7],[57,-8,9,7.5],[63,-9,9,8],[73,-10,10,9],[89,-12,11,10],[100,-10,9,9]].map(([y,l,r,w])=>[y,l+x*(1-y/100),r+x*(1-y/100),w]),z,s>0?.8:.36)
 }
 function arm(s){
   const z=s*20,j=s>0?'arm':'far'
   for(let i=0;i<4;i++){
     let x=1+i*2
     const tip=75.5+Math.abs(i-1)*.68
     loft(j,[[tip,x-.55,x+.5,.5],[tip+.5,x-.85,x+.83,.86],[78,x-.9,x+.91,.93],[78.24,x-.78,x+.78,.8],[79,x-.91,x+.93,.98],[80.4,x-.91,x+.92,1],[80.65,x-.78,x+.82,.8],[81,x-.94,x+.94,1],[83.6,x-.98,x+.98,1.1]],z,12)
     parts.at(-1).digit=i
   }
   loft(j,[[81.6,.2,7.8,1.65],[82.5,-.2,8.2,2.28],[85,-.45,8.1,2.5],[87,-.1,7.6,2.45],[89,.15,6.5,2.25],[91,0,6,2.6]],z,12)
   loft(j,[[80,7,8,.7],[81,6.6,8.7,1.08],[83,6.4,9,1.28],[84,6,9,1.4],[88,4,7,1.5]],z+1,11)
   parts.at(-1).thumb=true
   loft(j,[[89,-1,7,4],[93,-2,7,4]],z,7)
   loft(j,[[91,-3,8,5],[108,-8,5,5.5],[116,-10,3,6],[118,-9,4,6],[120,-11,3,6],[125,-10,4,6],[146,-11,6,7],[150,-10,6,6],[153,-8,5,5],[155,-4,2,3],[155.5,-2,0,.3]],z,s>0?1:.45)
 }
 arm(-1);leg(-1);leg(1)
 loft('body',[[88,-14,12,20],[98,-13,12,19],[113,-10,11,17],[127,-12,12,19],[139,-13,13,21],[149,-12,10,23],[154,-9,8,21],[158,-6,6,9]])
 loft('body',[[149,-6,6,7],[161,-5,7,6],[169,-4,10,7]],0,.5)
 loft('body',[[151,-8,9,9],[156,-8,9,9],[159,-7,8,8]],0,8)
 loft('body',[[128,12,13,.3],[145,10,13,4],[155,6,10,7]],0,6)
 loft('body',[[127,12,13,1],[146,11,13.6,2],[151,10,12,3],[155,8,10,1]],0,.4)
 loft('body',[[120,11,12,1],[145,3,12,5],[149,2,9,6],[150,5,11,5],[157,-7,4,4]],8,1.55)
 // The helmet has a dark continuous visor, inset cheek plates and
 // concentric machined bearings on both sides of its neck and skull.
 for(const side of [-1,1]){
   for(let k=0;k<4;k++){
     const x=-4+k*2.4,z=side*(6.1+.8*Math.sin(k))
     loft('body',[[155,x-.72,x+.72,.77],[159,x-.7,x+.7,.75],[167,x-1.7,x-.37,.8],[170,x-2,x-.64,.73]],z,k%2?11:12)
   }
 }
 for(let i=0;i<5;i++){
   const h=158+i*1.45
   loft('body',[[h,-5,6,5.9],[h+.6,-5.2,6.2,6],[h+1,-5,6,5.9]],0,i%2?11:12)
 }
 loft('head',[[161,5,10,3],[163,-3,11,5],[166,-7,12,7],[171,-9,13,8],[176,-9,13,8.6],[180,-7,11,8],[183,-4,8,6],[184,1,4,2]],0,12)
 loft('head',[[159.7,10.4,11,.45],[160,9.2,11.8,2],[161.2,7,12.5,3.5],[164,5,13.45,5.8],[168,3,14.6,7.5],[172,1,15.15,8.65],[175,0,15,8.85],[178,0,14.1,8.3],[181,1,12,7],[183,1,9,5],[184,2,6,3]],0,10)
 loft('head',[[169,-9,-1,6],[173,-10,5,9],[177,-9.3,8,9.5],[180,-8,10,8.7],[182.8,-5,10,6.9],[184.5,-2,8,4.8],[185,1,5,2],[185.1,2,3,.4]],0,id?12:10)
 loft('head',[[179,-8,10,8.95],[179.35,-8,10,8.95]],0,11)
 for(const side of [-1,1]){
   loft('head',[[161,7,10,.55],[163,4,9,1.1],[166,0,7,1.35],[170,-3,5,1.2],[174,-4,5,.7]],side*6.6,12)
   loft('head',[[163,5,7,.4],[165,2,5,.5],[169,-1,2,.65]],side*7.7,11)
   function hub(radius,depth,tone){
     const rings=[[0,.97],[.15,1],[.36,.92],[.45,.02]].map(([d,r])=>Array.from({length:32},(_,j)=>{
       const a=j*Math.PI/16
       return [-1+radius*r*cos(a),172+radius*r*sin(a),side*(depth+d)]
     }))
     parts.push({joint:'head',rings,tone})
   }
   hub(5.1,8.8,12);hub(4.5,9.2,11);hub(3.94,9.6,10);hub(3.2,10,11);hub(2.7,10.4,12);hub(1.55,10.8,10);hub(.95,11.2,11)
 }


 arm(1)
 let focus=0,last=-100
 function draw(ms,pose){
   const gpu=pose?.pair||renderer
   if(!canvas.isConnected)return
   if(!stage&&(!document.getElementById('cinema').hidden||document.querySelector('dialog[open]')||ms-last<(gpu?14:33)))return
   const travel=stage?0:window.travel||0
   // Room playback can rewind its clock. Only the landing page uses hover smoothing. 
   const elapsed=Math.max(0,Math.min(60,ms-last))
   last=ms
   const active=!stage&&button.matches(':hover,:focus-visible,.on')
   if(!stage)focus+=(Number(active)-focus)*(1-Math.exp(-elapsed/155))
   let t=reduced.matches?0:ms*.001+id*2.4
   if(reduced.matches)focus=0
   const breath=sin(t*1.8),yaw=.095+id*.06+.035*sin(t*.8)+focus*.22
   if(gpu){if(!pose?.pair||!id)gpu.begin(sin(t*.65)*.25+focus+travel*2,!!pose?.pair)}
   else {ctx.setTransform(7.74,0,0,7.74,360,1476)
   if(stage)ctx.setTransform(7,0,0,7,700,1330)
   ctx.clearRect(-101,-192,202,220)}
   const {sit=0,step=0,bob=0,reach=0,lean=0}=pose||{}
   const {grip=0,clasp=0,pump=0,turnAway=0}=pose||{}
   // Solve shoulder and elbow angles for a common contact point in world space.
   const brace=.46+(pose?.brace||0)
   const distance=78.65+(id?-1:1)*(pose?.drift||0)
   const tx=distance*cos(brace)-(24+pump)*sin(brace)+2
   const ty=distance*sin(brace)+(24+pump)*cos(brace)-53
   const upper=Math.hypot(33,1), lower=Math.hypot(34,7)
   const hinge=Math.acos(Math.min(1,(tx*tx+ty*ty-upper*upper-lower*lower)/(2*upper*lower)))
   const shoulder=Math.atan2(tx,-ty)-Math.atan2(lower*sin(hinge),upper+lower*cos(hinge))+Math.atan2(1,33)
   const forearm=hinge-Math.atan2(7,34)-Math.atan2(1,33)
   const hip=-36*sit, drop=43*sit+bob
   function legPose(sign){
     let foot=step*sign, lift=pose?pose.lifts[sign>0?0:1]:0
     let dx=foot-hip,dy=91-drop-lift,d=Math.hypot(dx,dy)
     let bend=Math.sqrt(max(0,45.6**2-d*d/4))
     return {foot,lift,kx:(foot+hip)/2+dy*bend/d,ky:52+(lift-drop)/2+dx*bend/d}
   }
   const legs=[legPose(1),legPose(-1)]
   if(!gpu){ctx.fillStyle='#000b'
   ctx.beginPath();ctx.ellipse(5,0,25,2.3,0,0,7);ctx.fill()
   ctx.beginPath();ctx.moveTo(-14,0);ctx.lineTo(18,0);ctx.lineTo(-24,27);ctx.lineTo(-60,27);ctx.fill()}
   const scale=stage?1:(id?.984:1)
   const layers=turnAway>.5?[...parts.filter(p=>p.joint==='arm'),...parts.filter(p=>p.joint!=='arm'&&p.joint!=='far'),...parts.filter(p=>p.joint==='far')]:parts
   for(const {joint,rings,tone,digit,thumb} of layers){
     const head=joint==='head',arm=joint==='arm'||joint==='far'
     const gesture=pose?.gesture||0, hand=gesture*(joint==="far"?.28:1)
     const angle=head?(pose?.nod||0)+.024*sin(1.3*t)+focus*.055:arm?.028*sin(t*1.6+(joint==='far'?2:0))+.035*focus:0
     const rotation=head?(pose?.headTurn??turnAway):joint==='base'&&pose?.footTurn?pose.footTurn[rings[0][0][2]>0?0:1]:turnAway
     const a=(joint==='base'?.11:head?yaw+(pose?.look||0)+.47*focus+.66*travel:yaw+.13*travel)*(1-grip)+Math.PI*rotation
     // The seller faces left, so its right arm is on the far side.
     const shake=joint===(id===0?'arm':'far')?grip:0
     const side=joint==='arm'?1:-1
     const swing=-side*(pose?.swing??step*.016)
     const projected=rings.map(ring=>ring.map(([x,y,z])=>{
       if(joint!=='base'){
         if(joint==="body"&&tone===8)y-=.40*x
         let h=y-(head?160:151)
         let u=x*cos(angle)-h*sin(angle*(1-shake))
         y+=x*sin(angle*(1-shake))+h*(cos(angle*(1-shake))-1)
         x=u+(arm?1:Math.min(1,max(0,(y-99)/52)))*(.65*sin(t*.85)+focus*1.6)*(1-shake)
         y+=.62*breath*(1-shake)*(arm?1:Math.min(1,max(0,(y-95)/58)))
       }
       if(stage){
         if(joint==='base'){
           const {foot,lift,kx,ky}=legs[z>0?0:1]
           let f=Math.min(1,max(0,(y-7)/45)),g=Math.min(1,max(0,(y-52)/45))
           const kneeMix=Math.min(1,max(0,(y-46)/12))
           let theta=Math.atan2(kx-foot,ky-lift-7)*(1-kneeMix)+Math.atan2(hip-kx,97-drop-ky)*kneeMix
           theta*=Math.min(1,max(0,(y-10)/20))
           let lateral=x-sit*Math.sign(z)*(id?4:6)*(1-y/100)
           x=foot*(1-f)+kx*(f-g)+hip*g+lateral*cos(theta)
           y=y<7?y+lift:lift+7+(ky-lift-7)*f+(97-drop-ky)*g+max(0,y-97)
           y-=lateral*sin(theta)
         }else{
           if(arm){
             // Bring the two wrists to the same depth while keeping shoulders apart.
             z-=side*20*shake*Math.min(1,max(0,(151-y)/62))
             if(shake&&y<93){
               // Offset the palms in depth and articulate the fingers around
               // the opposite palm instead of passing through the other hand.
               const palm=Math.min(1,(93-y)/8)
               z-=side*shake*2.45*palm
               if(digit!=null){
                 // A staggered bend at the knuckle, middle and end joints.
                 const close=Math.min(1,max(0,clasp*1.3-.09*(3-digit)))
                 const length=max(0,83.6-y)
                 const a1=.23*shake+.36*close,a2=a1+.56*close,a3=a2+.84*close
                 const s1=Math.min(3.1,length),s2=Math.min(2.55,max(0,length-3.1)),s3=max(0,length-5.65)
                 y=83.6-s1*cos(a1)-s2*cos(a2)-s3*cos(a3)
                 z+=side*(s1*sin(a1)+s2*sin(a2)+s3*sin(a3)+(4.8-1.35*Math.min(1,length/7))*close)
                 x+=shake*(digit-1.5)*.12-close*length*.055
               }else if(thumb){
                 const bend=Math.min(1,max(0,(88-y)/7))
                 z+=side*clasp*5.2*bend
                 x+=shake*(2.6*sin(bend*1.93)-1.65*clasp*bend)
                 y+=shake*bend*(1.7-.65*clasp)
               }
               const roll=(pose?.roll||0)*palm
               const u=x-4
               x=4+u*cos(roll)+side*z*sin(roll)
               z=z*cos(roll)-side*u*sin(roll)
             }
             let elbow=1.29*reach+.84*hand+Math.abs(swing)*.52
             elbow+=(forearm-elbow)*shake
             if(y<118){
               if(y<89){let bend=(89-y)*hand; x+=bend*.48; y+=bend*.1}
               let h=y-118,u=x+3
               x=-3+u*cos(elbow)-h*sin(elbow)
               y=118+u*sin(elbow)+h*cos(elbow)
             }
             let rot=swing+.32*reach-.14*hand,h=y-151,u=x+2
             rot+=(shoulder-rot)*shake
             if(shake)rot+=.115*Math.sin(Math.PI*shake)
             if(!shake)rot+=.14*grip
             x=-2+u*cos(rot)-h*sin(rot)
             y=151+u*sin(rot)+h*cos(rot)
           }
           let h=y-98,u=x
           x=hip+u*cos(lean)+h*sin(lean)
           y=98-drop+h*cos(lean)-u*sin(lean)
         }
       }
       const px=x*cos(a)-z*sin(a)
       return [pose?.pair?(px-79)*(id?-1:1):px,-y*scale+.065*z,x*sin(a)+z*cos(a)]
     }))
     if(gpu){gpu.mesh(projected,tone,rings);continue}
     for(let i=1;i<projected.length;i++){
       const low=projected[i-1],high=projected[i]
       for(let j=0;j<low.length;j++){
         const k=(j+1)%low.length,A=low[j],B=low[k],C=high[k],D=high[j]
         let dx=B[0]-A[0],dz=B[2]-A[2],dy=B[1]-A[1],u=D[0]-A[0],v=D[1]-A[1],w=D[2]-A[2]
         let nz=dx*v-dy*u
         if(nz<=0)continue
         let nx=dy*w-dz*v,ny=dz*u-dx*w
         const length=Math.hypot(nx,ny,nz)
         nx/=length;ny/=length;nz/=length
         let rim=pow(1-nz,4)*(24+focus*30)
         let light=Math.min(238,Math.round((7+9*max(0,nx*.55-ny*.8)+29*pow(max(0,-ny),4)+rim)*(tone>=10?[1.2,5,2.4,10][tone-10]:tone)+(tone>=6&&tone<10?78:0)))
         ctx.strokeStyle=ctx.fillStyle='rgb('+light+','+light+','+light+')'
         ctx.lineWidth=.16;ctx.lineJoin='round'
         ctx.beginPath();ctx.moveTo(...A.slice(0,2));ctx.lineTo(B[0],B[1]);ctx.lineTo(C[0],C[1]);ctx.lineTo(D[0],D[1]);ctx.closePath();ctx.fill();ctx.stroke()
       }
     }
   }
   if(gpu&&(!pose?.pair||id))gpu.end()
 }
 if(!stage){draw(0);finishMap.addEventListener('load',()=>{last=-100;draw(performance.now())},{once:true})}
 draw.renderer=renderer
 return draw
}
window.makeActor=(c,i)=>person(c,i,true)
const actors=Array.from(document.querySelectorAll('#scene canvas'),person)
function frame(t){if(!reduced.matches)actors.forEach(draw=>draw(t));requestAnimationFrame(frame)}
requestAnimationFrame(frame)
})()












