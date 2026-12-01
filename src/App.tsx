import React, { useState } from "react";
import { Sparkles, CheckCircle2, Plus, Trash2, Activity, Layers, Search } from "lucide-react";

export default function App() {
  const [items, setItems] = useState([
    { id: 1, label: "Modul principal Watap asistent  completat", category: "Core", done: true },
    { id: 2, label: "Conectare Multi-AI & API Publice fără cheie", category: "API", done: true },
    { id: 3, label: "Workflow interactiv pregătit pentru utilizare", category: "UI", done: false }
  ]);
  const [text, setText] = useState("");
  const [filter, setFilter] = useState<"all" | "active" | "done">("all");
  const [query, setQuery] = useState("");

  const add = () => {
    if (!text.trim()) return;
    setItems(p => [...p, { id: Date.now(), label: text.trim(), category: "Custom", done: false }]);
    setText("");
  };

  const visible = items.filter(it => {
    if (filter === "active" && it.done) return false;
    if (filter === "done" && !it.done) return false;
    if (query.trim() && !it.label.toLowerCase().includes(query.toLowerCase())) return false;
    return true;
  });

  const doneCount = items.filter(x => x.done).length;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-6 max-w-3xl mx-auto space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-blue-600 to-purple-600 flex items-center justify-center shadow-lg"><Sparkles className="w-5 h-5" /></div>
          <div>
            <h1 className="text-lg font-bold capitalize">Watap asistent </h1>
            <p className="text-xs text-emerald-400">Început de cod finalizat și stabilizat autonom • savinalexandru2002-prog/Watap-asistent-</p>
          </div>
        </div>
        <div className="flex items-center gap-2 text-xs font-mono">
          <span className="px-2.5 py-1 rounded-full bg-blue-500/20 text-blue-300 flex items-center gap-1"><Layers className="w-3.5 h-3.5" /> {doneCount}/{items.length}</span>
          <span className="px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-300 flex items-center gap-1"><Activity className="w-3.5 h-3.5" /> LIVE</span>
        </div>
      </header>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <div className="sm:col-span-2 flex gap-2">
          <input value={text} onChange={e => setText(e.target.value)} onKeyDown={e => e.key === "Enter" && add()} placeholder="Adaugă element sau acțiune..." className="flex-1 bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-sm outline-none focus:border-blue-500" />
          <button onClick={add} className="px-4 py-2 bg-blue-600 hover:bg-blue-500 rounded-xl text-sm font-bold flex items-center gap-1"><Plus className="w-4 h-4" /> Adaugă</button>
        </div>
        <div className="flex items-center gap-2 bg-slate-900 border border-slate-800 rounded-xl px-3 py-2">
          <Search className="w-4 h-4 text-slate-500" />
          <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Filtrează..." className="bg-transparent text-sm outline-none w-full" />
        </div>
      </div>

      <div className="flex gap-2 text-xs">
        {(["all", "active", "done"] as const).map(f => (
          <button key={f} onClick={() => setFilter(f)} className={`px-3 py-1 rounded-lg font-semibold border ${filter === f ? "bg-blue-600 border-blue-500 text-white" : "bg-slate-900 border-slate-800 text-slate-400"}`}>
            {f === "all" ? "Toate" : f === "active" ? "Active" : "Finalizate"}
          </button>
        ))}
      </div>

      <div className="space-y-2">
        {visible.map(t => (
          <div key={t.id} className="flex items-center justify-between p-3 bg-slate-900 border border-slate-800 rounded-xl hover:border-slate-700 transition">
            <button onClick={() => setItems(p => p.map(x => x.id === t.id ? { ...x, done: !x.done } : x))} className="flex items-center gap-2.5 text-left text-sm">
              <CheckCircle2 className={`w-4 h-4 shrink-0 ${t.done ? "text-emerald-400" : "text-slate-600"}`} />
              <span className={t.done ? "line-through text-slate-400" : "text-slate-100"}>{t.label}</span>
              <span className="text-[10px] px-2 py-0.5 rounded bg-slate-800 text-slate-400 font-mono">{t.category}</span>
            </button>
            <button onClick={() => setItems(p => p.filter(x => x.id !== t.id))} className="text-slate-500 hover:text-red-400"><Trash2 className="w-4 h-4" /></button>
          </div>
        ))}
      </div>
    </div>
  );
}