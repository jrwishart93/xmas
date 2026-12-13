import { leaveAccount } from '/js/auth.js';

document.addEventListener('click', event => {
  const button = event.target.closest('#adminSwitch');
  if (button) leaveAccount(button, true);
});
