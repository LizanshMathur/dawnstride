'use strict';

const installButton = document.querySelector('#install-app');
const installStatus = document.querySelector('#install-status');
let installPrompt;

window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  installPrompt = event;
  installButton.hidden = false;
});

installButton.addEventListener('click', async () => {
  if (!installPrompt) return;

  const prompt = installPrompt;
  installPrompt = undefined;
  installButton.hidden = true;

  try {
    await prompt.prompt();
  } catch {
    installStatus.textContent = 'Use your browser menu to add DawnStride to your Home Screen.';
  }
});

window.addEventListener('appinstalled', () => {
  installPrompt = undefined;
  installButton.hidden = true;
  installStatus.textContent = 'DawnStride was added to your Home Screen.';
});

const camera = document.querySelector('#demo-camera');
const cameraCaption = document.querySelector('#camera-caption');
const shoeToggle = document.querySelector('#shoe-toggle');
const feedback = document.querySelector('#demo-feedback');
const checkButton = document.querySelector('#try-check-in');
const backgrounds = document.querySelectorAll('input[name="scene"]');

function resetExample() {
  feedback.textContent = '';
  camera.classList.remove('is-accepted', 'needs-shoe');
}

for (const background of backgrounds) {
  background.addEventListener('change', () => {
    camera.dataset.scene = background.value;
    cameraCaption.textContent = background.nextElementSibling.textContent;
    resetExample();
  });
}

shoeToggle.addEventListener('change', () => {
  camera.classList.toggle('no-shoe', !shoeToggle.checked);
  resetExample();
});

checkButton.addEventListener('click', () => {
  resetExample();
  if (!shoeToggle.checked) {
    camera.classList.add('needs-shoe');
    feedback.textContent = 'Add your running shoes to the frame and try again.';
    return;
  }

  camera.classList.add('is-accepted');
  feedback.textContent = 'That would count! Your shoes and outdoor background are both visible.';
});

// Public view uses the same renderer as the member dashboard. The sample
// exists only in this document. No account data is used to create or save sample progress.
function startPreview(){
  const day=midnight();
  const examples=Array.from({length:24},(_,i)=>({
    check_in_date:new Date(day-i*dayMs).toISOString().slice(0,10),
    status:'accepted'
  }));
  model=summarize(examples,{localDate:examples[0].check_in_date});
  current=progress=model.streak;
  update();
  renderRoute();
}

const sheets={daily:$('#login'),download:$('#install'),'check-in':$('#guide')};
const memberLink=$('#member-panel');
function presentSheet(key){
  const target=sheets[key];
  if(!target)return;
  if(tour)stopTour();
  setMenu(false);
  document.querySelectorAll('dialog[open]').forEach(el=>{if(el!==target)el.close()});
  if(target.open)return;
  if(key==='daily'&&!memberLink.hidden){location.replace('dashboard.html');return}
  target.showModal();
  if(key==='daily'&&matchMedia('(pointer:fine)').matches){
    $('#login form:not([hidden]) input')?.focus();
  }
}
function openCheckIn(){presentSheet('daily')}
$('#checkin').onclick=openCheckIn;
$('#guideSignIn').onclick=openCheckIn;
$('#settings').onclick=$('#guideLink').onclick=()=>presentSheet('check-in');
$('#installGuide').onclick=$('#downloadLink').onclick=()=>presentSheet('download');
$('.nav-app').onclick=e=>{
  if(memberLink.hidden){e.preventDefault();openCheckIn()}
};
for(const [key,sheet] of Object.entries(sheets)){
  sheet.querySelector('.dismiss').onclick=()=>sheet.close();
  sheet.addEventListener('click',e=>{
    if(e.target!==sheet)return;
    const r=sheet.getBoundingClientRect();
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)sheet.close();
  });
  sheet.addEventListener('close',()=>{
    if(location.hash==='#'+key)history.replaceState(null,'',location.pathname+location.search);
    if(!memberLink.hidden&&!document.querySelector('dialog[open]'))location.replace('dashboard.html');
  });
}
function openLinkedSheet(){
  const key=location.hash.slice(1);
  if(Object.hasOwn(sheets,key))presentSheet(key);
  else for(const sheet of Object.values(sheets))if(sheet.open)sheet.close();
}
window.addEventListener('hashchange',openLinkedSheet);

// Preserve the install guide for members arriving from Settings.
// All other authenticated visits use their real dashboard immediately.
new MutationObserver(()=>{
  $('#returnMember').hidden=memberLink.hidden;
  if(!memberLink.hidden&&!sheets.download.open){
    const dest=['#activity','#rewards'].includes(location.hash)?location.hash:'';
    location.replace('dashboard.html'+dest);
  }
}).observe(memberLink,{attributes:true,attributeFilter:['hidden']});
const verifyForm=$('#verify-code');
new MutationObserver(()=>{
  const verifying=!verifyForm.hidden;
  $('#loginTitle').textContent=verifying?'Check your inbox':'Sign in to DawnStride';
  $('#loginIntro').textContent=verifying?'Code sent to '+$('#member-email').value.trim():'See your own streak, XP and milestones.';
}).observe(verifyForm,{attributes:true,attributeFilter:['hidden']});
startPreview();
openLinkedSheet();
