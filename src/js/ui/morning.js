'use strict';
const $=s=>document.querySelector(s), all=s=>[...document.querySelectorAll(s)];
const root=document.documentElement, motion=matchMedia('(prefers-reduced-motion: reduce)');
const theme=$('#theme'), menu=$('#menu'), install=$('#install'), journey=$('#journey');
theme.setAttribute('aria-checked',root.classList.contains('night'));
theme.onclick=()=>{
  const apply=()=>{
    const night=root.classList.toggle('night');
    theme.setAttribute('aria-checked',night);
    try{localStorage.setItem('dawnstride-theme',night?'dark':'light')}catch{}
  };
  if(motion.matches||!document.startViewTransition)return apply();
  const box=theme.getBoundingClientRect();
  const center=' at '+(box.left+box.width/2)+'px '+(box.top+box.height/2)+'px)';
  document.startViewTransition(apply).ready.then(()=>root.animate(
    {clipPath:['circle(0px'+center,'circle('+Math.ceil(Math.hypot(innerWidth,innerHeight))+'px'+center]},
    {duration:640,easing:'cubic-bezier(.2,.72,.26,1)',pseudoElement:'::view-transition-new(root)'}
  )).catch(()=>{});
};
if(!motion.matches && window.gsap){
  if(!location.hash && !scrollY){
    const delay=root.classList.contains('first') ? .32 : 0;
    gsap.from('.land',{scale:1.032,duration:1.9,ease:'power2.out',delay});
    gsap.from('.hero-copy>*',{y:18,opacity:0,duration:.59,ease:'power3.out',stagger:.055,delay,clearProps:'all'});
  }
  const observer=new IntersectionObserver(entries=>{
    const batch=entries.filter(e=>e.isIntersecting).map(e=>e.target);
    if(!batch.length)return;
    batch.forEach(t=>observer.unobserve(t));
    gsap.from(batch,{opacity:0,y:18,stagger:.045,duration:.5,ease:'power3.out',clearProps:'all'});
  },{threshold:0,rootMargin:'0px 0px 85px 0px'});
  all('.reveal').forEach(t=>observer.observe(t));
  all('details').forEach(t=>t.ontoggle=()=>{if(t.open)gsap.from(t.querySelector('p'),{opacity:0,y:-6,duration:.28,clearProps:'all'})});
}
$('#menu nav').innerHTML=$('header nav').innerHTML;
$('#hamb').onclick=()=>menu.showModal();
all('#menu nav a').forEach(a=>a.onclick=()=>menu.close());
all('dialog').forEach(d=>{
  d.querySelector('.x').onclick=()=>d.close();
  d.onclick=e=>{
    const r=d.getBoundingClientRect();
    if(e.target===d&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom))d.close();
  };
});
function platform(index){
  $('#platforms').classList.toggle('android',!!index);
  all('#platforms button').forEach((b,i)=>b.setAttribute('aria-pressed',i===index));
  $('#ios').hidden=!!index;$('#android').hidden=!index;
}
platform(+/Android/i.test(navigator.userAgent));
all('#platforms button').forEach((b,i)=>b.onclick=()=>platform(i));
all('[data-install]').forEach(b=>b.onclick=()=>{
  if(menu.open)menu.close();
  install.showModal();
});
// An illustrative replay only. No credentials, health records or network writes.
const route=$('#route'), trail=$('#covered'), runner=$('#runner'), pause=$('#pause');
const length=route.getTotalLength(),point=n=>route.getPointAtLength(length*n/120);
trail.setAttribute('d',route.getAttribute('d'));
// Same schedule as the v1 challenge. A preview never authorises a claim.
const rewards=[
  [10,'major','sun'],[30,'major','blue'],[45,'small','lake'],[60,'major','lake'],
  [70,'small','sun'],[80,'small','blue'],[90,'major','moon'],[98,'small','lake'],
  [105,'small','sun'],[113,'small','moon'],[120,'final','medal']
];
const milestones=rewards.map(r=>r[0]);
const face=$('#gift-face');
function selectReward(day,kind,art){
  const title={major:'Major gift card',small:'Small gift card',final:'Finisher’s medal'}[kind];
  all('.reward-row button').forEach(btn=>btn.setAttribute('aria-pressed',Number(btn.dataset.day)===day));
  $('#photos').textContent=day;
  $('#steps').textContent=(day*10000).toLocaleString('en-IN');
  $('#card-title').textContent='Day '+day+' · '+title;
  $('#card-name').textContent=kind==='final'?'Finisher’s medal':kind==='small'?'Small gift card':'Gift card';
  $('#card-day').textContent='Day '+day;
  face.dataset.art=art;
  if(!motion.matches && face.animate)face.animate([
    {transform:'perspective(650px) rotate(-5deg) rotateY(-15deg) translateY(9px)',opacity:.77},
    {transform:'perspective(650px) rotate(-4deg) rotateY(0)',opacity:1}
  ],{duration:390,easing:'cubic-bezier(.2,.8,.3,1)'});
}
for(const [day,kind,art] of rewards){
  const b=document.createElement('button');
  b.textContent='Day '+day;
  b.dataset.day=day;b.setAttribute('aria-pressed',day===10);
  b.onclick=()=>selectReward(day,kind,art);
  $('#'+kind).append(b);
}
$('#see-rewards').onclick=()=>journey.close();

