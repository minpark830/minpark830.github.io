const el=id=>document.getElementById(id);
const memory=new Map();
let current=null,state=null;
function initial(lesson){return Object.fromEntries(lesson.controls.filter(c=>c.key).map(c=>[c.key,c.value]))}
function update(){
 if(!current||el('reader').hidden)return;
 current.controls.forEach(c=>{if(!c.key)return;const field=el('field-'+c.key);field.value=state[c.key];const out=el('value-'+c.key);if(out)out.textContent=Number.isInteger(c.step)?String(state[c.key]):state[c.key].toFixed(c.step<.1?2:1)});
 const [label,value,note]=current.metric(state);el('metricLabel').textContent=label;el('metric').textContent=value;el('metricNote').textContent=note;
 const description=[current.plot,...current.controls.filter(c=>c.key).map(c=>c.label+' '+(c.options?c.options[state[c.key]]:Number(state[c.key].toFixed(3)))),label+' '+value,note];if(current.id==='language'){
  const row=predictions[state.prompt],probs=row.prob[Math.round((state.temp-.5)*4)];
  description.push(row.labels.map((t,i)=>t.trim()+' '+(probs[i]*100).toFixed(2)+'%').join(', '))
 }else if(current.id==='attention'){
  description.push(attention(state.query,state.scale).map((v,i)=>attWords[i]+' '+(v*100).toFixed(1)+'%').join(', '))
 }else if(current.id==='tokens'){
  description.push('Token sequence '+tokenize(['lower','wider','lowest'][state.word],state.steps).join(', '))
 }
 el('plotDesc').textContent=description.join('. ');el('plot').setAttribute('aria-label',current.plot);paint(current.id,state);updateWorked(current.id,state);
}
function controls(){
 const panel=el('controls');panel.replaceChildren();
 for(const c of current.controls){
  if(c.run){const btn=document.createElement('button');btn.type='button';btn.className='action';btn.textContent=c.label;btn.onclick=()=>{c.run(state);update()};panel.append(btn);continue}
  const div=document.createElement('div');div.className='setting';
  const row=document.createElement('div');row.className='ctlrow';const label=document.createElement('label');label.htmlFor='field-'+c.key;label.textContent=c.label;row.append(label);div.append(row);
  let field;
  if(c.options){field=document.createElement('select');c.options.forEach((v,i)=>field.add(new Option(v,i)))}else{
   field=document.createElement('input');field.type='range';field.min=c.min;field.max=c.max;field.step=c.step;
   const output=document.createElement('output');output.htmlFor='field-'+c.key;output.id='value-'+c.key;row.append(output)
  }
  field.id='field-'+c.key;field.addEventListener(c.options?'change':'input',()=>{state[c.key]=Number(field.value);update()});div.append(field);
  if(!c.options){const limits=document.createElement('div');limits.className='limits';limits.setAttribute('aria-hidden','true');[c.min,c.max].forEach(v=>{const span=document.createElement('span');span.textContent=v;limits.append(span)});div.append(limits)}
  panel.append(div)
 }
}
function setLink(link,lesson,prefix){link.hidden=!lesson;if(lesson){link.href='#'+lesson.id;link.textContent=prefix+lesson.title}}
function closeMenu(){el('chapters').classList.remove('open');el('guideBtn').setAttribute('aria-expanded','false')}
function route(){
 const key=location.hash.slice(1)||'regression',about=key==='guide';closeMenu();el('reader').hidden=about;el('about').hidden=!about;
 document.querySelectorAll('.chapter').forEach(a=>a.removeAttribute('aria-current'));
 if(about){document.title='About this guide · Model Atlas';window.scrollTo(0,0);return}
 current=lessons.find(l=>l.id===key)||lessons[0];const i=lessons.indexOf(current);
 if(!memory.has(current.id))memory.set(current.id,initial(current));state=memory.get(current.id);
 document.querySelector('[href="#'+current.id+'"].chapter').setAttribute('aria-current','page');
 document.title=current.title+' · Model Atlas';el('section').textContent=groups[current.group]+'  /  Lesson '+String(i+1).padStart(2,'0');
 for(const id of ['title','lead','task','intuitionTitle','intuition','formula','details'])el(id).textContent=current[id];el('plotTitle').textContent=current.plot;
 el('legend').replaceChildren(...current.legend.map(([name,col,type])=>{const span=document.createElement('span');span.className='key '+(type||'');span.style.setProperty('--sw',col);const mark=document.createElement('i');mark.setAttribute('aria-hidden','true');span.append(mark,document.createTextNode(name));return span}));
 el('derivation').innerHTML=mathematics[current.id];
 controls();update();setLink(el('prev'),lessons[i-1],'Previous · ');setLink(el('next'),lessons[i+1],'Next · ');if(!lessons[i+1]){el('next').href='#guide';el('next').textContent='About the examples';el('next').hidden=false}window.scrollTo(0,0)
}
groups.forEach((g,j)=>{const h=document.createElement('div');h.className='group-title';h.textContent=g;el('nav').append(h);
 lessons.forEach((l,i)=>{if(j!==l.group)return;const a=document.createElement('a');a.href='#'+l.id;a.className='chapter';const num=document.createElement('span');num.className='num';num.textContent=String(i+1).padStart(2,'0');a.append(num,document.createTextNode(l.title));a.addEventListener('click',closeMenu);el('nav').append(a)})});
el('guideBtn').onclick=()=>el('guideBtn').setAttribute('aria-expanded',String(el('chapters').classList.toggle('open')));
el('reset').onclick=()=>{state=initial(current);memory.set(current.id,state);update()};
document.querySelector('.skip').onclick=e=>{e.preventDefault();const target=el('reader').hidden?el('about'):el('reader');target.setAttribute('tabindex','-1');target.focus()};
el('jumpMath').onclick=()=>{el('mathHeading').focus();el('mathNotes').scrollIntoView()};
el('toControls').onclick=()=>{el('controls').querySelector('input, select, button').focus();document.querySelector('.lab').scrollIntoView()};
window.addEventListener('hashchange',route);new ResizeObserver(()=>{if(current&&!el('reader').hidden)paint(current.id,state)}).observe(el('plot'));
route();
