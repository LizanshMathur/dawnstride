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
