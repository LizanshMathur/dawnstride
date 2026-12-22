'use strict';

const avatarBucket = 'dawnstride-avatars';
const profileDialog = $('#profileDialog');
const avatarInput = $('#avatarFile');
const nameInput = $('#displayName');
const profileNotice = $('#profileStatus');
let profile = null;
let avatarObjectUrl = '';
let editedPhoto = null;
let draftPhotoUrl = '';
let removePhoto = false;
let profileBusy = false;
let profileReading = null;
let decodingAvatar = 0;

function initials(name) {
  const words = name.trim().split(/\s+/u);
  const letters = [...words[0]].slice(0, words.length > 1 ? 1 : 2);
  if (words.length > 1) letters.push([...words.at(-1)][0]);
  return letters.join('').toLocaleUpperCase() || 'DS';
}
function paintAvatar(element, label, url) {
  const fallback = initials(label);
  element.textContent = fallback;
  if (!url) return;
  const img = document.createElement('img');
  img.alt = '';
  img.onerror = () => {if (element.contains(img)) element.textContent = fallback};
  img.src = url;
  element.replaceChildren(img);
}
function showMemberProfile() {
  const email = member.email || '';
  const name = profile?.display_name || '';
  $('#address').textContent = name || 'Your account';
  $('#accountEmail').textContent = email;
  $('#hello').dataset.name = name;
  paintAvatar(avatar, name || email, avatarObjectUrl);
  renderClock();
}
async function readProfile() {
  const {data, error} = await client.from('dawnstride_profiles')
    .select('display_name,avatar_path,revision').eq('user_id',member.id).maybeSingle();
  if (error) throw error;
  return data;
}
function replaceAvatarUrl(url) {
  if (avatarObjectUrl) URL.revokeObjectURL(avatarObjectUrl);
  avatarObjectUrl = url;
}
async function readAvatar(path) {
  const {data, error} = await client.storage.from(avatarBucket).download(path, {}, {cache:'no-store'});
  if (error || !data) throw error || new Error('Photo unavailable');
  return URL.createObjectURL(data);
}
async function loadMemberProfile() {
  if (profileReading) return profileReading;
  profileReading = (async () => {
    try {
      const latest = await readProfile();
      if (leaving) return false;
      if (latest?.avatar_path !== profile?.avatar_path || (latest?.avatar_path && !avatarObjectUrl)) {
        let url = '';
        try {
          if (latest?.avatar_path) url = await readAvatar(latest.avatar_path);
        } catch {
          if (profileDialog.open) profileNotice.textContent = 'Your saved photo couldn’t load.';
        }
        if (leaving) {
          if (url) URL.revokeObjectURL(url);
          return false;
        }
        replaceAvatarUrl(url);
      }
      profile = latest;
      showMemberProfile();
      return true;
    } catch {
      return false;
    } finally {
      profileReading = null;
    }
  })();
  return profileReading;
}
function setDraftPhoto(blob) {
  if (draftPhotoUrl) URL.revokeObjectURL(draftPhotoUrl);
  draftPhotoUrl = blob ? URL.createObjectURL(blob) : '';
  editedPhoto = blob;
}
function paintDraft() {
  paintAvatar($('#profilePreview'), nameInput.value.trim() || member.email || '',
    draftPhotoUrl || (removePhoto ? '' : avatarObjectUrl));
  $('#removeAvatar').hidden = !editedPhoto && (removePhoto || !profile?.avatar_path);
}
function setProfileBusy(busy) {
  profileBusy = busy;
  for (const control of [$('#closeProfile'), $('#saveProfile'), $('#removeAvatar'), nameInput, avatarInput]) {
    control.disabled = busy;
  }
}

