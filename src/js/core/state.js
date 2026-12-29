const daysShort=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
const dayMs=86400000;
let serverClock = null;
function setServerClock(serverTime) {
  const time = Date.parse(serverTime);
  if (Number.isFinite(time)) serverClock = {time, receivedAt: performance.now()};
}
function clockNow() {
  return serverClock ? serverClock.time + performance.now() - serverClock.receivedAt : Date.now();
}
function indiaTime(){
  return new Date(clockNow()+19800000);
}
function midnight(){
  const d=indiaTime();
  return Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate());
}
// The server supplies the IST calendar date. The countdown is informational.
let model=null;
function summarize(rows,today,currentCycle,memberView=false){
  const date=Date.parse(today.localDate+'T00:00:00Z');
  const byDate=new Map();
  for(const row of rows){
    const when=Date.parse(row.check_in_date+'T00:00:00Z');
    if(when<=date)byDate.set(when,row.status);
  }
  if(today.checkIn&&!byDate.has(date))byDate.set(date,today.checkIn.status);
  const accepted=[...byDate].filter(([,v])=>v==='accepted').map(([t])=>t).sort((a,b)=>a-b);
  const start = memberView ? Date.parse(currentCycle?.startDate + 'T00:00:00Z') : -Infinity;
  const final = memberView ? Date.parse(currentCycle?.endDate + 'T00:00:00Z') : Infinity;
  const inCycle = accepted.filter(t => t >= start && t <= final);
  const runs=new Map();
  let best=0;
  for(const t of inCycle){
    const length=(runs.get(t-dayMs)||0)+1;
    best=Math.max(best,length);
    runs.set(t,length);
  }
  let end=Math.min(date, final);
  // Unreviewed submissions earn nothing. Preserve the last confirmed
  // streak while its trailing photos are waiting for review.
  const beforeClose=indiaTime().getTime()<date+395*60000;
  if(!byDate.has(end)&&(today.windowOpen||beforeClose))end-=dayMs;
  while(byDate.get(end)==='pending')end-=dayMs;
  const streak=runs.get(end)||0;
  return {date,byDate,runs,accepted,best,streak,member:memberView,total:accepted.length,
    pending:[...byDate.values()].filter(v=>v==='pending').length};
}
function formatDate(timestamp,params) {
  return new Date(timestamp).toLocaleDateString('en-IN',{...params,timeZone:'UTC'});
}
function renderClock() {
  const now=indiaTime().getTime();
  const start=midnight()+6.5*3600000;
  const close=start+300000;
  const open=now>=start&&now<close;
  const end=open?close:now<start?start:start+dayMs;
  $('#clockTitle').textContent=open?'Check-in closes in':'Next check-in';
  $('#timer').textContent=new Date(end-now).toISOString().slice(11,19);
  const hour=indiaTime().getUTCHours();
  const greeting=hour<12?'Good morning':hour<17?'Good afternoon':'Good evening';
  const hello=$('#hello');
  const title=greeting+(hello.dataset.name?', '+hello.dataset.name:'')+'!';
  if(hello.textContent!==title)hello.textContent=title;
  const date=formatDate(midnight(),{weekday:'long',day:'numeric',month:'long',year:'numeric'});
  if($('.date').textContent!==date){
    $('.date').textContent=date;renderDates();
  }
}
function renderDates(){
  if(!model)return;
  const today=model.date,date=new Date(today);
  const monday=today-((date.getUTCDay()+6)%7)*dayMs;
  function makeDate(t,weekly) {
    const day=new Date(t);
    const status=model.byDate.get(t);
    const done=status==='accepted';
    const button=document.createElement('button');
    const text=formatDate(t,{weekday:'long',month:'long',day:'numeric'});
    const summary=done?'Accepted · +'+xpFor(1):status==='pending'?'Awaiting review · No XP yet':status==='rejected'?'Photo declined · 0 XP':t===today?'Today · Check-in status':t>today?'Upcoming morning':'No check-in';
    const cls='dayDot '+(done?'done':status==='pending'?'amber':status==='rejected'?'rose':'')+(t===today?' today':'');
    const dot='<span class="'+cls+'">'+(weekly && done?icon('check'):day.getUTCDate())+'</span>';
    button.innerHTML=(weekly?'<b>'+daysShort[(day.getUTCDay()+6)%7]+'</b>':'')+dot;
    button.setAttribute('aria-label',text+' · '+summary);
    button.onclick=()=>t===today&&!done?openCheckIn():showModal(text,'<p>'+summary+'</p>');
    return button;
  }
  const week=$('#weekdays');week.replaceChildren();
  for(let i=0;i<7;i++)week.append(makeDate(monday+i*dayMs,true));
  const first=Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+monthOffset,1);
  const end=Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+monthOffset+1,1);
  $('#monthTitle').textContent=formatDate(first,{month:'long',year:'numeric'});
  $('#prev').disabled=monthOffset<=-Math.max(12,Math.ceil((today-Math.min(today,...model.byDate.keys()))/(28*dayMs)));
  $('#next').disabled=monthOffset>=1;
  const grid=$('#dates');
  grid.innerHTML=daysShort.map(d=>'<b class="weekday">'+d+'</b>').join('');
  for(let i=0;i<(new Date(first).getUTCDay()+6)%7;i++)grid.append(document.createElement('span'));
  for(let t=first;t<end;t+=dayMs)grid.append(makeDate(t,false));
}
$('#prev').onclick=()=>{monthOffset--;renderDates()};
$('#next').onclick=()=>{monthOffset++;renderDates()};
function paintTrackCounts(day, xpDays, streak){
  $('#day').textContent='Day '+day;
  $('#trackXP').textContent=$('#xp').textContent=xpFor(xpDays);
  $('#streak').innerHTML=streak+' <small>'+(streak===1?'day':'days')+'</small>';
}
function paintMilestone(pin, reward, unlocked, next, status){
  if(pin.dataset.unlocked!==String(unlocked)){
    prize(pin.querySelector('canvas'),reward.day,unlocked);
    pin.dataset.unlocked=unlocked;
  }
  pin.setAttribute('aria-label','Day '+reward.day+' · '+rewardTitle(reward)+' · '+status);
  pin.classList.toggle('earned',unlocked);
  pin.classList.toggle('next',next);
}
function displayDay(day){
  if(model.member){displayMemberDay(day);return}
  paintTrackCounts(day,model.total,model.streak);
  $('#gifts').innerHTML=earned(model.best)+' <small>of '+giftDays.length+'</small>';
  const next=nextReward(model.best);
  const left=next-day;
  const gap=left+(left===1?' day':' days');
  $('#target').textContent=!next?'All milestones reached!':gap+' to '+(next===120?'your medal':'your next gift card');
  pins.forEach((pin,i)=>{
    const reward=milestoneDefinitions[i];
    const unlocked=reward.day<=model.best;
    paintMilestone(pin,reward,unlocked,reward.day===next,unlocked?'Illustrative unlock':'Upcoming');
  });
}