let position=0,playing=false,frame=0,then=0;
const markers=milestones.map(d=>{
  const b=document.createElement('button'),p=point(d);
  b.textContent='Day '+d;
  b.onclick=()=>{setPlaying(false);position=d;paint()};
  const minor=rewards.find(r=>r[0]===d)[1]==='small';
  if(!minor)$('#days').append(b);
  const marker=document.createElementNS('http://www.w3.org/2000/svg','g');
  marker.setAttribute('transform','translate('+p.x+' '+p.y+')');
  marker.innerHTML='<circle r="12" fill="#092e2b" stroke="currentColor" stroke-width="2"/><path d="M-6 -3H6V5H-6Z M0 5V-4C-7 -10 -8 -3 0 -3C7 -10 8 -3 0 -3 M-6 0H6" fill="none" stroke="currentColor" stroke-width="1.5"/>';
  if(minor)marker.setAttribute('transform',marker.getAttribute('transform')+' scale(.76)');
  if(d===120)marker.innerHTML='<circle r="13" fill="#092e2b" stroke="currentColor" stroke-width="2"/><path d="M-7 -7L-2 1H2L7 -7H2L0 -4L-2 -7Z" fill="currentColor"/><circle cy="4" r="4" fill="currentColor"/>';
  $('#markers').append(marker);
  return {d,b,marker};
});
function paint(){
  const d=Math.floor(position),p=point(position),t=position*.95;
  if($('#day').textContent!==String(d)){
    const cards=milestones.filter(n=>n<=d&&n<120);
    const next=milestones.find(n=>n>d);
    $('#card-status').textContent=d===120?'10 cards · Day 120 medal':!cards.length?'First gift card on Day 10':cards.length+' / 10 cards · '+(next===120?'Medal':'Next card')+' on Day '+next;
  }
  $('#day').textContent=d;
  $('#xp').textContent=(d*50).toLocaleString('en-IN')+' preview XP';
  trail.setAttribute('stroke-dasharray',position+' 121');
  runner.setAttribute('transform','translate('+p.x+' '+(p.y-5-2*Math.abs(Math.sin(t)))+')');
  [1,-1].forEach((side,i)=>{
    const s=side*Math.sin(t),x=s*7+2,y=-8-4*s;
    $('#leg'+(i+1)).setAttribute('d','M0 -15L'+x+' '+y+' L'+(s*13-3)+' '+(-6+6*s)+' l4 0');
  });
  markers.forEach(({d:day,b,marker})=>{
    b.classList.toggle('done',day<=d);marker.style.color=day<=d?'#ffbd68':'#fffbe7';
  });
  pause.textContent=playing?'Pause':d===120?'Replay':d?'Resume':'Play';
}
function tick(now){
  position=Math.min(120,position+Math.min(80,now-then)/115);
  then=now;
  if(position>=120)return setPlaying(false);
  paint();frame=requestAnimationFrame(tick);
}
function setPlaying(on){
  cancelAnimationFrame(frame);
  playing=on;
  if(on){
    if(position===120)position=0;
    then=performance.now();frame=requestAnimationFrame(tick);
  }
  paint();
}
pause.onclick=()=>setPlaying(!playing);
all('[data-tour]').forEach(b=>b.onclick=()=>{position=motion.matches?10:0;journey.showModal();setPlaying(!motion.matches)});
journey.onclose=()=>setPlaying(false);
document.onvisibilitychange=()=>{if(document.hidden&&playing)setPlaying(false)};
// Quiet filtered wind and bird calls. Audio starts only on a deliberate tap.
let audio,timer;
const sound=$('#sound');
function forest(){
  const ctx=new (window.AudioContext||window.webkitAudioContext)();
  const noise=ctx.createBuffer(1,ctx.sampleRate*6,ctx.sampleRate);
  const samples=noise.getChannelData(0);
  for(let i=0;i<samples.length;i++)samples[i]=Math.random()*2-1;
  const source=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),gain=ctx.createGain();
  filter.frequency.value=480;gain.gain.value=.095;
  source.buffer=noise;source.loop=true;
  source.connect(filter).connect(gain).connect(ctx.destination);source.start();
  function birds(){
    if(ctx.state==='closed')return;
    for(let i=0;i<3;i++){
      const o=ctx.createOscillator(),g=ctx.createGain(),t=ctx.currentTime+i*.16;
      o.frequency.setValueAtTime(1490+i*260,t);o.frequency.exponentialRampToValueAtTime(2290-i*110,t+.087);
      g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(.012,t+.042);g.gain.exponentialRampToValueAtTime(.00001,t+.14);
      o.connect(g).connect(ctx.destination);o.start(t);o.stop(t+.15);
    }
    timer=setTimeout(birds,4200+Math.random()*4400);
  }
  timer=setTimeout(birds,800);return ctx;
}
sound.onclick=async()=>{
  if(audio){clearTimeout(timer);audio.close();audio=null}
  else{try{audio=forest();await audio.resume()}catch{sound.querySelector('span').textContent='Audio unavailable';return}}
  sound.setAttribute('aria-pressed',!!audio);sound.querySelector('span').textContent=audio?'Sound on':'Sound off';
};
window.addEventListener('pagehide',()=>{if(audio)sound.click()});
