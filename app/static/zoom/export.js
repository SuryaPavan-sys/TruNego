// Load the bundled renderer only on export. All report data stays on device.
function exportNegotiation(data){return renderPDF(data)}
function exportAnalytics(snapshot){return renderPDF({},snapshot)}
async function renderPDF({entries,rounds,price,score,code,subject,result},analytics=null){
 if(!window.PDFLib)await new Promise((resolve,reject)=>{
   const script=document.createElement('script')
   script.src='pdf-lib.min.js';script.onload=resolve;script.onerror=reject
   document.head.append(script)
 })
 const {PDFDocument,StandardFonts,grayscale}=window.PDFLib
 const doc=await PDFDocument.create()
 doc.setTitle(analytics?'TruNego | Analytics | '+analytics.period:'TruNego | Negotiation summary | '+code)
 doc.setAuthor('TruNego')
 const regular=await doc.embedFont(StandardFonts.Helvetica)
 const bold=await doc.embedFont(StandardFonts.HelveticaBold)
 const W=595,H=842,L=42,R=W-L
 let page
 const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d')
 const clean=s=>String(s).replace(/\t/g,'    ').replace(/[\x00-\x09\x0b-\x1f]/g,'')
 const compatible=s=>{try{regular.encodeText(s);return true}catch{return false}}
 const measure=(s,size,font=regular)=>{
   if(compatible(s))return font.widthOfTextAtSize(s,size)
   ctx.font=(font===bold?'bold ':'')+size*4+'px Arial'
   return ctx.measureText(s).width/4
 }
 function text(s,x,y,size=11,shade=1,font=regular,align='left'){
   s=clean(s)
   if(!s)return
   const width=measure(s,size,font)
   const left=x-(align==='right'?width:align==='center'?width/2:0)
   page.drawText(s,{x:left,y:H-y,size,font,color:grayscale(shade)})
 }
 // Preserve native scripts and other characters outside the standard PDF fonts.
 async function line(s,x,y,size=11,shade=1,font=regular){
   s=clean(s)
   if(compatible(s))return text(s,x,y,size,shade,font)
   const width=Math.ceil(measure(s,size,font)+3)
   canvas.width=width*4;canvas.height=Math.ceil(size*7)
   ctx.font=(font===bold?'bold ':'')+size*4+'px Arial'
   ctx.fillStyle='rgb('+[1,2,3].map(()=>Math.round(255*shade)).join(',')+')'
   ctx.fillText(s,1,size*5)
   const img=await doc.embedPng(canvas.toDataURL())
   page.drawImage(img,{x,y:H-y-size*.5,width,height:size*1.75})
 }
 function wrap(s,width,size){
   const rows=[]
   for(const para of String(s).split(/\r?\n/)){
     let row=''
     for(const word of clean(para).split(/(\s+)/u)){
       if(measure(row+word,size)<=width){row+=word;continue}
       if(row.trim())rows.push(row.trimEnd())
       row=''
       for(const ch of word.trimStart()){
         if(measure(row+ch,size)>width){rows.push(row);row=''}
         row+=ch
       }
     }
     rows.push(row.trimEnd())
   }
   return rows
 }
 function rule(x1,y1,x2,y2,shade=.24,thickness=.65,dashArray){
   page.drawLine({start:{x:x1,y:H-y1},end:{x:x2,y:H-y2},color:grayscale(shade),thickness,dashArray})
 }
 function sheet(){
   page=doc.addPage([W,H])
   page.drawRectangle({x:0,y:0,width:W,height:H,color:grayscale(.038)})
   text('TruNego',L,49,18,1,bold)
   text(analytics?'ANALYTICS  /  '+analytics.period.toUpperCase():'NEGOTIATION  /  '+code,R,48,9,.78,regular,'right')
   rule(L,66,R,66)
 }
 if(analytics){
   const {points,first,today,step,totals,segments}=analytics
   const [count,rate,avg,won,rated]=totals
   const fmt=(n,end='')=>n==null?'—':n.toLocaleString('en-IN',{maximumFractionDigits:1})+end
   const date=d=>new Date(d*86400000).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'})
   const range=date(first)+' – '+date(today)
   const unit=step===1?'Daily':step===7?'Weekly':step+'-day'
   function graph(metric,top,height){
     const values=points.map(p=>p.data[metric])
     const ceiling=metric?100:Math.max(4,Math.ceil(Math.max(...values)/4)*4)
     const left=83,right=R-4,dx=(right-left)/points.length
     const X=i=>left+(i+.5)*dx,Y=n=>top+height*(1-n/ceiling)
     for(let i=0;i<5;i++){
       const value=ceiling*i/4
       rule(left,Y(value),right,Y(value),.21)
       text(fmt(value,metric===1?'%':''),left-8,Y(value)+3,9,.73,regular,'right')
     }
     let prev=-1
     values.forEach((n,i)=>{
       const x=X(i)
       if(i%Math.ceil(57/dx)===0)text(points[i].tick,Math.min(x,right-16),top+height+18,8.5,.78,regular,'center')
       if(n==null)return
       if(metric===0){
         if(n)page.drawRectangle({x:x-dx*.32,y:H-top-height,width:dx*.64,height:height*n/ceiling,color:grayscale(.9)})
       }else{
         if(prev>=0)rule(X(prev),Y(values[prev]),x,Y(n),.9,1.55,i-prev>1?[3,4]:undefined)
         page.drawCircle({x,y:H-Y(n),size:3,color:grayscale(1)})
         prev=i
       }
     })
     if(values.every(v=>v==null))text('No scored agreements in this period.',left+12,top+height*.39,11,.86)
   }
   sheet()
   text('Negotiation analytics',L,126,35,1,bold)
   text(range,L,154,13,.83)
   rule(L,180,R,180)
   const labels=['NEGOTIATIONS','SUCCESS RATE','AVG. FAIRNESS']
   const notes=[won+' agreements',fmt(count-won)+' without a deal',rated+' scored deals']
   ;[fmt(count),fmt(rate,'%'),fmt(avg,' / 100')].forEach((v,i)=>{
     const x=[L,225,401][i]
     text(labels[i],x,207,9,.77,bold)
     text(v,x,248,Math.min(30,144*30/measure(v,30,bold)),1,bold)
     text(notes[i],x,270,10,.75)
   })
   rule(L,296,R,296)
   text('Outcomes',L,330,19,1,bold)
   let start=-Math.PI/2
   segments.forEach(([name,n],i)=>{
     const shade=[1,.55,.29][i],end=start+2*Math.PI*n/count
     if(n){
       const k=Math.ceil((end-start)*50)
       const arc=(a,r)=>[116+r*Math.cos(a),421+r*Math.sin(a)]
       const coords=[]
       for(let j=0;j<=k;j++)coords.push(arc(start+(end-start)*j/k,65))
       for(let j=k;j>=0;j--)coords.push(arc(start+(end-start)*j/k,52))
       page.drawSvgPath('M'+coords.map(p=>p.join(' ')).join(' L')+' Z',{x:0,y:H,color:grayscale(shade)})
     }
     start=end
     const y=382+i*40
     page.drawRectangle({x:225,y:H-y,width:9,height:9,color:grayscale(shade)})
     text(name,247,y,12,.9)
     text(fmt(n),455,y,12,1,bold,'right')
     text(fmt(n*100/count,'%'),R,y,12,.85,regular,'right')
     rule(225,y+13,R,y+13,.2)
   })
   text(fmt(rate,'%'),116,422,19,1,bold,'center')
   text('Success',116,439,9,.75,regular,'center')
   text('Negotiation volume',L,536,19,1,bold)
   text(unit+' totals',R,535,10,.8,regular,'right')
   graph(0,566,133)
   text('Includes completed sessions and simulations stored in this browser.',L,762,10,.73)
   sheet()
   text('Negotiation trends',L,119,29,1,bold)
   text(range+'    /    '+unit+' intervals',L,144,11,.8)
   text('Success rate',L,193,18,1,bold)
   text('Agreements divided by all completed negotiations.',L,214,10,.8)
   graph(1,242,158)
   text('Average fairness',L,483,18,1,bold)
   text('Mean score out of 100 across agreements with a fairness score.',L,504,10,.8)
   graph(2,532,158)
   text('Dots show measured values. Dashed lines span intervals without data.',L,758,10,.73)
   sheet()
   text('Period breakdown',L,119,29,1,bold)
   text(range+'    /    '+unit+' intervals',L,144,11,.8)
   const cols=[L,249,316,394,463,R]
   function row(cells,y,header=false){
     cells.forEach((cell,i)=>text(cell,cols[i],y,header?9:10,header?.7:.95,header?bold:regular,i?'right':'left'))
   }
   row(['PERIOD','TOTAL','DEALS','SUCCESS','SCORED','FAIRNESS'],181,true)
   rule(L,191,R,191)
   points.forEach(({title,data},i)=>{
     const [n,pct,score,agreements,scored]=data
     row([title,fmt(n),fmt(agreements),fmt(pct,'%'),fmt(scored),fmt(score)],207+i*17)
   })
   rule(L,214+points.length*17,R,214+points.length*17)
   row(['Overall',fmt(count),fmt(won),fmt(rate,'%'),fmt(rated),fmt(avg)],232+points.length*17)
   text('A dash indicates no applicable value. Overall rates use individual sessions.',L,769,9,.77)

 }else{
 function amount(v){return v==null?'—':Number(v).toLocaleString('en-IN',{maximumFractionDigits:2})}
 sheet()
 text(result.toUpperCase(),L,105,10,.75,bold)
 text('Negotiation summary',L,153,36,1,bold)
 const item=wrap(subject,506,11)
 for(let i=0;i<item.length;i++)await line(item[i],L,178+15*i,11,.8)
 const top=184+15*item.length
 rule(L,top,R,top)
 const metrics=[['FINAL PRICE',price==null?'No deal':'₹'+amount(price),L,214],['ROUNDS',String(rounds),285,82],['FAIRNESS',score==null?'N/A':Number(score.toFixed(1))+' / 100',394,156]]
 for(const [label,value,x,space] of metrics){
   text(label,x,top+26,9,.72,bold)
   const size=Math.min(29,29*space/measure(value,29,bold))
   await line(value,x,top+64,size,1,bold)
 }
 rule(L,top+87,R,top+87)
 text(score==null?'Fairness was not scored for this negotiation.':'A score of 100 represents an equal split of the available gains.',L,top+108,10,.78)
 text('Offer history',L,top+164,20,1,bold)
 rule(367,top+160,388,top+160,1,1.6);text('Buyer',396,top+164,10)
 rule(458,top+160,481,top+160,.78,1.6,[5,3]);text('Seller',490,top+164,10)
 const offers=entries.filter(e=>e.offer!=null)
 const base=top+406
 if(offers.length){
   const values=offers.map(e=>Number(e.offer)),lo=Math.min(...values),hi=Math.max(...values)
   const left=L+Math.max(52,measure(amount(hi),10)+18),right=R-10
   const X=r=>rounds<2?(left+right)/2:left+(r-1)*(right-left)/(rounds-1)
   const Y=v=>lo===hi?base-93:base-186*(v-lo)/(hi-lo)
   text('PRICE  /  INR',L,top+194,8,.7)
   for(let i=0;i<5;i++){
     const v=lo+(hi-lo)*i/4
     rule(left,Y(v),right,Y(v))
     text(amount(v),left-12,Y(v)+3,9,.8,regular,'right')
     if(lo===hi)break
   }
   for(let r=1;r<=rounds;r++)text(String(r),X(r),base+22,9,.82,regular,'center')
   text('ROUND',(left+right)/2,base+42,8,.7,regular,'center')
   for(const role of ['seller','buyer']){
     let prev
     const seller=role==='seller'
     for(const e of offers.filter(v=>v.role===role)){
       const x=X(e.round),y=Y(e.offer)
       if(prev)rule(prev.x,prev.y,x,y,seller?.73:1,1.8,seller?[6,4]:undefined)
       if(seller)page.drawRectangle({x:x-4,y:H-y-4,width:8,height:8,borderWidth:1.3,borderColor:grayscale(.85),color:grayscale(.04)})
       else page.drawCircle({x,y:H-y,size:3,color:grayscale(1)})
       prev={x,y}
     }
   }
 }else text('No prices were proposed.',L,top+220,12,.8)
 rule(L,730,R,730)
 text(entries.length+' turns   /   '+rounds+' rounds',L,757,11,.8)
 text('Transcript on the next page',R,757,11,.8,regular,'right')
 let cursor
 function transcriptPage(){
   sheet()
   text('Conversation transcript',L,115,26,1,bold)
   cursor=155
 }
 transcriptPage()
 if(!entries.length)text('No conversation recorded.',L,cursor,12,.8)
 for(const e of entries){
   const rows=wrap((e.message??'').replaceAll('₹','INR '),R-L-5,11.5)
   const need=52+rows.length*17
   if(cursor+Math.min(need,610)>781&&cursor>155)transcriptPage()
   for(let i=0;i<rows.length;i++){
     if(i===0||cursor>763){
       if(cursor>763)transcriptPage()
       rule(L,cursor-10,R,cursor-10)
       text('ROUND '+e.round+'     /     '+e.role.toUpperCase()+(i?'    (continued)':''),L,cursor+9,10,.8,bold)
       const tag=({accept:'Accepted',walk_away:'Declined',offer:'Offer'})[e.action]||'Turn'
       text(tag+(e.offer!=null?'   INR '+amount(e.offer):''),R,cursor+9,11,1,bold,'right')
       cursor+=32
     }
     await line(rows[i],L,cursor,11.5,.94)
     cursor+=17
   }
   cursor+=21
 }
 }
 const pages=doc.getPages()
 pages.forEach((p,i)=>{
   page=p;rule(L,787,R,787)
   text('TRUNEGO   /   '+(analytics?['OVERVIEW','TRENDS','PERIOD DATA'][i]:i?'TRANSCRIPT':'SUMMARY'),L,810,8,.65)
   text((i+1)+'   /   '+pages.length,R,810,9,.8,regular,'right')
 })
 const url=URL.createObjectURL(new Blob([await doc.save()],{type:'application/pdf'}))
 const link=document.createElement('a')
 link.href=url;link.download=analytics?'TruNego-Analytics-'+analytics.period.replaceAll(' ','-')+'-'+new Date(analytics.today*86400000).toISOString().slice(0,10)+'.pdf':'TruNego-'+code+'.pdf'
 document.body.append(link);link.click();link.remove()
 setTimeout(()=>URL.revokeObjectURL(url),60000)
}