function displayTourDay(day){
  // Preview counts come only from the animation, never from the member model.
  paintTrackCounts(day,day,day);
  $('.you').textContent='Day '+day;
  $('#gifts').innerHTML=milestones.filter(m=>m<=day).length+' <small>of '+milestones.length+'</small>';
  const next=nextReward(day);
  pins.forEach((pin,i)=>{
    const reward=milestoneDefinitions[i];
    const reached=reward.day<=day;
    paintMilestone(pin,reward,reached,reward.day===next,reached?'Preview milestone reached':'Preview milestone ahead');
  });
}

function update(){
  displayDay(progress);
  $('#activityXP').textContent=model.total+' accepted · '+model.pending+' pending · '+xpFor(model.total)+' earned';
  renderTrends();
  if(model.member)renderMemberRewards();
  else {
    $('#rewardSummary').textContent=earned(model.best)+' of '+giftDays.length+' gift milestones · Best streak of '+model.best+' days';
    $('#shelf').replaceChildren();
    milestones.forEach(day=>{
      const card=document.createElement('button');
      card.className='panel reward';
      const reward=previewRewards.find(item=>item.day===day);
      const label=day<=model.best?'Illustrative unlock':day-progress+' days left';
      card.innerHTML='<canvas></canvas><small>Day '+day+'</small><strong>'+rewardTitle(reward)+'</strong><span class="label">'+label+'</span>';
      prize(card.querySelector('canvas'),day,day<=model.best);
      card.onclick=()=>openReward(day);
      swipeAction(card,()=>openReward(day));
      $('#shelf').append(card);
    });
  }
  refreshRewards();
  renderDates();
  renderPlayButton();
}
function renderPlayButton(){
  const label=tour?'Stop preview':'Play journey';
  $('#play').innerHTML=icon(tour?'stop':'play')+'<span class="playtext">'+label+'</span>';
  $('#play').setAttribute('aria-label',label);
}
const statLabels=$$('.stat [data-preview-label]').map(label=>[label,label.textContent]);
function setTourLabels(){
  $('.stats').classList.toggle('is-preview',tour);
  statLabels.forEach(([label,actual])=>{
    label.textContent=tour?label.dataset.previewLabel:actual;
  });
}
function stopTour(){
  cancelAnimationFrame(animation);
  tour=false;
  current=progress;
  setTourLabels();
  $('.eyebrow').innerHTML=icon('flag')+'120-day challenge';
  $('.you').textContent='You';
  if(model.member)setMilestones(model.challenge?.rewards || []);
  update();drawTrack(current);follow(current);
}
function rewardTitle(reward) {
  return {major:'Major gift', small:'Small gift', final:'Final reward'}[reward.kind];
}
function rewardArt(reward) {
  return reward.kind==='final'?'<canvas></canvas>':
    '<div class="ticket" style="--ticket:'+rewardColor(reward.day)+'"><div class="ticketBrand"><img src="/dawnstride-favicon.svg" alt="" width="25" height="25">DawnStride</div>'+
    '<strong>Gift Card</strong><small>DAY '+reward.day+'</small><canvas></canvas></div>';
}
function playTour(){
  if(tour){stopTour();return}
  if(!model)return;
  cancelAnimationFrame(animation);
  tour=true;
  current=0;
  if(!milestones.length)setMilestones(previewRewards);
  setTourLabels();
  renderPlayButton();
  $('.eyebrow').textContent='Journey preview';
  $('#target').textContent='Simulated progress · No XP or rewards earned';
  displayTourDay(0);
  const reduced=prefersReduced.matches;
  const duration=reduced?13000:19000;
  const stops=[0,...milestones];
  const segments=stops.length-1;
  let start;
  let last=0;
  function tick(now){
    start??=now;
    const part=Math.min(segments,(now-start)/duration*segments);
    const index=Math.min(segments-1,Math.floor(part));
    const fraction=Math.min(1,(part-index)*1.25);
    const t=reduced?Math.floor(fraction):fraction;
    current=stops[index]+(stops[index+1]-stops[index])*t;
    const day=Math.floor(current);
    if(day!==last){
      displayTourDay(day);last=day;
    }
    drawTrack(current);follow(current);
    if(part<segments)animation=requestAnimationFrame(tick);
    else{
      stopTour();
      showModal('Journey preview complete','<p>Simulated Day 120 · '+xpFor(120)+'. This preview does not award XP or rewards.</p>','<canvas></canvas>',[['Back to dashboard',()=>dialog.close()]]);
      prize($('#contents canvas'),120,true);
    }
  }
  animation=requestAnimationFrame(tick);
}
$('#play').onclick=playTour;
$('#tour').onclick=()=>{location.hash='dashboard';requestAnimationFrame(()=>{if(!tour)playTour()})};
function animateProgress(from){
  cancelAnimationFrame(animation);
  let start;
  function tick(now){
    start??=now;
    const t=prefersReduced.matches?1:Math.min(1,(now-start)/940);
    current=t===1?progress:clamp(from+(progress-from)*t*(2-t),0,120);
    drawTrack(current);follow(current);
    if(t<1)animation=requestAnimationFrame(tick);
  }
  animation=requestAnimationFrame(tick);
}
function showModal(title,body,art='',actions=[]){
  $('#contents').hidden=false;$('#photoPanel').hidden=true;
  dialog.setAttribute('aria-labelledby','dialogTitle');
  $('#contents').innerHTML=art+'<h2 id="dialogTitle">'+title+'</h2>'+body+'<div class="actions"></div>';
  actions.forEach(([label,fn],i)=>{
    const button=document.createElement('button');button.textContent=label;button.className=i?'secondary':'primary';button.onclick=fn;$('#contents .actions').append(button);
  });
  if(!dialog.open)dialog.showModal();
}
$('#close').onclick=()=>dialog.close();
dialog.onclick=e=>{if(e.target===dialog && !$('#contents').contains(e.target)){
  const b=dialog.getBoundingClientRect();
  if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)dialog.close();
}};
function openReward(day){
  if(tour)stopTour();
  if(model.member){openMemberReward(day);return}
  const reward = previewRewards.find(item => item.day === day);
  if(!reward)return;
  const won=day<=model.best;
  showModal('Day '+day+' · '+rewardTitle(reward),
    '<p>Illustrative reward</p><p>'+reward.steps.toLocaleString('en-IN')+
    ' qualifying steps and '+reward.photos+' approved photo days.</p>',
    rewardArt(reward),[['View activity',()=>{dialog.close();location.hash='activity'}]]);
  prize($('#contents canvas'),day,won);
}
$('#settings').onclick=()=>{
  setMenu(false);
  if(tour)stopTour();
  showModal('Settings','<p>India · 6:30–6:35 AM IST</p><p>Each accepted morning adds 50 XP. Miss a day and your streak restarts. Your lifetime XP and past reward history stay with you.</p>','<span class="badge green">'+icon('settings')+'</span>',[['Switch to '+(document.documentElement.classList.contains('dark')?'light':'dark')+' mode',()=>{$('#theme').click();dialog.close()}],['Install guide',()=>location.href='/app#download']]);
};
$$('.stat').forEach(button=>button.onclick=()=>{
  if(tour)stopTour();
  const page=button.dataset.detail;
  if(page==='cards'){location.hash='rewards';return}
  if(page==='streak')showModal('Current streak · '+model.streak,'<p>Personal best · '+model.best+' days</p><p>The streak counts consecutive approved photo days in this cycle. A missed or declined day breaks the streak.</p>','<span class="badge fire">'+icon('fire')+'</span>',[['View calendar',()=>{dialog.close();location.hash='activity'}]]);
  else showModal(xpFor(model.total)+' total','<p>'+model.total+' accepted × '+xpFor(1)+' per morning.</p><p>Pending photos earn XP after approval. Your total carries over if a streak ends.</p>','<span class="badge zap">'+icon('bolt')+'</span>');
});
function renderRoute(){
  if(!model)return;
  const page=['activity','rewards'].includes(location.hash.slice(1))?location.hash.slice(1):'dashboard';
  if(tour&&page!=='dashboard')stopTour();
  $$('main > section').forEach(el=>el.hidden=el.id!==page);
  $$('nav a').forEach(a=>{
    if(a.hash==='#'+page)a.setAttribute('aria-current','page');
    else a.removeAttribute('aria-current');
  });
  positionPill();
  if(page==='dashboard')layout();
  if(page==='activity'){monthOffset=0;renderDates()}
  if(page!=='rewards')closeSearch();
  window.scrollTo(0,0);
}
function trend(id,col,path){
  $(id).innerHTML='<svg viewBox="0 0 102 52" aria-hidden="true"><defs><linearGradient id="g'+col.slice(1)+'" x1="0" y1="0" x2="0" y2="1"><stop stop-color="'+col+'" stop-opacity=".25"/><stop offset="1" stop-color="'+col+'" stop-opacity="0"/></linearGradient></defs><path fill="url(#g'+col.slice(1)+')" d="'+path+' L99 51H2Z"/><path stroke="'+col+'" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" fill="none" d="'+path+'"/></svg>';
}
function renderTrends(){
  const days=Array.from({length:14},(_,i)=>model.date-(13-i)*dayMs);
  function line(ys){
    const peak=Math.max(...ys,1);
    return ys.map((y,i)=>(i?'L':'M')+(2+i*7.4).toFixed(1)+' '+(44-y*38/peak).toFixed(1)).join(' ');
  }
  let count=0;
  const accepted=new Set(model.accepted);
  trend('#trend1','#f88a46',line(days.map(t=>model.runs.get(t)||0)));
  trend('#trend2','#a184ed',line(days.map(t=>count+=accepted.has(t)?1:0)));
  $('#trend1').title='Daily streak over the last 14 days';
  $('#trend2').title='XP gained over the last 14 days';
}
$('#miniCards').innerHTML='<svg viewBox="0 0 100 64" aria-hidden="true"><g transform="rotate(12 60 30)"><rect x="27" y="7" width="66" height="42" rx="7" fill="#62966d"/><path stroke="#f3fcbd" stroke-width="3" d="M36 16h15"/></g><g transform="rotate(-10 44 35)"><rect x="7" y="15" rx="7" width="66" height="42" fill="#d8f784" stroke="#8dbc5a"/><path stroke="#679747" stroke-width="3" d="M15 47h23m-23-5h13"/><path fill="#427332" d="M54 21l3 8 8 3-8 3-3 8-3-8-8-3 8-3z"/></g></svg>';
window.addEventListener('hashchange',renderRoute);
new ResizeObserver(()=>{if(!$('#dashboard').hidden)layout()}).observe(land);
renderClock();setInterval(renderClock,1000);
