'use strict';

const projectUrl = 'https://yfchkemqqepiiyqjgofv.supabase.co';
const publishableKey = 'sb_publishable__vcQb0Yy81UlwmCK0LSREg_kKMZH5O5';
const bucketName = 'dawnstride-check-ins';

const client = window.supabase?.createClient(projectUrl,publishableKey,{
  auth:{detectSessionInUrl:false,persistSession:true,autoRefreshToken:true}
});
if(document.querySelector('#request-code')) startSignIn();

function startSignIn(){
  const statusLine = document.querySelector('#check-in-status');
  const codeRequest = document.querySelector('#request-code');
  const codeVerify = document.querySelector('#verify-code');
  const memberPanel = document.querySelector('#member-panel');
  const emailField = document.querySelector('#member-email');
  const codeField = document.querySelector('#member-code');
  let email='';
  if(!client){statusLine.textContent='Sign-in is unavailable. Check your connection and reload.';return}
  function showSignedOut(message='Enter your email to start.'){
    codeRequest.hidden=false;
    codeVerify.hidden=memberPanel.hidden=true;
    statusLine.textContent=message;
    document.querySelector('.nav-app').textContent='Sign in';
    document.querySelector('.nav-app').href='#daily';
  }
  function showSignedIn(){
    if(!location.hash || location.hash==='#daily' || !codeVerify.hidden){
      location.replace('/dashboard' + location.search);
      return;
    }
    codeRequest.hidden=codeVerify.hidden=true;
    memberPanel.hidden=false;
    document.querySelector('.nav-app').textContent='Dashboard';
    document.querySelector('.nav-app').href='dashboard.html';
    statusLine.textContent='Signed in.';
  }
  client.auth.onAuthStateChange((event,session)=>{
    if(event==='SIGNED_OUT')showSignedOut('Signed out.');
    else if(event==='INITIAL_SESSION'||event==='SIGNED_IN'){
      if(session)showSignedIn();
      else showSignedOut();
    }
  });
  window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
  async function runFormAction(form, action) {
    const submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    try {
      await action();
    } catch (error) {
      statusLine.textContent = error.message || 'The request failed. Please try again.';
    } finally {
      submit.disabled = false;
    }
  }

  codeRequest.addEventListener('submit', event => {
    event.preventDefault();
    void runFormAction(codeRequest, async () => {
      email = emailField.value.trim();
      const { error } = await client.auth.signInWithOtp({ email });
      if (error) throw new Error('Couldn’t send a code. Check that this email is enabled for the beta and try again.');
      codeRequest.hidden = true;
      codeVerify.hidden = false;
      codeField.value = '';
      codeField.focus();
      statusLine.textContent = 'Enter the six-digit code from your email.';
    });
  });

  codeVerify.addEventListener('submit', event => {
    event.preventDefault();
    void runFormAction(codeVerify, async () => {
      const { data, error } = await client.auth.verifyOtp({
        email, token: codeField.value, type: 'email'
      });
      if (error || !data.session) throw new Error('This code is invalid or has expired. Request a new code.');
      codeField.value = '';
      // SIGNED_IN handles navigation once the session is persisted.
    });
  });

  document.querySelector('#change-email').addEventListener('click', () => {
    showSignedOut('Confirm your email to send a new code.');
    emailField.focus();
  });

}

async function resizePhoto(file, {maxDimension = 1600, maxBytes = 3 * 1024 * 1024} = {}) {
  if (!file.type.startsWith('image/')) throw new Error('Choose a supported photo.');
  if (file.size > 20 * 1024 * 1024) throw new Error('Choose a photo under 20 MB.');

  const url = URL.createObjectURL(file);
  const image = new Image();
  try {
    image.src = url;
    await image.decode();
    const scale = Math.min(1, maxDimension / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d');
    context.fillStyle = 'white';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.82, 0.68, 0.52, 0.38]) {
      const jpeg = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
      if (jpeg && jpeg.size <= maxBytes) return jpeg;
    }
    throw new Error('Could not resize photo.');
  } catch {
    throw new Error('This photo couldn’t be prepared. Take a new photo or choose a JPEG.');
  } finally {
    URL.revokeObjectURL(url);
  }
}
