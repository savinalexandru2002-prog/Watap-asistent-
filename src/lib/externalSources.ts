// Surse externe gratuite (0 chei API necesare) integrate automat de WhatsAI Studio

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
    headers: { 'Content-Type': 'application/json' },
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
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider, prompt }),
  });
  const data = await res.json();
  return data;
}

