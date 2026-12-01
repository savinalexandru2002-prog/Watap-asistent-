// Surse externe gratuite (0 chei API necesare) integrate automat de WhatsAI Studio

// Catalog Produse & Coș E-Commerce Gratuit (0 chei)
export async function getStoreProducts(limit = 12) {
  const res = await fetch(`https://dummyjson.com/products?limit=${limit}`);
  const data = await res.json();
  return data.products || [];
}

// Galerie Foto & Imagini HD Gratuite (0 chei)
export async function getSampleImages(limit = 12) {
  const res = await fetch(`https://picsum.photos/v2/list?limit=${limit}`);
  return res.json();
}

// Proxy Multi-AI (Claude AI, Gemini, GPT-4o, DeepSeek, Groq, Mistral, Open Source)
export async function askWorldAI(prompt: string, provider: "claude" | "gemini" | "openai" | "deepseek" | "groq" | "mistral" | "swarm" = "claude") {
  const res = await fetch("/api/ai/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ provider, prompt })
  });
  const data = await res.json();
  return data.text;
}
