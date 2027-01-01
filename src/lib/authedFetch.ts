import { auth } from './firebase.ts';

export async function authedFetch(url: string, options?: RequestInit): Promise<Response> {
  const headers = new Headers(options?.headers || {});
  try {
    const token = await auth.currentUser?.getIdToken(true);
    if (token) {
      headers.set('X-Firebase-Authorization', `Bearer ${token}`);
    }
  } catch {}
  if (!headers.has('X-Admin-Token')) {
    try {
      const adminToken = localStorage.getItem('alexia_admin_token');
      if (adminToken) headers.set('X-Admin-Token', adminToken);
    } catch {}
  }
  let res = await fetch(url, { ...options, headers });
  if (res.status === 401) {
    try {
      const freshToken = await auth.currentUser?.getIdToken(true);
      if (freshToken) {
        headers.set('X-Firebase-Authorization', `Bearer ${freshToken}`);
        res = await fetch(url, { ...options, headers });
      }
    } catch {}
  }
  return res;
}