$('#editProfile').onclick = async () => {
  if (!member || leaving || profileDialog.open) return;
  setMenu(false);
  if (tour) stopTour();
  nameInput.value = profile?.display_name || '';
  $('#profileEmail').value = member.email || '';
  profileNotice.textContent = 'Loading profile…';
  setProfileBusy(true);
  paintDraft();
  profileDialog.showModal();
  const loaded = await loadMemberProfile();
  if (leaving || !profileDialog.open) return;
  nameInput.value = profile?.display_name || '';
  paintDraft();
  setProfileBusy(false);
  if (loaded) {
    if (profileNotice.textContent === 'Loading profile…') profileNotice.textContent = '';
    nameInput.focus();
  } else {
    $('#saveProfile').disabled = true;
    profileNotice.textContent = 'Couldn’t load your profile. Close the editor and try again.';
  }
};
$('#closeProfile').onclick = () => profileDialog.close();
profileDialog.addEventListener('cancel', event => {
  if (profileBusy) event.preventDefault();
});
profileDialog.addEventListener('close', () => {
  ++decodingAvatar;
  setDraftPhoto(null);
  avatarInput.value = '';
  removePhoto = false;
  avatar.focus();
});
nameInput.oninput = paintDraft;
$('#removeAvatar').onclick = () => {
  ++decodingAvatar;
  setDraftPhoto(null);
  avatarInput.value = '';
  removePhoto = true;
  $('#saveProfile').disabled = false;
  profileNotice.textContent = 'Photo will be removed when you save.';
  paintDraft();
};
avatarInput.onchange = async () => {
  const file = avatarInput.files[0];
  if (!file) return;
  const selection = ++decodingAvatar;
  $('#saveProfile').disabled = true;
  profileNotice.textContent = 'Preparing photo…';
  try {
    const jpeg = await resizePhoto(file, {maxDimension:512,maxBytes:200*1024});
    if (selection !== decodingAvatar || !profileDialog.open) return;
    setDraftPhoto(jpeg);
    removePhoto = false;
    profileNotice.textContent = 'Photo ready to save.';
    paintDraft();
  } catch {
    if (selection !== decodingAvatar || !profileDialog.open) return;
    avatarInput.value = '';
    profileNotice.textContent = 'Couldn’t open this photo. Try another image under 20 MB.';
  } finally {
    if (selection === decodingAvatar && profileDialog.open) $('#saveProfile').disabled = false;
  }
};

$('#profileForm').onsubmit = async event => {
  event.preventDefault();
  if (profileBusy || $('#saveProfile').disabled || leaving) return;
  const name = nameInput.value.trim().normalize('NFC');
  if ([...name].length > 48 || /[\p{Cc}\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/u.test(name)) {
    profileNotice.textContent = 'Use up to 48 characters without control characters.';
    return;
  }
  const revision = profile?.revision || 0;
  const originalPath = profile?.avatar_path || null;
  const newPath = editedPhoto ? member.id + '/' + crypto.randomUUID() + '.jpg' : null;
  const nextPath = newPath || (removePhoto ? null : originalPath);
  profileNotice.textContent = 'Saving profile…';
  setProfileBusy(true);
  let profileWriteStarted = false;
  try {
    if (newPath) {
      const {error} = await client.storage.from(avatarBucket).upload(newPath, editedPhoto, {
        contentType:'image/jpeg', cacheControl:'0', upsert:false
      });
      if (error) throw error;
    }
    profileWriteStarted = true;
    const {data,error} = await client.rpc('dawnstride_save_profile', {
      p_display_name:name,p_avatar_path:nextPath,p_revision:revision
    });
    if (error || !data?.profile) {
      // A lost response can follow a committed update. Check before cleanup.
      const saved = await readProfile();
      if (Number(saved?.revision) !== Number(revision) + 1 || (saved.avatar_path || null) !== nextPath ||
        (saved.display_name || '') !== name) throw error || new Error('Profile save unconfirmed');
      profile = saved;
    } else {
      profile = data.profile;
    }
    if (leaving) return;
    if (newPath) replaceAvatarUrl(URL.createObjectURL(editedPhoto));
    else if (!nextPath) replaceAvatarUrl('');
    showMemberProfile();
    profileDialog.close();
    if (originalPath && originalPath !== nextPath) {
      try {
        const {data:removed,error:cleanupError} = await client.storage.from(avatarBucket).remove([originalPath]);
        if (cleanupError || !removed?.length) throw cleanupError || new Error('Previous photo still present');
      } catch {
        if (!leaving) notify('Profile saved. The previous photo could not be removed.');
        return;
      }
    }
    if (!leaving) notify('Profile saved');
  } catch (error) {
    if (leaving) return;
    if (newPath && (!profileWriteStarted || error?.code === '40001')) {
      try { await client.storage.from(avatarBucket).remove([newPath]); } catch {}
    }
    profileNotice.textContent = error?.code === '40001'
      ? 'Your profile changed elsewhere. Reopen the editor to see the latest version.'
      : 'Couldn’t confirm the save. Reopen the editor to check your profile.';
  } finally {
    setProfileBusy(false);
  }
};
