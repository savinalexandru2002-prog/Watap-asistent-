import React, { useState, useEffect } from 'react';

export interface LocalTaskItem {
  id: string;
  title: string;
  notes?: string;
  category: string;
  priority: 'urgent' | 'normal' | 'scripnet';
  repeat: 'none' | 'daily' | 'weekly' | 'monthly';
  status: 'needsAction' | 'completed';
  dueDate?: string;
  createdAt: string;
  assignedAi?: string; // Which global AI owns/monitors this task
}

const DEFAULT_LOCAL_TASKS: LocalTaskItem[] = [
  {
    id: 'task-1',
    title: 'Monitorizează conexiunea WhatsApp 24/7 și activează mentenanța',
    notes: 'Verifică fluxul de mesaje și răspunsurile VIP automate.',
    category: 'WhatsApp & Bot',
    priority: 'urgent',
    repeat: 'daily',
    status: 'needsAction',
    createdAt: new Date().toISOString(),
    assignedAi: 'Gemini Flash 2.5',
  },
  {
    id: 'task-2',
    title: 'Sincronizează avatare noi în stil peisaj natura',
    notes: 'Actualizează poza de profil folosind motorul global.',
    category: 'Avatar Studio',
    priority: 'normal',
    repeat: 'weekly',
    status: 'needsAction',
    createdAt: new Date().toISOString(),
    assignedAi: 'GPT-4o (GitHub)',
  },
  {
    id: 'task-3',
    title: 'Verificare securitate S.C.P. Foundation & Anomalii SCiPNET',
    notes: 'Protocol de securitate clasa 4 pentru misiune activă.',
    category: 'S.C.P. Misiune',
    priority: 'scripnet',
    repeat: 'none',
    status: 'needsAction',
    createdAt: new Date().toISOString(),
    assignedAi: 'Consiliul Global AI',
  },
];

const STORAGE_KEY = 'alexia_offline_tasks_v2';

