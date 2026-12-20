window.currentUser = null;

document.getElementById('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const username = document.getElementById('login-username').value.trim();
    const password = document.getElementById('login-password').value;
    const res = await API.post('/auth/login', { username, password });
    localStorage.setItem('pos_token', res.token);
    window.currentUser = res.user;
    bootApp();
  } catch (err) {
    showToast(err.message, 'err');
  }
});

document.getElementById('logout-btn').addEventListener('click', () => {
  localStorage.removeItem('pos_token');
  window.currentUser = null;
  document.getElementById('app-shell').classList.add('hidden');
  document.getElementById('auth-screen').classList.remove('hidden');
});

async function tryAutoLogin() {
  if (!API.getToken()) return;
  try {
    const res = await API.get('/auth/me');
    window.currentUser = res.user;
    bootApp();
  } catch {
    localStorage.removeItem('pos_token');
  }
}


document.getElementById('setup-admin-btn')?.addEventListener('click', async () => {
  const name = prompt('Administrator full name:');
  if (!name) return;
  const username = prompt('Choose administrator username:');
  if (!username) return;
  const password = prompt('Choose password (at least 6 characters):');
  if (!password || password.length < 6) return showToast('Password must be at least 6 characters.', 'err');
  try {
    const res = await API.post('/auth/setup', { name, username, password });
    localStorage.setItem('pos_token', res.token);
    window.currentUser = res.user;
    bootApp();
  } catch (err) {
    showToast(err.message, 'err');
  }
});
