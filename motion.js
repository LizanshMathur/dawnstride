'use strict';
const root=document.documentElement;
const landscapeImage=new Image();
landscapeImage.src='valley.png';
landscapeImage.decode().catch(()=>{}).finally(()=>{
  $('.scene').classList.remove('loading');
  $('.scene').setAttribute('aria-busy','false');
});
function changeMode(){
  const switcher=$('#theme');
  const rect=switcher.getBoundingClientRect();
  const x=rect.left+rect.width/2,y=rect.top+rect.height/2;
  const radius=Math.hypot(Math.max(x,innerWidth-x),Math.max(y,innerHeight-y));
  function applyMode(){
    theme(!root.classList.contains('dark'));
    drawTrack(current);
    switcher.classList.add('squash');
    setTimeout(()=>switcher.classList.remove('squash'),430);
  }
  if(!document.startViewTransition||prefersReduced.matches||y<0||y>innerHeight){
    applyMode();return;
  }
  const transition=document.startViewTransition(applyMode);
  transition.ready.then(()=>{
    root.animate({clipPath:['circle(0px at '+x+'px '+y+'px)','circle('+radius+'px at '+x+'px '+y+'px)']},
      {duration:550,easing:'cubic-bezier(.25,.7,.25,1)',pseudoElement:'::view-transition-new(root)'});
  }).catch(()=>{});
}
$('#theme').onclick=changeMode;
function positionPill(){
  const selected=$('nav [aria-current]');
  if(!selected)return;
  const pill=$('#navPill');
  pill.style.width=(selected.offsetWidth+(innerWidth>760?28:-12))+'px';
  pill.style.transform='translateX('+(selected.offsetLeft+(innerWidth>760?-14:6))+'px)';
}
new ResizeObserver(positionPill).observe($('nav'));
const menu=$('#account'),avatar=$('#profile');
function setMenu(open){
  menu.hidden=!open;avatar.setAttribute('aria-expanded',String(open));
  if(open){
    const at=avatar.getBoundingClientRect();
    const box=menu.getBoundingClientRect();
    menu.style.transformOrigin=(at.left+at.width/2-box.left)+'px '+(at.top+at.height/2-box.top)+'px';
  }
}
avatar.onclick=()=>setMenu(menu.hidden);
document.addEventListener('click',event=>{
  if(!avatar.contains(event.target)&&!menu.contains(event.target))setMenu(false);
});
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!menu.hidden){setMenu(false);avatar.focus()}
});
$('#myCards').onclick=()=>{setMenu(false);location.hash='rewards'};
for(const btn of [$('#checkin'),$('#tour'),$('#play')]){
  btn.addEventListener('pointermove',event=>{
    if(event.pointerType!=='mouse'||prefersReduced.matches)return;
    const r=btn.getBoundingClientRect();
    const x=clamp((event.clientX-r.left-r.width/2)*.09,-6,6);
    const y=(event.clientY-r.top-r.height/2)*.14;
    btn.style.translate=x+'px '+y+'px';
  });
  btn.onpointerleave=()=>btn.style.translate='';
}
function swipeAction(el,action,dismiss=false){
  let origin=null,distance=0,swiped=false;
  el.addEventListener('pointerdown',e=>{
    if(!e.isPrimary||e.button!==0)return;
    swiped=false;distance=0;origin=e.clientX;
    el.setPointerCapture(e.pointerId);
  });
  el.addEventListener('pointermove',e=>{
    if(origin===null||!e.isPrimary)return;
    distance=clamp(e.clientX-origin,-95,dismiss?95:0);
    if(Math.abs(distance)>8)swiped=true;
    el.style.translate=distance*.65+'px 0';
    el.classList.toggle('swiping',Math.abs(distance)>42);
  });
  function release(e){
    if(origin===null)return;
    origin=null;el.style.translate='';el.classList.remove('swiping');
    if(e.type==='pointerup'&&Math.abs(distance)>42)action();
  }
  el.onpointerup=el.onpointercancel=release;
  el.addEventListener('click',e=>{
    if(swiped&&e.detail){e.preventDefault();e.stopImmediatePropagation();swiped=false}
  },true);
}
function notify(message){
  const stack=$('#toasts');
  const item=document.createElement('button');
  item.className='toast';
  item.innerHTML=icon('check')+'<span></span>'+icon('close');
  item.querySelector('span').textContent=message;
  item.setAttribute('aria-label',message+'. Dismiss');
  const dismiss=()=>item.remove();
  swipeAction(item,dismiss,true);
  item.onclick=dismiss;
  if(stack.childElementCount>=3)stack.firstElementChild.remove();
  stack.append(item);
  setTimeout(dismiss,4100);
}
function holdAction(button,finish){
  let timer=null;
  let finished=false;
  button.classList.add('hold');
  button.innerHTML='<span>Hold to submit</span>';
  const label=button.querySelector('span');
  const confirm=()=>{
    if(finished||!dialog.open||!button.isConnected)return;
    finished=true;clearTimeout(timer);finish();
  };
  function cancel(){
    if(finished)return;
    clearTimeout(timer);timer=null;
    button.classList.remove('pressing');
    label.textContent='Hold to submit';
  }
  function begin(){
    if(timer!==null||finished)return;
    label.textContent='Keep holding…';button.classList.add('pressing');
    timer=setTimeout(confirm,850);
  }
  button.onpointerdown=e=>{
    if(e.button!==0||!e.isPrimary)return;
    button.setPointerCapture(e.pointerId);begin();
  };
  button.onpointermove=e=>{
    if(!timer)return;
    const r=button.getBoundingClientRect();
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)cancel();
  };
  button.onpointerup=button.onpointercancel=button.onblur=cancel;
  button.onkeydown=e=>{
    if(e.key===' '||e.key==='Enter'){e.preventDefault();begin()}
  };
  button.onkeyup=cancel;
  button.onclick=e=>{
    if(finished||timer)return;
    if(e.detail===0){confirm();return}
    label.textContent='Hold for 1 second';
  };
  dialog.addEventListener('close',cancel,{once:true});
}
const input=$('#filter'),searchBox=$('#find');
function filterRewards(){
  const needle=input.value.trim().toLowerCase();
  const cards=$$('#shelf button');
  cards.forEach(card=>card.hidden=!card.textContent.toLowerCase().includes(needle));
  $('#empty').hidden=!needle||cards.some(card=>!card.hidden);
}
function closeSearch(){
  input.value='';
  searchBox.classList.remove('open');
  $('#expand').innerHTML=icon('search');
  $('#expand').setAttribute('aria-expanded','false');
  $('#expand').setAttribute('aria-label','Search rewards');
  input.tabIndex=-1;filterRewards();
}
input.oninput=filterRewards;
input.onkeydown=e=>{if(e.key==='Escape'){closeSearch();$('#expand').focus()}};
$('#expand').onclick=()=>{
  if(searchBox.classList.contains('open')){closeSearch();return}
  searchBox.classList.add('open');
  $('#expand').setAttribute('aria-expanded','true');
  $('#expand').setAttribute('aria-label','Close search');
  $('#expand').innerHTML=icon('close');
  input.tabIndex=0;input.focus();
};
function refreshRewards(){
  const rewardDay=model.member?(model.rewardCalendar?.cycle?.day||0):progress;
  const percent=Math.round(rewardDay/120*100);
  $('#liquid').style.setProperty('--level',percent+'%');
  $('#liquid span').textContent=percent+'%';
  $('#liquid').setAttribute('aria-valuenow',rewardDay);
  const upcoming=model.member && model.rewardCalendar?.rewards.find(reward=>reward.state==='upcoming');
  const next=model.member?upcoming?.day:nextReward(model.best);
  $('#remaining').textContent=next?'Next milestone · Day '+next:
    model.member?'Review milestone status':'All milestones reached';
  filterRewards();
}
closeSearch();
