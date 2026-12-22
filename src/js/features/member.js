'use strict';
// The upload path and check-in window come from the existing photo RPC.
let member=null, todayInfo=null, history=[], lastHistory=0;
let refreshing=null, uploading=false, leaving=false, previewUrl='', stale=false;
const camera=$('#camera');
const panel=$('#photoPanel');
const review=$('#review');
const statusText=$('#photoStatus');
const refreshBtn=$('#refresh');

function messageFor(today){
  switch(today?.checkIn?.status){
    case 'accepted': return 'Photo accepted · +50 XP';
    case 'pending': return 'Photo submitted · Awaiting review';
    case 'rejected': return 'Photo declined · No XP today';
    default: return today?.windowOpen?'Check-in is open. Submit before 6:35 AM IST.':'Check-in is closed. The next window opens at 6:30 AM IST.';
  }
}
function clearFile(){
  if(previewUrl)URL.revokeObjectURL(previewUrl);
  previewUrl='';
  $('#preview').removeAttribute('src');
  $('#preview').hidden=true;
  camera.value='';
  $('#confirm').replaceChildren();
  $('#choosePhoto').firstChild.nodeValue='Take a photo';
}
function paintPanel(){
  if(panel.hidden||uploading)return;
  const allowed=!stale&&todayInfo?.windowOpen&&!todayInfo.checkIn;
  $('#photoTools').hidden=!allowed;
  statusText.textContent=stale?'Couldn’t confirm the window. Refresh to try again.':messageFor(todayInfo);
  if(!allowed)clearFile();
}
function openCheckIn(){
  if(tour)stopTour();
  $('#contents').hidden=true;
  panel.hidden=false;
  panel.querySelector('h2').id='photoTitle';
  dialog.setAttribute('aria-labelledby','photoTitle');
  if(!dialog.open)dialog.showModal();
  if(!uploading){
    paintPanel();
    void sync();
  }
}
$('#checkin').onclick=review.onclick=openCheckIn;
dialog.addEventListener('close',()=>{
  if(panel.hidden||dialog.open)return;
  clearFile();
  panel.hidden=true;
});
dialog.addEventListener('cancel',event=>{if(uploading)event.preventDefault()});
camera.onchange=()=>{
  const file=camera.files[0];
  if(!file){clearFile();return}
  if(!file.type.startsWith('image/')||file.size>20*1024*1024){
    clearFile();statusText.textContent='Choose a photo under 20 MB.';return;
  }
  if(previewUrl)URL.revokeObjectURL(previewUrl);
  previewUrl=URL.createObjectURL(file);
  $('#preview').src=previewUrl;
  $('#preview').hidden=false;
  $('#choosePhoto').firstChild.nodeValue='Retake photo';
  armSubmit();
};
function armSubmit(){
  const btn=document.createElement('button');
  btn.className='primary';
  $('#confirm').replaceChildren(btn);
  holdAction(btn,submitPhoto);
}
async function readToday(){
  const {data,error}=await client.rpc('dawnstride_today');
  if(error||!data||!/^\d{4}-\d{2}-\d{2}$/.test(data.localDate)||
      data.photoPath!==member.id+'/'+data.localDate+'.jpg')throw new Error('Check-in unavailable');
  return data;
}
async function readHistory(){
  const records=[];
  let cursor=null;
  for(;;){
    let query=client.from('dawnstride_check_ins').select('check_in_date,status')
      .eq('user_id',member.id).order('check_in_date',{ascending:false}).limit(200);
    if(cursor)query=query.lt('check_in_date',cursor);
    const {data,error}=await query;
    if(error||!Array.isArray(data))throw new Error('History unavailable');
    records.push(...data);
    if(data.length<200)return records;
    const last=data[data.length-1].check_in_date;
    if(!last||(cursor!==null&&last>=cursor))throw new Error('History unavailable');
    cursor=last;
  }
}
async function readChallenge(cycleId = null) {
  const {data,error} = await client.rpc('dawnstride_challenge', {p_cycle_id:cycleId});
  if(error || !data || !Array.isArray(data.rewards) || !Array.isArray(data.cycles) ||
    !Number.isFinite(Date.parse(data.serverTime))) throw new Error('Challenge unavailable');
  return data;
}
async function refreshChallenge() {
  await refreshing;
  if (!leaving) await sync(true);
}
function sync(manual=false,feedback=false){
  if(leaving||!member||uploading)return;
  if(refreshing)return refreshing;
  refreshBtn.disabled=$('#checkStatus').disabled=true;
  refreshing=(async()=>{
    const requestedCycle = selectedRewardCycle;
    const selection = rewardSelection;
    try{
      const [photo, challenge, archived] = await Promise.allSettled([
        readToday(), readChallenge(), requestedCycle ? readChallenge(requestedCycle) : Promise.resolve(null)
      ]);
      if(leaving)return;
      challengeStale = challenge.status === 'rejected';
      const calendar = challengeStale ? model?.challenge : challenge.value;
      if(!challengeStale)setServerClock(calendar.serverTime);
      if (selection === rewardSelection) rewardCalendarStale = archived.status === 'rejected';
      const rewardCalendar = selection !== rewardSelection ? model?.rewardCalendar :
        requestedCycle ? (archived.value || model?.rewardCalendar) : calendar;
      if(photo.status === 'rejected')throw photo.reason;
      const today=photo.value;
      const changed=today.localDate!==todayInfo?.localDate||today.checkIn?.status!==todayInfo?.checkIn?.status;
      if(manual||changed||!model||model.pending||performance.now()-lastHistory>120000){
        history=await readHistory();
        lastHistory=performance.now();
      }
      if(leaving)return;
      applySnapshot(today, calendar, rewardCalendar);
      if(feedback&&!dialog.open&&!tour&&!$('#toasts').childElementCount)
        notify(challengeStale?'Photo history refreshed. Challenge data is unavailable.':'Progress refreshed');
    }catch{
      if(leaving)return;
      stale=true;
      challengeStale=true;
      if(!model){
        $('#loadingMessage').textContent='Couldn’t load your progress. Check your connection and try again.';
        $('#retryActions').hidden=false;
      }else{
        review.hidden=false;
        review.textContent='Showing last synced progress · Tap to retry';
        review.onclick=()=>sync(true);
        paintPanel();
        renderChallengePanels();
        if(!tour)update();
      }
    }finally{
      refreshBtn.disabled=$('#checkStatus').disabled=false;
      refreshing=null;
    }
  })();
  return refreshing;
}
function applySnapshot(today, calendar, rewardCalendar){
  const previous=model;
  const before=progress;
  const next=summarize(history,today,calendar?.cycle,true);
  const rewardChanged = previous?.challenge?.cycle?.id !== calendar?.cycle?.id ||
    JSON.stringify(previous?.challenge?.rewards) !== JSON.stringify(calendar?.rewards) ||
    JSON.stringify(previous?.rewardCalendar?.rewards) !== JSON.stringify(rewardCalendar?.rewards) ||
    previous?.challengeStale !== challengeStale || previous?.rewardCalendarStale !== rewardCalendarStale;
  const same=previous&&!rewardChanged&&previous.date===next.date&&previous.streak===next.streak&&
    previous.byDate.size===next.byDate.size&&[...next.byDate].every(([d,s])=>previous.byDate.get(d)===s);
  if(todayInfo?.localDate!==today.localDate)clearFile();
  todayInfo=today;stale=false;
  model={...next,challenge:calendar,rewardCalendar,challengeStale,rewardCalendarStale};
  progress=calendar?.cycle?.day||0;
  const state=model.byDate.get(model.date);
  if(state)todayInfo.checkIn={status:state};
  review.hidden=!state&&!today.windowOpen&&!model.pending;
  review.onclick=openCheckIn;
  review.textContent=state||today.windowOpen?messageFor(today):model.pending+' awaiting review · View activity';
  if(!state&&!today.windowOpen&&model.pending)review.onclick=()=>location.hash='activity';
  paintPanel();
  if(!tour)setMilestones(calendar?.rewards || []);
  renderChallengePanels();
  if(same&&progress===before)return;
  if(!previous){
    current=progress;
    document.body.classList.remove('waiting');
    $('#boot').hidden=true;
    update();renderRoute();positionPill();
    return;
  }
  if(tour)stopTour();
  else update();
  if(progress!==before)animateProgress(before);
  if(next.total>previous.total)
    notify('+'+xpFor(next.total-previous.total)+' earned · '+xpFor(next.total)+' total');
}
async function submitPhoto(){
  const file=camera.files[0];
  if(!file||uploading||leaving||panel.hidden||!dialog.open)return;
  uploading=true;
  camera.disabled=$('#close').disabled=$('#checkStatus').disabled=true;
  $('#confirm').replaceChildren();
  statusText.textContent='Preparing your photo…';
  let attempted=false,problem='';
  try{
    await refreshing;
    const jpeg=await resizePhoto(file);
    const today=await readToday();
    if(leaving)return;
    if(!today.windowOpen||today.checkIn||today.localDate!==todayInfo.localDate)return;
    statusText.textContent='Submitting for review…';
    attempted=true;
    // Even a lost upload response can be reconciled by the existing RPC.
    await client.storage.from(bucketName).upload(today.photoPath,jpeg,{
      contentType:'image/jpeg',upsert:false
    });
  }catch(e){
    if(!attempted)problem=e.message==='Check-in unavailable'?'Couldn’t confirm the window. Refresh to retry.':'Couldn’t prepare this photo. Choose a JPEG and try again.';
  }finally{
    uploading=false;
    camera.disabled=$('#close').disabled=$('#checkStatus').disabled=false;
    if(!leaving){
      await sync(true);
      if(!stale&&todayInfo?.checkIn){
        clearFile();
        if(todayInfo.checkIn.status==='pending')notify('Photo submitted for review');
      }else if(!stale&&todayInfo?.windowOpen&&!panel.hidden){
        statusText.textContent=problem||'Upload unconfirmed. Refresh or try again before 6:35 AM.';
        if(camera.files.length)armSubmit();
      }
    }
  }
}
function leave(){
  leaving=true;
  if(dialog.open)dialog.close();
  if(profileDialog.open)profileDialog.close();
  if(googleHealthDialog.open)googleHealthDialog.close();
  if(privacyDialog.open)privacyDialog.close();
  replaceAvatarUrl('');
  clearFile();
  document.body.classList.add('waiting');
  $('#boot').hidden=false;
  $('#loadingMessage').textContent='Returning to sign-in…';
  location.replace('index.html#daily');
}
async function logout(){
  if(!client){leave();return}
  if(uploading)return;
  try{
    const {error}=await client.auth.signOut({scope:'local'});
    if(error)throw error;
    if(!leaving)leave();
  }catch{
    if(model)notify('Couldn’t sign out. Try again.');
    else $('#loadingMessage').textContent='Couldn’t sign out. Check your connection.';
  }
}
$('#signOut').onclick=$('#exit').onclick=logout;
$('#retry').onclick=()=>location.reload();
refreshBtn.onclick=()=>sync(true,true);
$('#checkStatus').onclick=()=>sync(true);
window.addEventListener('pageshow',event=>{if(event.persisted)location.reload()});
if(!client){
  $('#loadingMessage').textContent='Sign-in service unavailable. Reload to reconnect.';
  $('#retryActions').hidden=false;
  $('#exit').hidden=true;
}else{
  client.auth.onAuthStateChange((event,session)=>{
    if(event==='SIGNED_OUT'||(!session&&event==='INITIAL_SESSION')){leave();return}
    if(!session||leaving)return;
    if(member&&session.user.id!==member.id){leaving=true;location.reload();return}
    if(member)return;
    member=session.user;
    showMemberProfile();
    setTimeout(() => {
      void sync();
      void loadMemberProfile();
      void handleGoogleHealthReturn();
    },0);
  });
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)void sync(true)});
  setInterval(()=>{if(!document.hidden)void sync()},20000);
}
