/**
 * Google Tasks Workspace Manager
 * Client-side integration adhering to Google Workspace OAuth guidelines:
 * - Scopes: https://www.googleapis.com/auth/tasks, https://www.googleapis.com/auth/tasks.readonly
 * - Strictly in-memory token storage (no localStorage/sessionStorage)
 * - Automatic 401 token invalidation
 */

import { GoogleAuthProvider, signInWithPopup } from 'firebase/auth';
import { auth } from './firebase';

export interface GoogleTaskList {
  id: string;
  title: string;
  updated?: string;
  selfLink?: string;
}

export interface GoogleTaskItem {
  id: string;
  title: string;
  notes?: string;
  status: 'needsAction' | 'completed';
  due?: string; // RFC 3339 timestamp
  completed?: string; // RFC 3339 timestamp
  updated?: string;
  parent?: string;
  position?: string;
  hidden?: boolean;
}

export interface TasksUserInfo {
  email: string | null;
  name: string | null;
  photo: string | null;
}

// Strictly in-memory storage for Google Tasks OAuth access token
let memoryAccessToken: string | null = null;
let memoryUserInfo: TasksUserInfo | null = null;
const authListeners = new Set<(isAuthenticated: boolean) => void>();

function notifyAuthChange() {
  const isAuth = Boolean(memoryAccessToken);
  authListeners.forEach((listener) => {
    try {
      listener(isAuth);
    } catch {}
  });
}

export function subscribeToTasksAuth(callback: (isAuthenticated: boolean) => void) {
  authListeners.add(callback);
  callback(Boolean(memoryAccessToken));
  return () => {
    authListeners.delete(callback);
  };
}

export function isTasksAuthenticated(): boolean {
  return Boolean(memoryAccessToken);
}

export function getTasksUserInfo(): TasksUserInfo | null {
  return memoryUserInfo;
}

export async function signInGoogleTasks(): Promise<{ success: boolean; user?: TasksUserInfo; error?: string }> {
  try {
    const provider = new GoogleAuthProvider();
    provider.addScope('https://www.googleapis.com/auth/tasks');
    provider.addScope('https://www.googleapis.com/auth/tasks.readonly');
    // Prompt consent to ensure refreshed access token
    provider.setCustomParameters({ prompt: 'select_account' });

    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const token = credential?.accessToken;

    if (!token) {
      throw new Error('Nu s-a putut obține token-ul de acces pentru Google Tasks.');
    }

    memoryAccessToken = token;
    memoryUserInfo = {
      email: result.user.email || null,
      name: result.user.displayName || result.user.email || 'Utilizator Google',
      photo: result.user.photoURL || null,
    };

    notifyAuthChange();
    return { success: true, user: memoryUserInfo };
  } catch (err: any) {
    console.error('Eroare autentificare Google Tasks:', err);
    let msg = err?.message || 'Autentificarea Google Tasks a eșuat.';
    if (err?.code === 'auth/popup-closed-by-user') {
      msg = 'Fereastra de autentificare Google a fost închisă de utilizator înainte de finalizare.';
    } else if (err?.code === 'auth/popup-blocked') {
      msg = 'Popup-ul de autentificare a fost blocat de browser. Permite popup-urile pentru acest site.';
    } else if (err?.message?.includes('Access blocked') || err?.message?.includes('Protecția avansată') || err?.message?.includes('neaprobată')) {
      msg = 'Google a blocat fereastra (Protecția avansată / Aplicație neconfirmată). Pentru a continua, apasă pe „Advanced” (Avansat) în fereastra Google și apoi „Go to adroit-timer-dz37z.firebaseapp.com (unsafe)” sau adaugă proiectul în Google Cloud Console.';
    }
    return {
      success: false,
      error: msg,
    };
  }
}

export function signOutGoogleTasks(): void {
  memoryAccessToken = null;
  memoryUserInfo = null;
  notifyAuthChange();
}

