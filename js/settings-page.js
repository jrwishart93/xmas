import { bootProtectedPage } from '/js/app-common.js';
import { logout, requestPasswordReset } from '/js/auth.js';
import { createApi } from '/js/api.js';

function showStatus(id, message, isError = false) {
  const status = document.getElementById(id);
  status.textContent = message;
  status.hidden = false;
  status.classList.toggle('is-error', isError);
}

import { getPaymentHistory, formatFunds, paymentNameMap } from '/js/team-funds.js';
import { EmailAuthProvider, reauthenticateWithCredential, updatePassword } from 'https://www.gstatic.com/firebasejs/10.7.0/firebase-auth.js';

const el = id => document.getElementById(id);
const dateFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/London'
});

function drawRows(container, entries) {
  container.replaceChildren();
  for (const entry of entries) {
    const row = document.createElement('div');
    row.className = 'contribution-row';
    const date = document.createElement('span');
    date.textContent = entry.date ? dateFormat.format(new Date(entry.date)) : 'Date unavailable';
    if (entry.declared) date.textContent += ' · Self-reported';
    const value = document.createElement('strong');
    value.textContent = formatFunds(entry.amount);
    row.append(date, value);
    container.append(row);
  }
}

function renderBank(name, registrationName) {
  const normal = value => String(value || '').trim().replace(/\s+/g, ' ').toLowerCase();
  const aliases = new Map(Object.entries(paymentNameMap).map(([key, value]) => [normal(key), value]));
  const history = getPaymentHistory();
  const names = [name, registrationName].map(value => normal(aliases.get(normal(value)) || value));
  const match = names.find(key => history.some(row => normal(row.memberName) === key));
  const rows = history.filter(row => normal(row.memberName) === match);
  el('paidTotal').textContent = rows.length ? formatFunds(rows.reduce((sum, row) => sum + row.amount, 0)) : '—';
  el('paymentNote').textContent = rows.length
    ? rows.length + (rows.length === 1 ? ' bank payment' : ' bank payments') + ' · ' + rows[0].memberName
    : 'No bank payments matched your account name. If any are missing, ask the fund admin to check your leaderboard name.';
  drawRows(el('historyRows'), rows.map(row => ({ date: row.paidAt, amount: row.amount })));
}

async function cropPhoto(file) {
  if (file.size > 12 * 1024 * 1024) throw new Error('Choose a photo under 12 MB.');
  const image = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const size = Math.min(image.width, image.height);
    canvas.getContext('2d').drawImage(image, (image.width - size) / 2, (image.height - size) / 2, size, size, 0, 0, 256, 256);
    return canvas.toDataURL('image/jpeg', 0.84);
  } finally {
    image.close();
  }
}

bootProtectedPage(async (ctx) => {
  const api = createApi(ctx.user);
  const email = ctx.user.email;
  el('loginEmail').value = email;
  el('accountEmail').textContent = email;
  el('accountRole').textContent = ctx.membership.role === 'admin' ? 'Admin' : 'Member';
  el('passwordForm').onsubmit = async event => {
    event.preventDefault();
    const form = event.currentTarget;
    if (el('newPass').value !== el('repeatPass').value) {
      return showStatus('accountStatus', 'The new passwords do not match.', true);
    }
    const button = form.querySelector('button');
    button.disabled = true;
    try {
      const credential = EmailAuthProvider.credential(email, el('current').value);
      await reauthenticateWithCredential(ctx.user, credential);
      await updatePassword(ctx.user, el('newPass').value);
      form.reset();
      showStatus('accountStatus', 'Password changed.');
    } catch (error) {
      showStatus('accountStatus', error.code === 'auth/weak-password'
        ? 'Choose a stronger password.' : 'Unable to change password. Check your current password or request a reset link.', true);
    } finally {
      button.disabled = false;
    }
  };

  document.getElementById('resetPassword').addEventListener('click', async () => {
    if (!ctx.user?.email) return;
    try {
      await requestPasswordReset(ctx.user.email);
      showStatus('accountStatus', `Reset link sent to ${ctx.user.email}.`);
    } catch (error) {
      showStatus('accountStatus', error.message || 'Unable to send the reset email.', true);
    }
  });

  document.getElementById('settingsLogout').addEventListener('click', async () => {
    try {
      await logout();
    } finally {
      window.location.href = '/login/';
    }
  });

  api('/api/me/payments').then(({ payments }) => {
    if (payments.length) drawRows(el('appRows'), payments);
    else el('appRows').textContent = 'No app payments recorded yet.';
  }).catch(() => { el('appRows').textContent = 'Could not load app payments. Refresh to retry.'; });

  let photo = '';
  function preview(value) {
    photo = value;
    el('portrait').hidden = el('clearPhoto').hidden = !photo;
    el('initials').hidden = Boolean(photo);
    if (photo) el('portrait').src = photo;
    else el('portrait').removeAttribute('src');
  }
  try {
    const profile = await api('/api/me');
    const name = ctx.membership.displayName || ctx.user.displayName || '';
    el('profileName').value = name;
    el('initials').textContent = name.split(/\s+/).map(word => word[0]).join('').slice(0, 2).toUpperCase() || '?';
    el('username').value = profile.username || name.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 24);
    el('nickname').value = profile.nickname;
    preview(profile.photo);
    renderBank(profile.ledgerName, ctx.user.displayName);
    el('loading').hidden = true;
    el('profileForm').hidden = false;
  } catch {
    el('loading').textContent = 'Could not load your profile. Refresh to try again.';
    return;
  }
  el('choosePhoto').onclick = () => el('picture').click();
  el('clearPhoto').onclick = () => preview('');
  el('picture').onchange = async event => {
    const file = event.target.files[0];
    if (!file) return;
    event.target.value = '';
    el('profileSubmit').disabled = el('choosePhoto').disabled = true;
    try {
      preview(await cropPhoto(file));
      showStatus('profileStatus', 'Save your profile to keep this photo.');
    } catch {
      showStatus('profileStatus', 'Choose a JPEG, PNG or WebP photo under 12 MB.', true);
    } finally {
      el('profileSubmit').disabled = el('choosePhoto').disabled = false;
    }
  };
  el('profileForm').onsubmit = async event => {
    event.preventDefault();
    el('profileSubmit').disabled = true;
    try {
      const result = await api('/api/me', { method: 'PATCH', body: {
        displayName: el('profileName').value, username: el('username').value,
        nickname: el('nickname').value, photo,
      } });
      el('profileName').value = result.displayName;
      el('username').value = result.username;
      el('nickname').value = result.nickname;
      showStatus('profileStatus', 'Profile saved.');
    } catch (error) {
      showStatus('profileStatus', error.message, true);
    } finally {
      el('profileSubmit').disabled = false;
    }
  };
});
