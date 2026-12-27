import { auth } from './firebase.ts';

export async function authedFetch(url: string, options?: RequestInit): Promise<Response> {
  const headers = new Headers(options?.headers || {});
  try {
    const token = await auth.currentUser?.getIdToken();
    if (token) {
      headers.set('X-Firebase-Authorization', `Bearer ${token}`);
      headers.set('Authorization', `Bearer ${token}`);
    }
  } catch {}
  if (!headers.has('X-Admin-Token')) {
    try {
      const adminToken = localStorage.getItem('alexia_admin_token');
      if (adminToken) headers.set('X-Admin-Token', adminToken);
    } catch {}
  }
  return fetch(url, { ...options, headers });
}
