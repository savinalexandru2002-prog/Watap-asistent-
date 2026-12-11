// Surse externe gratuite (0 chei API necesare) integrate automat de WhatsAI Studio
import { auth } from './firebase.ts';

// Antetele de autentificare pentru rutele API protejate: token Firebase ID
// când utilizatorul e logat cu Google, sau X-Admin-Token pentru loginul direct.
async function authHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  try {
    const token = await auth.currentUser?.getIdToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
      return headers;
    }
  } catch {}
  try {
    const adminToken = localStorage.getItem('alexia_admin_token');
    if (adminToken) headers['X-Admin-Token'] = adminToken;
  } catch {}
  return headers;
}

// Catalog Produse & Coș E-Commerce Gratuit (0 chei)
export async function getStoreProducts(limit = 12) {
  const res = await fetch(`https://dummyjson.com/products?limit=${limit}`);
  const data = await res.json();
  return data.products || [];
}

// Galerie Tematică Proxy intern (imagini convertite 640x640)
export async function getSampleImages(query = 'minimal luxury obsidian') {
  const res = await fetch('/api/ai/search-images', {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify({ query }),
  });
  const data = await res.json();
  return data.images || [];
}

// Orchestrator Multi-AI Global (Swarm, Gemini, Claude, GPT-4o, DeepSeek, Groq Llama, Mistral, Grok, Perplexity, Open-Source)
export async function askWorldAI(
  prompt: string,
  provider:
    | 'swarm'
    | 'gemini'
    | 'claude'
    | 'openai'
    | 'deepseek'
    | 'groq'
    | 'mistral'
    | 'xai'
    | 'perplexity'
    | 'opensource' = 'swarm'
) {
  const res = await fetch('/api/ai/generate', {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify({ provider, prompt }),
  });
  const data = await res.json();
  return data;
}

