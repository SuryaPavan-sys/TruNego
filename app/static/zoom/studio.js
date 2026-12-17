// Dynamic indexed meshes. Normals are rebuilt after joint posing so metal
// reflections follow the silhouette and the moving studio lights.
function studio(canvas,stage){
 const gl=canvas.getContext('webgl',{alpha:true,antialias:true,premultipliedAlpha:true})
 if(!gl)return null
 const program=gl.createProgram()
 function shader(type,src){
   const sh=gl.createShader(type);gl.shaderSource(sh,src);gl.compileShader(sh)
   if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(sh))
   gl.attachShader(program,sh)
 }
 shader(gl.VERTEX_SHADER,`
 attribute vec3 pos,normal,rest;
 attribute float material;
 varying vec3 n,p,local;
 varying float m;
 uniform vec4 cam;
 void main(){
   n=normal;p=pos;local=rest;m=material;
   gl_Position=vec4(pos.xy*cam.xy+cam.zw,-pos.z*.009,1.);
 }`)
 shader(gl.FRAGMENT_SHADER,`
 precision highp float;
 varying vec3 n,p,local;
 varying float m;
 uniform float light,ready;
 uniform sampler2D finish;
 float band(float x,float w){return exp(-abs(x)*w);}
 void main(){
   vec3 N=normalize(n);
   if(N.z<0.) N=-N;
   vec3 R=reflect(vec3(0.,0.,-1.),N);
   float rim=pow(1.-abs(N.z),3.);
   float key=max(0.,dot(N,normalize(vec3(.5,-1.,.18))));
   float top=max(0.,-N.y);
   float fabric=.024+.044*key+.039*top*top+.013*max(0.,-N.x);
   float v=fabric*m+.095*pow(key,8.)+rim*(.19+.24*top)+.18*pow(top,9.);
   if(m>5.5&&m<9.)v=.63+.32*key+.10*rim;
   if(m>9.){
     float strip=band(R.y+.62+.11*R.x+.06*light,18.)+.58*band(R.y+.49+.11*R.x+.06*light,32.);
     float side=band(R.x-.82+light*.11,26.)*smoothstep(-.35,.3,R.z);
     float chrome=.045+.35*top+.19*abs(R.y)+.55*rim+.44*side+.65*strip;
     float glass=.014+.08*key+.14*pow(top,3.)+.85*rim+.42*side+.85*strip;
     v=m<11.?glass:m<12.?chrome:m<13.?.4*chrome+.01:.98;
   }
   // The first render supplies surface detail in bind-pose coordinates.
   // Keep the view-dependent clear coat separate from the etched parts.
   if(local.y>159. && m>9.){
     vec2 uv=vec2(516.+3.48*local.x,177.-3.56*(local.y-172.))/vec2(1672.,941.);
     float detail=texture2D(finish,uv).g;
     float mask=ready*smoothstep(1.,6.,abs(local.z))*smoothstep(159.,164.,local.y);
     float crown=smoothstep(178.,185.,local.y);
     float bevel=band(R.y+.83-.1*R.x,20.)*smoothstep(172.,183.,local.y);
     v=mix(v,detail*.82+v*.30,mask)+crown*.085+.19*bevel;
     float d=length(local.xy-vec2(-1.,172.));
     if(abs(local.z)>9.1 && d<5.1){
       float a=atan(local.y-172.,local.x+1.);
       float grain=.12*sin(25.*d)+.18*cos(2.*a+light*.12);
       float edge=band(d-4.43,7.)+band(d-3.28,9.)+band(d-1.64,8.);
       v=.043+.39*detail*ready+.3*v+.59*edge+grain*.45+.13*band(d-2.6,2.);
     }
   }
   if(local.y>156.&&local.y<165.&&m>=11.&&abs(local.z)<6.1){
     v+=.18*pow(abs(sin(local.x*2.7)),12.);
   }
   if(m<2. && local.y<157.){
     float sleeve=smoothstep(20.,24.,abs(local.z));
     float folds=sin(local.y*1.08+local.x*.47+sin(local.x*.7));
     float elbow=exp(-.018*pow(abs(local.y-118.),2.));
     float shoulder=exp(-.036*pow(abs(local.y-148.),2.));
     v+=.042*key+.022*sleeve+.019*sleeve*folds*(elbow+.35*shoulder)+.055*top;
     if(sleeve>.5&&local.y>91.&&local.y<108.){
       float stud=length(vec2(local.x+2.1+(local.y-94.)*.24,mod(local.y-92.,2.3)-1.15));
       if(stud<.77 && local.y<101.)v=.03+.4*band(stud-.6,10.);
     }
   }
   if(m>=11.&&local.y<90.){float joint=abs(mod(local.y,2.8)-1.4);v=v*(.42+.58*smoothstep(.1,.45,joint))+.15*band(joint-.36,16.)+.13*rim;}

   if(v>.84)v=.84+.16*(1.-exp(-6.*(v-.84)));
   gl_FragColor=vec4(vec3(min(v,1.)),1.);
 }`)
 gl.linkProgram(program)
 if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program))
 gl.useProgram(program)
 const light=gl.getUniformLocation(program,'light')
 gl.uniform4f(gl.getUniformLocation(program,'cam'),stage?.01:6.45/300,stage?-5/537.5:-6.45/700,0,stage?1-950/537.5:1-1230/700)
 const texture=gl.createTexture()
 gl.bindTexture(gl.TEXTURE_2D,texture)
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE)
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE)
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR)
 gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4))
 function upload(){
   gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,finishMap)
   gl.uniform1f(gl.getUniformLocation(program,'ready'),1)
 }
 if(finishMap.naturalWidth)upload()
 else finishMap.addEventListener('load',upload,{once:true})
 const vb=gl.createBuffer(),ib=gl.createBuffer()
 gl.bindBuffer(gl.ARRAY_BUFFER,vb);gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,ib)
 const verts=new Float32Array(10*32000),indices=new Uint16Array(6*32000)
 for(const [name,size,offset] of [['pos',3,0],['normal',3,12],['material',1,24],['rest',3,28]]){
   const a=gl.getAttribLocation(program,name)
   gl.enableVertexAttribArray(a);gl.vertexAttribPointer(a,size,gl.FLOAT,false,40,offset)
 }
 gl.enable(gl.DEPTH_TEST)
 let count=0,line=0
 return {
   begin(t,paired=false){
     if(stage)gl.uniform4f(gl.getUniformLocation(program,'cam'),paired?1/150:.01,-5/537.5,0,1-950/537.5)
     gl.viewport(0,0,canvas.width,canvas.height);count=0;line=0;gl.clear(gl.DEPTH_BUFFER_BIT|gl.COLOR_BUFFER_BIT);gl.uniform1f(light,t)},
   mesh(rows,tone,rest){
     const stride=rows[0].length
     for(let i=0;i<rows.length;i++){
       const row=rows[i],lo=rows[Math.max(0,i-1)],hi=rows[Math.min(rows.length-1,i+1)]
       for(let j=0;j<stride;j++){
         const k=(j+1)%stride,A=row[(j+stride-1)%stride],B=row[k],C=lo[j],D=hi[j]
         const x=B[0]-A[0],y=B[1]-A[1],z=B[2]-A[2],u=D[0]-C[0],v=D[1]-C[1],w=D[2]-C[2]
         const offset=count*10
         verts.set(row[j],offset);verts.set(rest[i][j],offset+7)
         verts[offset+3]=y*w-z*v;verts[offset+4]=z*u-x*w;verts[offset+5]=x*v-y*u;verts[offset+6]=tone
         if(i){
           const next=count+k-j
           indices[line++]=count-stride;indices[line++]=next-stride;indices[line++]=count
           indices[line++]=count;indices[line++]=next-stride;indices[line++]=next
         }
         count++
       }
     }
   },
   end(){
     gl.bufferData(gl.ARRAY_BUFFER,verts.subarray(0,count*10),gl.DYNAMIC_DRAW)
     gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,indices.subarray(0,line),gl.DYNAMIC_DRAW)
     gl.drawElements(gl.TRIANGLES,line,gl.UNSIGNED_SHORT,0)
   }
 }
}



