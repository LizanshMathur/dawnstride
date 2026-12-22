'use strict';

const googleHealthDialog = $('#googleHealthDialog');
const googleHealthProof = 'dawnstride-google-health-proof';
const googleControls = ['#connectGoogleHealth','#refreshGoogleHealth','#disconnectGoogleHealth'];
let googleHealthSnapshot;
let googleHealthBusy = false;
const googleConsent = $('#approveGoogleHealth');
function resetGoogleConsent(){
  googleConsent.checked=false;
  if(googleHealthSnapshot)paintGoogleHealth(googleHealthSnapshot);
}
googleConsent.onchange=()=>paintGoogleHealth(googleHealthSnapshot);
googleHealthDialog.addEventListener('close',resetGoogleConsent);

const googleFeedback = {
  connected:'Google Health connected. Refresh steps to import available activity.',
  denied:'Google Health access was not granted.',
  consent_required:'Confirm that you agree to connect Google Health.',
  expired:'The connection request expired. Start again from this tab.',
  unlinked:'Set up a Google Health profile in Google Health, then reconnect here.',
  already_linked:'This Google Health account is already linked to a DawnStride account.',
  reconnect:'Google Health access expired or was revoked. Reconnect to continue.',
  synced:'Google Health step data refreshed.',
  no_data:'Google Health returned no step records for this sync.',
  rate_limited:'Refresh is temporarily limited. Please try again later.',
  disconnected:'Google Health was disconnected and imported steps were removed.',
  revocation_unconfirmed:'DawnStride deleted the connection and imports. You can also remove access in your Google Account settings.',
  forbidden:'Google Health sync is limited to authorized beta testers.',
  signed_out:'Sign in to DawnStride again to manage this connection.',
  superseded:'Connection changed. Refresh DawnStride and try again.',
  error:'Couldn’t reach Google Health. Try again later.'
};

function paintGoogleHealth(snapshot) {
  googleHealthSnapshot = snapshot;
  const allowed = snapshot?.allowed === true;
  const visible = allowed || snapshot?.hasConnection === true;
  const linked = snapshot?.status === 'connected';
  const text = !allowed ? 'Google Health sync is available to authorized beta testers.'
    : linked ? 'Google Health is connected. Imports appear as provisional activity.'
    : snapshot.status === 'disconnected' ? 'Connect Google Health to import your wearable steps.'
    : googleFeedback[snapshot.status] || googleFeedback.error;
  $('#stepStatus').textContent = text;
  $('#googleHealthMenu').hidden = $('#googleHealthSteps').hidden = !visible;
  $('#googleHealthMenu').lastChild.nodeValue = linked ? 'Google Health' : 'Connect Google Health';
  const status = $('#googleHealthStatus');
  const previousResult = linked ? {
    no_data:'No records were returned on the last sync.',
    error:'The last sync couldn’t reach Google Health.',
    rate_limited:'Google Health limited the last sync.'
  }[snapshot?.result] : '';
  const nextStatus = previousResult ? text + ' ' + previousResult : text;
  if (status.textContent !== nextStatus) status.textContent = nextStatus;
  const lastSync = $('#googleHealthLastSync');
  lastSync.hidden = !snapshot?.lastSync;
  lastSync.textContent = snapshot?.lastSync ? 'Last successful sync ' + istDateTime(snapshot.lastSync) : '';
  const connect = $('#connectGoogleHealth');
  connect.hidden = !allowed;
  connect.className = linked ? 'secondary' : 'primary';
  connect.textContent = snapshot?.hasConnection ? 'Reconnect Google Health' : 'Connect Google Health';
  $('#refreshGoogleHealth').hidden = !allowed || !linked;
  $('#disconnectGoogleHealth').hidden = !snapshot?.hasConnection;
  $('#googleConsent').hidden=!allowed;
  googleControls.forEach(id => {$(id).disabled = googleHealthBusy});
  connect.disabled = googleHealthBusy || !googleConsent.checked;
}

function openGoogleHealth() {
  setMenu(false);
  if (tour) stopTour();
  if (!googleHealthDialog.open) googleHealthDialog.showModal();
}
$('#googleHealthMenu').onclick = $('#googleHealthSteps').onclick = () => {
  $('#googleHealthFeedback').textContent = '';
  openGoogleHealth();
};
$('#closeGoogleHealth').onclick = () => googleHealthDialog.close();

async function googleHealthRequest(action, extra = {}) {
  const response = await client.auth.getSession();
  const session = response.data?.session;
  if (response.error || !session?.access_token || session.user.id !== member?.id || leaving) {
    return {status:'signed_out'};
  }
  const result = await fetch(projectUrl + '/functions/v1/google-health',{
    method:'POST',headers:{Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},
    body:JSON.stringify({action,...extra}),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(45000)
  });
  return result.json();
}

async function runGoogleHealth(action, extra) {
  if (googleHealthBusy || leaving || (action === 'start' && !googleConsent.checked)) return;
  googleHealthBusy = true;
  const feedback = $('#googleHealthFeedback');
  feedback.textContent = action === 'sync' ? 'Refreshing Google Health steps…'
    : action === 'disconnect' ? 'Disconnecting Google Health…' : 'Connecting to Google Health…';
  paintGoogleHealth(googleHealthSnapshot);
  try {
    const result = await googleHealthRequest(action,extra);
    if (leaving) return;
    if (action === 'start' && result.status === 'started') {
      const target = new URL(result.url);
      if (target.origin !== 'https://accounts.google.com' || target.pathname !== '/o/oauth2/v2/auth' ||
          !/^[A-Za-z0-9_-]{43}$/.test(result.proof)) throw new Error('OAuth unavailable');
      sessionStorage.setItem(googleHealthProof,result.proof);
      location.assign(target.href);
      return;
    }
    const retry = result.status === 'rate_limited' && result.retryAt ? ' Try after '+istDateTime(result.retryAt)+'.' : '';
    feedback.textContent = (googleFeedback[result.status] || googleFeedback.error) + retry;
    if (['disconnected','revocation_unconfirmed'].includes(result.status) && model?.challenge?.googleHealth) {
      model.challenge.googleHealth = {allowed:googleHealthSnapshot?.allowed,status:'disconnected'};
      renderStepSummary(model.challenge);
    }
    if (action !== 'start') await refreshChallenge();
  } catch {
    if (!leaving) feedback.textContent = googleFeedback.error;
  } finally {
    googleHealthBusy = false;
    if (!leaving) paintGoogleHealth(googleHealthSnapshot);
  }
}
$('#connectGoogleHealth').onclick = () => runGoogleHealth('start',{consent:googleConsent.checked});
$('#refreshGoogleHealth').onclick = () => runGoogleHealth('sync');
$('#disconnectGoogleHealth').onclick = () => runGoogleHealth('disconnect');

async function handleGoogleHealthReturn() {
  const url = new URL(location.href);
  const status = url.searchParams.get('google_health');
  if (!status) return;
  url.searchParams.delete('google_health');
  window.history.replaceState(null,'',url.href);
  let proof;
  try {
    proof = sessionStorage.getItem(googleHealthProof);
    sessionStorage.removeItem(googleHealthProof);
  } catch {}
  await refreshing;
  if (leaving) return;
  openGoogleHealth();
  if (status === 'return' && proof) await runGoogleHealth('finish',{proof});
  else $('#googleHealthFeedback').textContent = status === 'error' ? googleFeedback.error : googleFeedback.expired;
}
