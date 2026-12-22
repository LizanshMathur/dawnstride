'use strict';
const privacyDialog = $('#privacyDialog');
const deletionInput = $('#deleteConfirmation');
const deletionButton = $('#deleteAccount');
let deletingAccount = false;
function openPrivacy(){
  if(!member || leaving)return;
  setMenu(false);
  if(tour)stopTour();
  deletionInput.value='';
  deletionButton.disabled=true;
  $('#deleteStatus').textContent='';
  $('#deleteReauth').hidden=true;
  if(!privacyDialog.open)privacyDialog.showModal();
}
$('#privacySettings').onclick=$('#bootPrivacy').onclick=openPrivacy;
$('#closePrivacy').onclick=()=>{if(!deletingAccount)privacyDialog.close()};
$('#deleteReauth').onclick=()=>logout();
privacyDialog.addEventListener('cancel',e=>{if(deletingAccount)e.preventDefault()});
deletionInput.oninput=()=>{deletionButton.disabled=deletingAccount || deletionInput.value!=='DELETE'};
deletionButton.onclick=async()=>{
  if(deletingAccount||deletionInput.value!=='DELETE'||!member||leaving||uploading||profileBusy||googleHealthBusy)return;
  deletingAccount=true;
  deletionButton.disabled=deletionInput.disabled=true;
  $('#deleteStatus').textContent='Deleting your account and files…';
  try{
    const result=await googleHealthRequest('delete_account',{confirmation:'DELETE'});
    if(result.status==='reauth_required'){
      $('#deleteStatus').textContent='Please sign out and sign in with a new email code, then retry.';
      $('#deleteReauth').hidden=false;
      return;
    }
    if(result.status==='deleted'){
      try {sessionStorage.removeItem(googleHealthProof)} catch {}
      // The Auth account no longer exists; discard the local session and
      // leave even if the server rejects sign-out for that deleted account.
      await client.auth.signOut({scope:'local'}).catch(()=>undefined);
      if(!leaving)leave();
      return;
    }
    if(result.status==='deletion_pending'){
      $('#deleteStatus').textContent='Deletion has started. We will retry incomplete cleanup. You may retry here or contact privacy support.';
      return;
    }
    $('#deleteStatus').textContent='Deletion was not confirmed. Please retry or contact privacy support.';
  }catch{
    $('#deleteStatus').textContent='Deletion could not be confirmed. Please retry or contact privacy support.';
  }finally{
    deletingAccount=false;
    deletionInput.disabled=false;
    deletionButton.disabled=deletionInput.value!=='DELETE';
  }
};