async function tasksFetch<T = any>(endpoint: string, options: RequestInit = {}): Promise<T> {
  if (!memoryAccessToken) {
    throw new Error('Nu ești autentificat în Google Tasks. Conectează-ți contul Google.');
  }

  const url = endpoint.startsWith('http') ? endpoint : `https://tasks.googleapis.com/tasks/v1${endpoint}`;
  const headers = new Headers(options.headers || {});
  headers.set('Authorization', `Bearer ${memoryAccessToken}`);
  headers.set('Accept', 'application/json');
  if (options.body && typeof options.body === 'string') {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(url, {
    ...options,
    headers,
  });

  if (response.status === 401) {
    // In-memory token expired or was revoked
    memoryAccessToken = null;
    notifyAuthChange();
    throw new Error('Sesiunea Google Tasks a expirat. Te rugăm să te reconectezi.');
  }

  if (response.status === 204) {
    return {} as T;
  }

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    const message = errorData?.error?.message || `Eroare Google Tasks: ${response.status} ${response.statusText}`;
    throw new Error(message);
  }

  return response.json();
}

/**
 * Fetch all task lists for the authenticated user
 */
export async function fetchTaskLists(): Promise<GoogleTaskList[]> {
  const data = await tasksFetch<{ items?: GoogleTaskList[] }>('/users/@me/lists');
  return data.items || [];
}

/**
 * Create a new task list
 */
export async function createTaskList(title: string): Promise<GoogleTaskList> {
  const cleanTitle = title.trim();
  if (!cleanTitle) throw new Error('Titlul listei nu poate fi gol.');
  return tasksFetch<GoogleTaskList>('/users/@me/lists', {
    method: 'POST',
    body: JSON.stringify({ title: cleanTitle }),
  });
}

/**
 * Delete a task list (Mandatory confirmation before calling)
 */
export async function deleteTaskList(listId: string): Promise<void> {
  await tasksFetch(`/users/@me/lists/${encodeURIComponent(listId)}`, {
    method: 'DELETE',
  });
}

/**
 * Fetch tasks from a specific task list
 */
export async function fetchTasks(listId: string): Promise<GoogleTaskItem[]> {
  const data = await tasksFetch<{ items?: GoogleTaskItem[] }>(
    `/lists/${encodeURIComponent(listId)}/tasks?showCompleted=true&showHidden=true`
  );
  return data.items || [];
}

/**
 * Create a new task in a list
 */
export async function createTask(
  listId: string,
  params: {
    title: string;
    notes?: string;
    due?: string; // Format: YYYY-MM-DD or ISO string
  }
): Promise<GoogleTaskItem> {
  const cleanTitle = params.title.trim();
  if (!cleanTitle) throw new Error('Titlul sarcinii este obligatoriu.');

  const payload: any = {
    title: cleanTitle,
    status: 'needsAction',
  };

  if (params.notes?.trim()) {
    payload.notes = params.notes.trim();
  }

  if (params.due) {
    // Google Tasks requires RFC 3339 timestamp (e.g. 2026-12-14T00:00:00.000Z)
    const dueDate = new Date(params.due);
    if (!isNaN(dueDate.getTime())) {
      payload.due = dueDate.toISOString();
    }
  }

  return tasksFetch<GoogleTaskItem>(`/lists/${encodeURIComponent(listId)}/tasks`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

/**
 * Toggle task completed / needsAction status
 */
export async function toggleTaskStatus(
  listId: string,
  taskId: string,
  isCompleted: boolean
): Promise<GoogleTaskItem> {
  const payload: any = {
    status: isCompleted ? 'completed' : 'needsAction',
  };
  if (isCompleted) {
    payload.completed = new Date().toISOString();
  }

  return tasksFetch<GoogleTaskItem>(`/lists/${encodeURIComponent(listId)}/tasks/${encodeURIComponent(taskId)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

/**
 * Delete a task (Mandatory confirmation modal in UI before calling)
 */
export async function deleteTask(listId: string, taskId: string): Promise<void> {
  await tasksFetch(`/lists/${encodeURIComponent(listId)}/tasks/${encodeURIComponent(taskId)}`, {
    method: 'DELETE',
  });
}

/**
 * Clear all completed tasks in a list
 */
export async function clearCompletedTasks(listId: string): Promise<void> {
  await tasksFetch(`/lists/${encodeURIComponent(listId)}/clear`, {
    method: 'POST',
  });
}