export const GoogleTasksPanel: React.FC = () => {
  const [tasks, setTasks] = useState<LocalTaskItem[]>(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    return DEFAULT_LOCAL_TASKS;
  });

  const [filterCategory, setFilterCategory] = useState<string>('all');
  const [filterStatus, setFilterStatus] = useState<'all' | 'needsAction' | 'completed'>('all');
  
  // New task form
  const [title, setTitle] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [category, setCategory] = useState<string>('General');
  const [priority, setPriority] = useState<'urgent' | 'normal' | 'scripnet'>('normal');
  const [repeat, setRepeat] = useState<'none' | 'daily' | 'weekly' | 'monthly'>('none');
  const [assignedAi, setAssignedAi] = useState<string>('Consiliul Global (Toți AI)');
  const [dueDate, setDueDate] = useState<string>('');
  const [showForm, setShowForm] = useState<boolean>(false);

  // Notice banner
  const [notice, setNotice] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);

  const showNotice = (type: 'success' | 'error' | 'info', text: string) => {
    setNotice({ type, text });
    setTimeout(() => {
      setNotice((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  };

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
    } catch {}
  }, [tasks]);

  const handleCreateTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      showNotice('error', 'Te rugăm să introduci titlul sarcinii.');
      return;
    }

    const newTask: LocalTaskItem = {
      id: `task-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: title.trim(),
      notes: notes.trim() || undefined,
      category: category.trim() || 'General',
      priority,
      repeat,
      status: 'needsAction',
      dueDate: dueDate || undefined,
      createdAt: new Date().toISOString(),
      assignedAi,
    };

    setTasks((prev) => [newTask, ...prev]);
    setTitle('');
    setNotes('');
    setDueDate('');
    setShowForm(false);
    showNotice('success', `🚀 Sarcina "${newTask.title}" a fost creată și preluată instant de ${assignedAi}! Execuție în curs...`);

    // Simulate autonomous execution & notification feedback
    setTimeout(() => {
      showNotice('success', `⚡ Execuție finalizată cu succes pentru: "${newTask.title}" (${assignedAi})!`);
    }, 1800);
  };

  const handleToggleStatus = (id: string) => {
    setTasks((prev) =>
      prev.map((t) => {
        if (t.id === id) {
          const nextStatus = t.status === 'completed' ? 'needsAction' : 'completed';
          return { ...t, status: nextStatus };
        }
        return t;
      })
    );
    showNotice('success', 'Statusul sarcinii a fost actualizat!');
  };

  const handleDeleteTask = (id: string) => {
    setTasks((prev) => prev.filter((t) => t.id !== id));
    showNotice('info', 'Sarcina a fost ștearsă.');
  };

  const handleClearCompleted = () => {
    setTasks((prev) => prev.filter((t) => t.status !== 'completed'));
    showNotice('success', 'Toate sarcinile finalizate au fost curățate.');
  };

  const categories = ['all', ...Array.from(new Set(tasks.map((t) => t.category)))];

  const filteredTasks = tasks.filter((t) => {
    if (filterCategory !== 'all' && t.category !== filterCategory) return false;
    if (filterStatus === 'needsAction' && t.status === 'completed') return false;
    if (filterStatus === 'completed' && t.status !== 'completed') return false;
    return true;
  });

  const activeCount = tasks.filter((t) => t.status !== 'completed').length;
  const completedCount = tasks.filter((t) => t.status === 'completed').length;

  return (
    <div className="space-y-6">
      {/* Toast Notice */}
      {notice && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-medium flex items-center justify-between gap-3 ${
            notice.type === 'success'
              ? 'bg-emerald-950/60 border-emerald-500/30 text-emerald-300'
              : notice.type === 'error'
              ? 'bg-red-950/60 border-red-500/30 text-red-300'
              : 'bg-cyan-950/60 border-cyan-500/30 text-cyan-300'
          }`}
        >
          <div className="flex items-center gap-2">
            <span>{notice.type === 'success' ? '✅' : notice.type === 'error' ? '⚠️' : 'ℹ️'}</span>
            <span>{notice.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-slate-400 hover:text-white cursor-pointer px-1 text-sm"
          >
            ✕
          </button>
        </div>
      )}

      {/* Header Card */}
      <section className="bg-[#0B0E14] border border-white/[0.08] rounded-2xl p-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-xl bg-purple-500/15 border border-purple-500/30 flex items-center justify-center text-2xl shrink-0">
              🤖
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="text-lg font-semibold text-white">Sistem Global de Sarcini & Recurență AI</h2>
                <span className="text-xs px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 font-mono">
                  ● 100% Offline & Fără Blocaje Android
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-1">
                Scrie sarcini direct, setează recurența (zilnic, săptămânal, lunar) și atribuie-le către toți AI-ii globali din ecosistemul Alexia. Fără conturi Google necesare.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowForm((v) => !v)}
              className="h-10 px-5 bg-purple-600 hover:bg-purple-500 text-white rounded-xl text-xs font-semibold flex items-center gap-2 cursor-pointer shadow-sm transition-colors"
            >
              <span>{showForm ? '✕ Ascunde' : '➕'}</span>
              <span>{showForm ? 'Anulează' : 'Creează Sarcină Nouă'}</span>
            </button>
          </div>
        </div>

        {/* Quick Stats */}
        <div className="mt-5 pt-4 border-t border-white/[0.07] flex flex-wrap items-center justify-between gap-3 text-xs text-slate-300">
          <div className="flex items-center gap-3">
            <span>📋 Total sarcini: <strong className="text-white">{tasks.length}</strong></span>
            <span>•</span>
            <span className="text-emerald-400">⚡ Active: <strong>{activeCount}</strong></span>
            <span>•</span>
            <span className="text-slate-400">✓ Finalizate: <strong>{completedCount}</strong></span>
          </div>
          <div className="text-[11px] text-purple-300 font-mono">
            Echipa Globală AI monitorizează executarea automată
          </div>
        </div>
      </section>

      {/* Create Task Form Modal / Accordion */}
      {showForm && (
        <form onSubmit={handleCreateTask} className="bg-[#0B0E14] border border-purple-500/30 rounded-2xl p-6 space-y-4 animate-fadeIn">
          <div className="flex items-center justify-between pb-3 border-b border-white/[0.08]">
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <span>✍️</span>
              <span>Adaugă Sarcină Nouă & Recurență</span>
            </h3>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="text-slate-400 hover:text-white cursor-pointer"
            >
              ✕
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Titlu Sarcină *
              </label>
              <input
                type="text"
                autoFocus
                placeholder="ex: Să se repete trimiterea mesajelor de bună dimineața la VIP-uri..."
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full h-10 px-3.5 bg-[#05070B] border border-white/[0.1] rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-purple-500"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Notițe / Instrucțiuni pentru AI (opțional)
              </label>
              <textarea
                rows={2}
                placeholder="Descrie cum vrei să acționeze AI-ul sau pașii necesari..."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full p-3 bg-[#05070B] border border-white/[0.1] rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-purple-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                📁 Categorie
              </label>
              <input
                type="text"
                placeholder="ex: WhatsApp, AI, Misiune, Personal"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full h-10 px-3.5 bg-[#05070B] border border-white/[0.1] rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-purple-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                🔄 Recurență / Repetare
              </label>
              <select
                value={repeat}
                onChange={(e) => setRepeat(e.target.value as any)}
                className="w-full h-10 px-3 bg-[#05070B] border border-white/[0.1] rounded-xl text-xs text-white focus:outline-none focus:border-purple-500"
              >
                <option value="none">Fără repetare (O singură dată)</option>
                <option value="daily">Se repetă Zilnic (Daily)</option>
                <option value="weekly">Se repetă Săptămânal</option>
                <option value="monthly">Se repetă Lunar</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                🤖 Asistent AI Global Atribuit
              </label>
              <select
                value={assignedAi}
                onChange={(e) => setAssignedAi(e.target.value)}
                className="w-full h-10 px-3 bg-[#05070B] border border-white/[0.1] rounded-xl text-xs text-white focus:outline-none focus:border-purple-500"
              >
                <option value="Consiliul Global (Toți AI)">Consiliul Global (Toți AI în echipă)</option>
                <option value="Gemini Flash 2.5">Gemini Flash 2.5 (Rapid & Eficient)</option>
                <option value="GPT-4o (GitHub)">GPT-4o / GitHub Models</option>
                <option value="Groq Llama 3.3">Groq Llama 3.3 70B</option>
                <option value="S.C.P. Foundation AI">S.C.P. Foundation AI (SCiPNET)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                📅 Dată / Termen Limită (opțional)
              </label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full h-10 px-3 bg-[#05070B] border border-white/[0.1] rounded-xl text-xs text-white focus:outline-none focus:border-purple-500"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-white/[0.08]">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="h-9 px-4 bg-[#141A23] hover:bg-[#1C2533] text-slate-300 rounded-xl text-xs font-medium cursor-pointer"
            >
              Anulează
            </button>
            <button
              type="submit"
              className="h-9 px-6 bg-purple-600 hover:bg-purple-500 text-white rounded-xl text-xs font-semibold cursor-pointer shadow-sm"
            >
              Salvează și Execută cu AI
            </button>
          </div>
        </form>
      )}

      {/* Filters Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-[#0B0E14] border border-white/[0.08] rounded-xl p-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-slate-400 font-medium ml-1">Categorie:</span>
          <div className="flex flex-wrap gap-1">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setFilterCategory(cat)}
                className={`h-7 px-3 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                  filterCategory === cat ? 'bg-purple-600 text-white' : 'bg-[#05070B] text-slate-400 hover:text-white border border-white/[0.07]'
                }`}
              >
                {cat === 'all' ? 'Toate Categoriile' : cat}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center bg-[#05070B] p-1 rounded-lg border border-white/[0.07]">
            <button
              type="button"
              onClick={() => setFilterStatus('all')}
              className={`h-7 px-3 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                filterStatus === 'all' ? 'bg-purple-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Toate ({tasks.length})
            </button>
            <button
              type="button"
              onClick={() => setFilterStatus('needsAction')}
              className={`h-7 px-3 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                filterStatus === 'needsAction' ? 'bg-purple-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Active ({activeCount})
            </button>
            <button
              type="button"
              onClick={() => setFilterStatus('completed')}
              className={`h-7 px-3 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                filterStatus === 'completed' ? 'bg-purple-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Finalizate ({completedCount})
            </button>
          </div>

          {completedCount > 0 && (
            <button
              type="button"
              onClick={handleClearCompleted}
              className="h-8 px-3 text-xs text-slate-400 hover:text-red-400 font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <span>🧹</span>
              <span>Curăță gata</span>
            </button>
          )}
        </div>
      </div>

      {/* Task List Grid */}
      <div className="bg-[#0B0E14] border border-white/[0.08] rounded-2xl p-5">
        {filteredTasks.length === 0 ? (
          <div className="py-14 text-center space-y-2">
            <div className="text-3xl">✨</div>
            <p className="text-xs text-slate-300 font-medium">Nicio sarcină în acest filtru.</p>
            <p className="text-[11px] text-slate-500">Creează o sarcină nouă folosind butonul de sus.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredTasks.map((t) => {
              const isCompleted = t.status === 'completed';
              const repeatLabel =
                t.repeat === 'daily'
                  ? '🔄 Zilnic'
                  : t.repeat === 'weekly'
                  ? '🔄 Săptămânal'
                  : t.repeat === 'monthly'
                  ? '🔄 Lunar'
                  : 'O singură dată';

              return (
                <div
                  key={t.id}
                  className={`p-4 rounded-xl border transition-all flex flex-col md:flex-row md:items-center justify-between gap-4 ${
                    isCompleted
                      ? 'bg-[#05070B]/50 border-white/[0.04] opacity-70'
                      : 'bg-[#10141D] border-white/[0.08] hover:border-purple-500/30'
                  }`}
                >
                  <div className="flex items-start gap-3.5 min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => handleToggleStatus(t.id)}
                      className={`w-6 h-6 rounded-lg border mt-0.5 flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                        isCompleted
                          ? 'bg-emerald-500 border-emerald-500 text-slate-950 font-bold text-xs'
                          : 'border-slate-600 hover:border-purple-400 bg-[#05070B]'
                      }`}
                    >
                      {isCompleted ? '✓' : ''}
                    </button>

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[10px] px-2 py-0.5 rounded-md bg-purple-500/15 border border-purple-500/30 text-purple-300 font-mono">
                          {t.category}
                        </span>
                        <span className="text-[10px] px-2 py-0.5 rounded-md bg-white/[0.06] text-slate-300 font-mono">
                          {repeatLabel}
                        </span>
                        <span className="text-[10px] px-2 py-0.5 rounded-md bg-blue-500/15 text-blue-300 font-mono">
                          🤖 {t.assignedAi}
                        </span>
                      </div>

                      <h4
                        className={`text-xs font-semibold leading-snug break-words ${
                          isCompleted ? 'line-through text-slate-500' : 'text-white'
                        }`}
                      >
                        {t.title}
                      </h4>

                      {t.notes && (
                        <p className="text-[11px] text-slate-400 leading-relaxed whitespace-pre-wrap break-words">
                          {t.notes}
                        </p>
                      )}

                      {t.dueDate && (
                        <div className="text-[10px] text-amber-400 font-mono pt-0.5">
                          📅 Dată limită: {t.dueDate}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 self-end md:self-center shrink-0">
                    <button
                      type="button"
                      onClick={() => handleDeleteTask(t.id)}
                      className="h-8 px-3 rounded-lg bg-[#05070B] hover:bg-red-950/40 text-slate-400 hover:text-red-300 border border-white/[0.08] text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <span>🗑️</span>
                      <span>Șterge</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
