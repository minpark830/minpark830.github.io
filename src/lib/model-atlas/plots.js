function paint(id,s){
 const el=document.querySelector('#plot'),ctx=el.getContext('2d'),W=el.clientWidth,H=el.clientHeight;
 if(!W||!H)return;
 const dpr=Math.min(3,window.devicePixelRatio||1);el.width=Math.round(W*dpr);el.height=Math.round(H*dpr);
 ctx.setTransform(dpr,0,0,dpr,0,0);
 function text(str,x,y,color=ink,size=13,align='left',bold=false){ctx.fillStyle=color;ctx.font=(bold?'600 ':'')+size+'px system-ui, sans-serif';ctx.textAlign=align;ctx.textBaseline='middle';ctx.fillText(str,x,y)}
 function line(x,y,x2,y2,col,width=1,dash=[]){ctx.beginPath();ctx.setLineDash(dash);ctx.strokeStyle=col;ctx.lineWidth=width;ctx.moveTo(x,y);ctx.lineTo(x2,y2);ctx.stroke();ctx.setLineDash([])}
 function dot(x,y,r,c){ctx.beginPath();ctx.arc(x,y,r,0,2*Math.PI);ctx.fillStyle=c;ctx.fill()}
 function rect(x,y,w,h,c){ctx.fillStyle=c;ctx.fillRect(x,y,w,h)}
 function axes(x0,x1,y0,y1,xTicks,yTicks,xlabel,ylabel){
  const l=38,r=W-17,t=24,b=H-40, X=x=>l+(x-x0)*(r-l)/(x1-x0),Y=y=>b-(y-y0)*(b-t)/(y1-y0);
  for(const v of xTicks){line(X(v),t,X(v),b,'#dce2ee',1,[2,4]);text(v,X(v),b+12,'#5d687b',11,'center')}
  for(const v of yTicks){line(l,Y(v),r,Y(v),'#dce2ee',1,[2,4]);text(v,l-8,Y(v),'#5d687b',11,'right')}
  line(l,b,r,b,'#99a6ba');line(l,t,l,b,'#99a6ba');text(xlabel,(l+r)/2,H-8,'#526076',12,'center');text(ylabel,l,10,'#526076',12);
  ctx.save();ctx.beginPath();ctx.rect(l-3,t-3,r-l+6,b-t+6);ctx.clip();
  return {X,Y};
 }
 function curve(X,Y,start,end,fn,col,steps=200){ctx.beginPath();for(let i=0;i<=steps;i++){const x=start+(end-start)*i/steps;if(i)ctx.lineTo(X(x),Y(fn(x)));else ctx.moveTo(X(x),Y(fn(x)))}ctx.strokeStyle=col;ctx.lineWidth=2.5;ctx.stroke()}
 function box(x,y,w,h,label,sub,color){rect(x,y,w,h,'#f4f6fc');ctx.strokeStyle=color;ctx.lineWidth=1.4;ctx.strokeRect(x,y,w,h);text(label,x+w/2,y+h*.33,color,13,'center',true);text(sub,x+w/2,y+h*.70,ink,14,'center')}
 switch(id){
 case 'regression':{const {X,Y}=axes(0,10,0,10,[0,2,4,6,8,10],[0,2,4,6,8,10],'Input (x)','Output (y)');for(const [x,y] of scatter)line(X(x),Y(y),X(x),Y(s.m*x+s.b),'#8195bb',1.4,[3,3]);curve(X,Y,0,10,x=>s.m*x+s.b,orange);for(const [x,y] of scatter)dot(X(x),Y(y),3.9,blue);ctx.restore();break}
 case 'classification':{const {X,Y}=axes(0,10,-.08,1.08,[0,2,4,6,8,10],[0,.25,.5,.75,1],'Input (x)','Probability');curve(X,Y,0,10,x=>sigmoid(x-s.center),green);line(X(0),Y(s.threshold),X(10),Y(s.threshold),orange,2,[5,3]);for(const [x,y] of labels)dot(X(x),Y(y),4,blue);ctx.restore();break}
 case 'descent':{const path=s.path||[0],r=Math.max(3,...path.map(w=>Math.abs(w-2)))*1.1,top=r*r;const {X,Y}=axes(2-r,2+r,0,top,[2-r/1.1,2,2+r/1.1].map(v=>+v.toPrecision(2)),[0,+(top/2).toPrecision(2),+top.toPrecision(2)],'Weight (w)','Squared loss');curve(X,Y,2-r,2+r,x=>(x-2)**2,blue);for(let i=0;i<path.length;i++){const x=path[i],loss=(x-2)**2;if(i){const p=path[i-1];line(X(p),Y((p-2)**2),X(x),Y(loss),orange,1.5,[4,3])}dot(X(x),Y(loss),i===path.length-1?6:3.5,orange)}ctx.restore();break}
 case 'generalization':{const {X,Y}=axes(0,6.4,0,5,[0,1,2,3,4,5,6],[0,1,2,3,4,5],'Input (x)','Output (y)');curve(X,Y,0,6.4,x=>knn(x,s.k),green,450);for(const [data,col] of [[training,blue],[testing,orange]])for(const [x,y] of data)dot(X(x),Y(y),4,col);ctx.restore();break}
 case 'network':{const v=network(s),xs=[W*.13,W*.5,W*.87],ys=[H*.34,H*.72],r=Math.min(22,W*.064),end=H*.53;
 ['Inputs','ReLU units','Output'].forEach((t,i)=>text(t,xs[i],H*.1,'#596777',13,'center',true));
 for(const y of ys)for(const j of ys)line(xs[0],y,xs[1],j,'#abb9d9',2);
 ys.forEach((y,i)=>line(xs[1],y,xs[2],end,i?orange:blue,i?Math.abs(s.weight)+1:2));
 function node(x,y,n,col){dot(x,y,r+2,col);dot(x,y,r,'#fafbff');text(n,x,y,col,15,'center',true)}
 [v.x,v.y].forEach((n,i)=>node(xs[0],ys[i],n,blue));[v.u,v.v].forEach((n,i)=>node(xs[1],ys[i],n,purple));node(xs[2],end,+v.out.toFixed(1),orange);text('Weights into output: +1 and '+s.weight.toFixed(1),W/2,H*.92,ink,13,'center');break}
 case 'backprop':{const v=backward(s),gap=8,w=(W-3*gap-8)/4,y=H*.31,h=66;const nodes=[['Weight',s.w],['Hidden',v.h],['Output',v.y],['Loss',v.L]];nodes.forEach(([name,val],i)=>{const x=4+i*(w+gap);if(i<3)line(x+w,y+h/2,x+w+gap,y+h/2,blue,2);box(x,y,w,h,name,val.toFixed(2),blue)});const bx=4,ex=W-4,y2=y+h+25;line(bx+4,y2,ex,y2,orange,2);line(bx+4,y2,bx+11,y2-4,orange,2);line(bx+4,y2,bx+11,y2+4,orange,2);text('Backward gradient  '+v.g.toFixed(4),W/2,y2+22,orange,13,'center',true);break}
 case 'tokens':{const word=['lower','wider','lowest'][s.word],parts=tokenize(word,s.steps);function row(a,y,title){text(title,6,y-19,ink,13,'left',true);const gap=4,unit=(W-12-(a.length-1)*gap)/word.length;let x=6;for(const t of a){const w=t.length*unit;rect(x,y,w,37,'#e9edff');ctx.strokeStyle='#8496de';ctx.lineWidth=1;ctx.strokeRect(x,y,w,37);text(t,x+w/2,y+19,blue,16,'center',true);x+=w+gap}}
 row([...word],H*.23,'Starting characters');row(parts,H*.65,'After '+s.steps+' rules');text(s.steps?'Latest rule: '+vocabRules[s.steps-1].join(' + ')+' → '+vocabRules[s.steps-1].join(''):'Starting vocabulary',6,H-14,'#526074',13);break}
 case 'attention':{const l=46,t=27,cw=Math.min((W-l-10)/4,(H-t-18)/4*2),ch=Math.min((H-t-12)/4,cw);
 attWords.forEach((w,j)=>text(w,l+(j+.5)*cw,13,ink,13,'center',true));
 attWords.forEach((w,i)=>{text(w,l-6,t+(i+.5)*ch,i===s.query?blue:ink,13,'right',i===s.query);const p=attention(i,s.scale);
 for(let j=0;j<4;j++){const x=l+j*cw,y=t+i*ch,val=p[j],mask=j>i;rect(x+1,y+1,cw-2,ch-2,mask?'#e9ecf0':'rgb('+[Math.round(238-179*val),Math.round(243-153*val),Math.round(255-51*val)].join(',')+')');text(mask?'—':(100*val).toFixed(0)+'%',x+cw/2,y+ch/2,mask?'#7b8594':val>.60?'#fff':'#253555',13,'center')}
 if(i===s.query){ctx.strokeStyle=blue;ctx.lineWidth=2;ctx.strokeRect(l,t+i*ch,cw*4,ch)}});break}
 case 'language':{const row=predictions[s.prompt],p=row.prob[Math.round((s.temp-.5)*4)],left=Math.min(88,W*.23),bar=W-left-62,top=16,h=(H-22)/5,largest=p[0];p.forEach((v,i)=>{const y=top+i*h; text(row.labels[i].trim()||'space',left-7,y+h*.34,ink,13,'right',true);rect(left,y,bar,h*.63,'#f0f2f8');rect(left,y,bar*v/largest,h*.63,i===0?blue:'#91a2e5');text((100*v).toFixed(1)+'%',left+bar+5,y+h*.34,ink,12)});break}
 }
}
