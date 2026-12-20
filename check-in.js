'use strict';

const projectUrl = 'https://yfchkemqqepiiyqjgofv.supabase.co';
const publishableKey = 'sb_publishable__vcQb0Yy81UlwmCK0LSREg_kKMZH5O5';
const bucketName = 'dawnstride-check-ins';

const statusLine = document.querySelector('#check-in-status');
const codeRequest = document.querySelector('#request-code');
const codeVerify = document.querySelector('#verify-code');
const memberPanel = document.querySelector('#member-panel');
const photoForm = document.querySelector('#submit-photo');
const emailField = document.querySelector('#member-email');
const codeField = document.querySelector('#member-code');
const photoField = document.querySelector('#check-in-photo');

if (window.supabase) {
  const client = window.supabase.createClient(projectUrl, publishableKey, {
    auth: { detectSessionInUrl: false }
  });
  startCheckIn(client);
} else {
  statusLine.textContent = 'Sign-in is temporarily unavailable. Reload this page to try again.';
}

function startCheckIn(client) {
  let email = '';
  let memberId;
  let refreshing = false;
  let submitting = false;

  function showSignedOut(message = 'Enter your email to start.') {
    memberId = undefined;
    codeRequest.hidden = false;
    codeVerify.hidden = true;
    memberPanel.hidden = true;
    photoForm.hidden = true;
    photoForm.reset();
    statusLine.textContent = message;
  }

  function showSignedIn(session) {
    memberId = session.user.id;
    codeRequest.hidden = true;
    codeVerify.hidden = true;
    memberPanel.hidden = false;
    statusLine.textContent = 'Checking today’s window…';
    void refreshCheckIn();
  }

  async function readCheckIn() {
    const { data, error } = await client.rpc('dawnstride_today');
    if (error) {
      if (error.code === 'PGRST202' || error.code === '42883') {
        throw new Error('The check-in database is awaiting setup. Please try again after the beta opens.');
      }
      throw new Error('Couldn’t check today’s status. Refresh and try again.');
    }
    return data;
  }

  function renderCheckIn(today) {
    const state = today.checkIn?.status;
    photoForm.hidden = !today.windowOpen || Boolean(state);
    if (state) {
      const messages = {
        pending: 'Photo submitted. It will count after review.',
        accepted: 'Your photo was accepted.',
        rejected: 'Your photo was declined for this day.'
      };
      statusLine.textContent = messages[state];
      return;
    }
    statusLine.textContent = today.windowOpen
      ? 'The window is open. Take your photo and submit it by 6:35 a.m. IST.'
      : 'The check-in window is closed. It opens daily at 6:30 a.m. IST.';
  }

  async function refreshCheckIn() {
    if (!memberId || refreshing || submitting) return;
    refreshing = true;
    const checkingMemberId = memberId;
    try {
      const today = await readCheckIn();
      if (memberId === checkingMemberId && !submitting) renderCheckIn(today);
    } catch (error) {
      if (memberId === checkingMemberId && !submitting) statusLine.textContent = error.message;
    } finally {
      refreshing = false;
    }
  }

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
      showSignedIn(data.session);
    });
  });

  document.querySelector('#change-email').addEventListener('click', () => {
    showSignedOut('Confirm your email to send a new code.');
    emailField.focus();
  });

  photoForm.addEventListener('submit', event => {
    event.preventDefault();
    const image = photoField.files[0];
    if (!image || submitting) return;
    submitting = true;

    void runFormAction(photoForm, async () => {
      try {
        statusLine.textContent = 'Preparing your photo…';
        const today = await readCheckIn();
        if (!today.windowOpen || today.checkIn) {
          renderCheckIn(today);
          return;
        }

        const jpeg = await resizePhoto(image);
        statusLine.textContent = 'Submitting your photo…';
        const { error } = await client.storage.from(bucketName).upload(today.photoPath, jpeg, {
          contentType: 'image/jpeg',
          upsert: false
        });

        // If the upload completed but the response was lost, the server can
        // still record the existing photo and return the day’s single row.
        const result = await readCheckIn();
        if (result.checkIn) {
          photoForm.reset();
          renderCheckIn(result);
        } else if (!result.windowOpen) {
          renderCheckIn(result);
        } else if (error) {
          throw new Error('The photo could not be uploaded. Try again while the window is open.');
        } else {
          throw new Error('The photo is uploaded. Tap Refresh check-in to confirm its status.');
        }
      } finally {
        submitting = false;
      }
    });
  });

  const signOut = document.querySelector('#member-sign-out');
  signOut.addEventListener('click', async () => {
    signOut.disabled = true;
    try {
      const { error } = await client.auth.signOut({ scope: 'local' });
      if (error) throw error;
      showSignedOut('Signed out.');
    } catch {
      statusLine.textContent = 'Couldn’t sign out. Please try again.';
    } finally {
      signOut.disabled = false;
    }
  });

  document.querySelector('#refresh-check-in').addEventListener('click', refreshCheckIn);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void refreshCheckIn();
  });
  window.setInterval(() => {
    if (!document.hidden) void refreshCheckIn();
  }, 20000);

  client.auth.onAuthStateChange((event, session) => {
    if (event === 'INITIAL_SESSION') {
      if (session) showSignedIn(session);
      else showSignedOut();
    }
    if (event === 'SIGNED_OUT' && memberId) showSignedOut('Signed out.');
  });
}

async function resizePhoto(file) {
  if (!file.type.startsWith('image/')) throw new Error('Choose a supported photo.');
  if (file.size > 20 * 1024 * 1024) throw new Error('Choose a photo under 20 MB.');

  const url = URL.createObjectURL(file);
  const image = new Image();
  try {
    image.src = url;
    await image.decode();
    const scale = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d');
    context.fillStyle = 'white';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const jpeg = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.82));
    if (!jpeg || jpeg.size > 3 * 1024 * 1024) throw new Error('Could not resize photo.');
    return jpeg;
  } catch {
    throw new Error('This photo couldn’t be prepared. Take a new photo or choose a JPEG.');
  } finally {
    URL.revokeObjectURL(url);
  }
}
