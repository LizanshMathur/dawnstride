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
