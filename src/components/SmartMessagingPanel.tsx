import React, { useState, useEffect } from 'react';
import { authedFetch } from '../lib/authedFetch.ts';

interface PendingReplyItem {
  id: string;
  remoteJid: string;
  senderPhone: string;
  senderName: string;
  incomingText: string;
  proposedReply: string;
  modelUsed: string;
  createdAt: string;
  status: 'pending' | 'approved' | 'rejected';
}

interface ScheduledMessageItem {
  id: string;
  targetJid: string;
  targetPhone: string;
  text: string;
  scheduledFor: string;
  createdAt: string;
  sent: boolean;
  sentAt?: string;
  cancelled: boolean;
}

interface ContactMemoryItem {
  contactRef?: string;
  phone: string;
  name: string;
  tone: string;
  keyTopics: string[];
  summary?: string;
  recentMessages?: { role: 'user' | 'assistant'; text: string; timestamp: string }[];
  lastInteractionAt: string;
  interactionCount: number;
}

interface SystemReminderUiItem {
  id: string;
  channel: 'whatsapp' | 'telegram';
  targetJidOrChatId: string;
  senderName: string;
  taskText: string;
  remindAt: string;
  sent: boolean;
  cancelled?: boolean;
}

interface DetailedWaLogItem {
  id: string;
  timestamp: string;
  senderPhone: string;
  senderName: string;
  isGroup: boolean;
  incomingText: string;
  action: 'replied' | 'ignored' | 'stopped_by_vip' | 'started_by_vip' | 'antispam_blocked' | 'quiet_hours_ignored' | 'pending_approval';
  reason?: string;
  replyText?: string;
  modelUsed?: string;
  durationMs?: number;
  mediaType?: 'text' | 'audio' | 'image';
}

interface SmartMessagingPanelProps {
  requireNonVipApproval: boolean;
  onToggleRequireNonVipApproval: (next: boolean) => void;
}

export function SmartMessagingPanel({
  requireNonVipApproval,
  onToggleRequireNonVipApproval,
}: SmartMessagingPanelProps) {
  const [subTab, setSubTab] = useState<'logs' | 'approvals' | 'scheduled' | 'reminders' | 'memory' | 'translate'>('logs');
  const [pendingReplies, setPendingReplies] = useState<PendingReplyItem[]>([]);
  const [scheduledMsgs, setScheduledMsgs] = useState<ScheduledMessageItem[]>([]);
  const [reminders, setReminders] = useState<SystemReminderUiItem[]>([]);
  const [remText, setRemText] = useState('');
  const [remChannel, setRemChannel] = useState<'whatsapp' | 'telegram'>('telegram');
  const [memories, setMemories] = useState<ContactMemoryItem[]>([]);
  const [detailedLogs, setDetailedLogs] = useState<DetailedWaLogItem[]>([]);

  // Search filters for unified log search (contact, keyword, date, action)
  const [searchKeyword, setSearchKeyword] = useState('');
  const [searchSender, setSearchSender] = useState('');
  const [searchDate, setSearchDate] = useState('');
  const [searchAction, setSearchAction] = useState('');

  // Schedule form
  const [schedPhone, setSchedPhone] = useState('');
  const [schedText, setSchedText] = useState('');
  const [schedDateTime, setSchedDateTime] = useState('');

  // Translation form
  const [transText, setTransText] = useState('');
  const [transTarget, setTransTarget] = useState('en');
  const [transResult, setTransResult] = useState<{ translatedText: string; detectedLanguage: string; modelUsed: string } | null>(null);
  const [translating, setTranslating] = useState(false);

  const [notice, setNotice] = useState<string | null>(null);

  const fetchPending = async () => {
    try {
      const res = await authedFetch('/api/whatsapp/pending-replies');
      const data = await res.json();
      if (data.success && Array.isArray(data.pending)) setPendingReplies(data.pending);
    } catch {}
  };

  const fetchScheduled = async () => {
    try {
      const res = await authedFetch('/api/whatsapp/scheduled-messages');
      const data = await res.json();
      if (data.success && Array.isArray(data.messages)) setScheduledMsgs(data.messages);
    } catch {}
  };

  const fetchMemories = async () => {
    try {
      const res = await authedFetch('/api/contacts/memories');
      const data = await res.json();
      if (data.success && Array.isArray(data.memories)) setMemories(data.memories);
    } catch {}
  };

  const fetchReminders = async () => {
    try {
      const res = await authedFetch('/api/reminders');
      const data = await res.json();
      if (data.success && Array.isArray(data.reminders)) setReminders(data.reminders);
    } catch {}
  };

  const fetchDetailedLogs = async () => {
    try {
      const params = new URLSearchParams();
      if (searchKeyword.trim()) params.set('search', searchKeyword.trim());
      if (searchSender.trim()) params.set('sender', searchSender.trim());
      if (searchDate.trim()) params.set('date', searchDate.trim());
      if (searchAction.trim()) params.set('action', searchAction.trim());
      params.set('limit', '80');

      const res = await authedFetch(`/api/whatsapp/detailed-logs?${params.toString()}`);
      const data = await res.json();
      if (data.success && Array.isArray(data.logs)) setDetailedLogs(data.logs);
    } catch {}
  };

  useEffect(() => {
    fetchPending();
    fetchScheduled();
    fetchReminders();
    fetchMemories();
    fetchDetailedLogs();
    const timer = setInterval(() => {
      fetchPending();
      fetchScheduled();
      fetchReminders();
      fetchDetailedLogs();
    }, 10000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    fetchDetailedLogs();
  }, [searchKeyword, searchSender, searchDate, searchAction]);

  const handleApproveReply = async (id: string) => {
    try {
      const res = await authedFetch(`/api/whatsapp/pending-replies/${id}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const data = await res.json();
      if (data.success) {
        setNotice('✅ Răspuns aprobat și trimis!');
        fetchPending();
        fetchDetailedLogs();
      } else {
        setNotice(`❌ ${data.error}`);
      }
    } catch {}
  };

  const handleRejectReply = async (id: string) => {
    try {
      const res = await authedFetch(`/api/whatsapp/pending-replies/${id}/reject`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const data = await res.json();
      if (data.success) {
        setNotice('❌ Răspuns propus respins.');
        fetchPending();
      }
    } catch {}
  };

  const handleScheduleMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!schedPhone.trim() || !schedText.trim() || !schedDateTime) return;
    try {
      const res = await authedFetch('/api/whatsapp/scheduled-messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          toPhone: schedPhone.trim(),
          text: schedText.trim(),
          scheduledFor: new Date(schedDateTime).toISOString(),
        }),
      });
      const data = await res.json();
      if (data.success) {
        setNotice('📅 Mesaj programat cu succes!');
        setSchedText('');
        fetchScheduled();
      } else {
        setNotice(`❌ ${data.error}`);
      }
    } catch {}
  };

  const handleCancelScheduled = async (id: string) => {
    try {
      const res = await authedFetch(`/api/whatsapp/scheduled-messages/${id}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (data.success) {
        setNotice('🚫 Mesaj programat anulat.');
        fetchScheduled();
      }
    } catch {}
  };

  const handleCreateReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!remText.trim()) return;
    try {
      const res = await authedFetch('/api/reminders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: remText.trim(), channel: remChannel }),
      });
      const data = await res.json();
      if (data.success) {
        setNotice('⏰ Memento salvat în ora României (Europe/Bucharest)!');
        setRemText('');
        fetchReminders();
      } else {
        setNotice(`❌ ${data.error || 'Format memento nerecunoscut.'}`);
      }
    } catch {}
  };

  const handleCancelReminder = async (id: string) => {
    try {
      const res = await authedFetch(`/api/reminders/${id}`, { method: 'DELETE' });
      const data = await res.json();
      if (data.success) {
        setNotice('🚫 Memento anulat.');
        fetchReminders();
      }
    } catch {}
  };

  const handleDeleteMemory = async (phone: string) => {
    try {
      const res = await authedFetch(`/api/contacts/${encodeURIComponent(phone)}/memory`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (data.success) {
        setNotice(`🧹 Memoria contactului ${phone} a fost ștearsă.`);
        fetchMemories();
      } else {
        setNotice(`❌ ${data.error || 'Necesită autentificare admin.'}`);
      }
    } catch {}
  };

  const handleTranslate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transText.trim()) return;
    setTranslating(true);
    try {
      const res = await authedFetch('/api/ai/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: transText.trim(), targetLang: transTarget }),
      });
      const data = await res.json();
      if (data.success) {
        setTransResult({
          translatedText: data.translatedText,
          detectedLanguage: data.detectedLanguage,
          modelUsed: data.modelUsed,
        });
        fetchDetailedLogs();
      } else {
        setNotice(`❌ ${data.error}`);
      }
    } catch {
      setNotice('❌ Eroare la traducere.');
    } finally {
      setTranslating(false);
    }
  };

  const actionLabel = (action: DetailedWaLogItem['action']) => {
    switch (action) {
      case 'replied': return '🟢 Răspuns trimis';
      case 'ignored': return '⏭️ Ignorat';
      case 'quiet_hours_ignored': return '🌙 Ore liniște';
      case 'antispam_blocked': return '🚫 Anti-spam';
      case 'stopped_by_vip': return '🔴 Oprit de VIP';
      case 'started_by_vip': return '🟢 Pornit de VIP';
      case 'pending_approval': return '⏳ Așteaptă aprobare';
      default: return action;
    }
  };

  return (
    <section className="bg-[#0B0E14] rounded-2xl p-5 sm:p-6 border border-white/[0.08] space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-white/[0.07]">
        <div>
          <h3 className="font-display text-base sm:text-lg font-semibold text-white">
            💬 Mesaje Deștepte, Aprobare Non-VIP &amp; Jurnal Căutabil
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Transcriere mesaje vocale, analiză imagini, memorie contacte, aprobare cu 1 tap, mesaje programate și traduceri.
          </p>
        </div>

        <label className="flex items-center gap-2 text-xs text-slate-200 bg-[#05070B] px-3 py-2 rounded-xl border border-white/[0.1] cursor-pointer shrink-0">
          <input
            type="checkbox"
            checked={requireNonVipApproval}
            onChange={(e) => onToggleRequireNonVipApproval(e.target.checked)}
            className="accent-emerald-500"
          />
          <span>⏳ Cere aprobare 1-Tap pentru non-VIP</span>
        </label>
      </div>

      <div className="p-3 rounded-xl bg-[#05070B] border border-white/[0.08] text-xs text-slate-300 leading-relaxed">
        🎙️ <span className="font-semibold text-white">Excepție acceptată (mesaje vocale):</span> Un vocal privat primit ziua de la un contact non-VIP nu poate fi verificat pentru <span className="font-mono text-emerald-300">@Alexandru</span> înainte de transcriere; dacă există <span className="font-mono">GEMINI_API_KEY</span>, se transcrie doar pentru această verificare și este ignorat fără răspuns dacă nu conține mențiunea. Vocalele în grup fără mențiune în caption/etichetare rămân ignorate fără transcriere.
      </div>

      {/* Sub-tabs */}
      <div className="flex flex-wrap gap-1.5 bg-[#05070B] p-1 rounded-xl border border-white/[0.08]">
        <button
          type="button"
          onClick={() => setSubTab('logs')}
          className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
            subTab === 'logs' ? 'bg-emerald-500 text-slate-950' : 'text-slate-400 hover:text-white'
          }`}
        >
          🔎 Jurnal Complet ({detailedLogs.length})
        </button>
        <button
          type="button"
          onClick={() => { setSubTab('approvals'); fetchPending(); }}
          className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
            subTab === 'approvals' ? 'bg-amber-500 text-slate-950' : 'text-slate-400 hover:text-white'
          }`}
        >
          👍 Aprobare 1-Tap ({pendingReplies.length})
        </button>
        <button
          type="button"
          onClick={() => { setSubTab('scheduled'); fetchScheduled(); }}
          className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
            subTab === 'scheduled' ? 'bg-emerald-500 text-slate-950' : 'text-slate-400 hover:text-white'
          }`}
        >
          📅 Programate ({scheduledMsgs.filter((m) => !m.sent && !m.cancelled).length})
        </button>
        <button
          type="button"
          onClick={() => { setSubTab('reminders'); fetchReminders(); }}
          className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
            subTab === 'reminders' ? 'bg-emerald-500 text-slate-950' : 'text-slate-400 hover:text-white'
          }`}
        >
          ⏰ Mementouri ({reminders.filter((r) => !r.sent && !r.cancelled).length})
        </button>
        <button
          type="button"
          onClick={() => { setSubTab('memory'); fetchMemories(); }}
          className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
            subTab === 'memory' ? 'bg-emerald-500 text-slate-950' : 'text-slate-400 hover:text-white'
          }`}
        >
          🧠 Memorie Contacte ({memories.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('translate')}
          className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
            subTab === 'translate' ? 'bg-emerald-500 text-slate-950' : 'text-slate-400 hover:text-white'
          }`}
        >
          🌐 Traducere
        </button>
      </div>

      {notice && (
        <div className="p-2.5 bg-[#05070B] border border-emerald-500/35 rounded-xl text-xs text-emerald-200 flex justify-between items-center">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="text-slate-400 hover:text-white cursor-pointer">✕</button>
        </div>
      )}

      {/* 1. UNIFIED SEARCHABLE JOURNAL */}
      {subTab === 'logs' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            <input
              type="text"
              value={searchKeyword}
              onChange={(e) => setSearchKeyword(e.target.value)}
              placeholder="🔍 Cuvânt cheie în mesaj/răspuns..."
              className="h-9 px-3 bg-[#05070B] border border-white/[0.1] rounded-xl text-xs text-white placeholder-slate-500"
            />
            <input
              type="text"
              value={searchSender}
              onChange={(e) => setSearchSender(e.target.value)}
              placeholder="👤 Contact / număr..."
              className="h-9 px-3 bg-[#05070B] border border-white/[0.1] rounded-xl text-xs text-white placeholder-slate-500"
            />
            <input
              type="date"
              value={searchDate}
              onChange={(e) => setSearchDate(e.target.value)}
              className="h-9 px-3 bg-[#05070B] border border-white/[0.1] rounded-xl text-xs text-white"
            />
            <select
              value={searchAction}
              onChange={(e) => setSearchAction(e.target.value)}
              className="h-9 px-3 bg-[#05070B] border border-white/[0.1] rounded-xl text-xs text-white"
            >
              <option value="">Toate acțiunile</option>
              <option value="replied">🟢 Răspuns trimis</option>
              <option value="ignored">⏭️ Ignorat</option>
              <option value="quiet_hours_ignored">🌙 Ignorat ore liniște</option>
              <option value="antispam_blocked">🚫 Blocat anti-spam</option>
              <option value="pending_approval">⏳ Așteaptă aprobare</option>
              <option value="stopped_by_vip">🔴 Oprit de VIP</option>
              <option value="started_by_vip">🟢 Pornit de VIP</option>
            </select>
          </div>

          <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1 custom-scrollbar">
            {detailedLogs.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500 bg-[#05070B] rounded-xl border border-white/[0.06]">
                Nicio înregistrare găsită pentru filtrele curente.
              </div>
            ) : (
              detailedLogs.map((log) => (
                <div key={log.id} className="p-3.5 rounded-xl bg-[#05070B] border border-white/[0.07] space-y-1.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-white">{log.senderName}</span>
                      <span className="font-mono text-[11px] text-slate-400">({log.senderPhone})</span>
                      {log.isGroup && <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/[0.06] text-slate-300">Grup</span>}
                      {log.mediaType && log.mediaType !== 'text' && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300">
                          {log.mediaType === 'audio' ? '🎙️ Vocal' : '📸 Poză'}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 font-mono text-[11px]">
                      <span className="text-emerald-300">{actionLabel(log.action)}</span>
                      <span className="text-slate-500">{new Date(log.timestamp).toLocaleString('ro-RO')}</span>
                    </div>
                  </div>
                  <div className="text-slate-300">
                    <span className="text-slate-500">Primit:</span> &ldquo;{log.incomingText}&rdquo;
                  </div>
                  {log.replyText && (
                    <div className="text-emerald-300">
                      <span className="text-slate-500">Răspuns Alexia:</span> &ldquo;{log.replyText}&rdquo;
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-3 text-[10px] font-mono text-slate-400 pt-0.5">
                    {log.modelUsed && <span>🤖 AI Real: {log.modelUsed}</span>}
                    {log.durationMs ? <span>⏱️ {log.durationMs}ms</span> : null}
                    {log.reason && <span className="text-amber-300">ℹ️ {log.reason}</span>}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* 2. ONE-TAP NON-VIP APPROVAL */}
      {subTab === 'approvals' && (
        <div className="space-y-3">
          {pendingReplies.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-400 bg-[#05070B] rounded-xl border border-white/[0.06]">
              Niciun mesaj non-VIP în așteptare de aprobare. Activează opțiunea &ldquo;Cere aprobare 1-Tap pentru non-VIP&rdquo; de mai sus pentru a aproba manual răspunsurile propuse de Alexia.
            </div>
          ) : (
            pendingReplies.map((item) => (
              <div key={item.id} className="p-4 rounded-xl bg-[#05070B] border border-amber-500/30 space-y-2.5 text-xs">
                <div className="flex justify-between items-center">
                  <span className="font-semibold text-white">👤 {item.senderName} (+{item.senderPhone})</span>
                  <span className="font-mono text-[10px] text-slate-400">{item.modelUsed}</span>
                </div>
                <div className="text-slate-300 bg-[#0B0E14] p-2.5 rounded-lg">
                  <strong className="text-slate-400">Mesaj primit:</strong> {item.incomingText}
                </div>
                <div className="text-emerald-200 bg-[#0B0E14] p-2.5 rounded-lg border border-emerald-500/20">
                  <strong className="text-emerald-400">Propunere Alexia:</strong> {item.proposedReply}
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => handleApproveReply(item.id)}
                    className="h-9 px-4 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold rounded-xl cursor-pointer"
                  >
                    👍 Aprobă &amp; Trimite Acum
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRejectReply(item.id)}
                    className="h-9 px-4 bg-red-950/60 hover:bg-red-900 border border-red-500/40 text-red-200 font-semibold rounded-xl cursor-pointer"
                  >
                    ❌ Respinge
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* 3. SCHEDULED MESSAGES */}
      {subTab === 'scheduled' && (
        <div className="space-y-4">
          <form onSubmit={handleScheduleMessage} className="grid grid-cols-1 md:grid-cols-12 gap-2.5 bg-[#05070B] p-4 rounded-xl border border-white/[0.08]">
            <input
              type="text"
              value={schedPhone}
              onChange={(e) => setSchedPhone(e.target.value)}
              placeholder="📱 Telefon (ex: 40700000000)"
              className="md:col-span-3 h-9 px-3 bg-[#0B0E14] border border-white/[0.1] rounded-xl text-xs text-white font-mono"
            />
            <input
              type="datetime-local"
              value={schedDateTime}
              onChange={(e) => setSchedDateTime(e.target.value)}
              className="md:col-span-3 h-9 px-3 bg-[#0B0E14] border border-white/[0.1] rounded-xl text-xs text-white"
            />
            <input
              type="text"
              value={schedText}
              onChange={(e) => setSchedText(e.target.value)}
              placeholder="💬 Textul mesajului programat..."
              className="md:col-span-4 h-9 px-3 bg-[#0B0E14] border border-white/[0.1] rounded-xl text-xs text-white"
            />
            <button
              type="submit"
              className="md:col-span-2 h-9 px-3 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold rounded-xl text-xs cursor-pointer"
            >
              📅 Programează
            </button>
          </form>

          <div className="space-y-2">
            {scheduledMsgs.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-500 bg-[#05070B] rounded-xl">Niciun mesaj programat încă.</div>
            ) : (
              scheduledMsgs.map((m) => (
                <div key={m.id} className="p-3 rounded-xl bg-[#05070B] border border-white/[0.07] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <div className="space-y-0.5">
                    <div className="font-mono text-white">
                      Către: +{m.targetPhone || m.targetJid} · ⏰ {new Date(m.scheduledFor).toLocaleString('ro-RO')}
                    </div>
                    <div className="text-slate-300">&ldquo;{m.text}&rdquo;</div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {m.sent ? (
                      <span className="text-emerald-400 font-mono">✅ Trimis</span>
                    ) : m.cancelled ? (
                      <span className="text-slate-500 font-mono">🚫 Anulat</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleCancelScheduled(m.id)}
                        className="h-8 px-3 bg-red-950/60 hover:bg-red-900 border border-red-500/40 text-red-200 rounded-lg text-xs cursor-pointer"
                      >
                        🚫 Anulează
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* 3B. REMINDERS (EUROPE/BUCHAREST) */}
      {subTab === 'reminders' && (
        <div className="space-y-4">
          <form onSubmit={handleCreateReminder} className="grid grid-cols-1 md:grid-cols-12 gap-2.5 bg-[#05070B] p-4 rounded-xl border border-white/[0.08]">
            <select
              value={remChannel}
              onChange={(e) => setRemChannel(e.target.value as 'whatsapp' | 'telegram')}
              className="md:col-span-3 h-9 px-3 bg-[#0B0E14] border border-white/[0.1] rounded-xl text-xs text-white"
            >
              <option value="telegram">✈️ Trimite pe Telegram</option>
              <option value="whatsapp">💬 Trimite pe WhatsApp</option>
            </select>
            <input
              type="text"
              value={remText}
              onChange={(e) => setRemText(e.target.value)}
              placeholder='Ex: "amintește-mi peste 20 minute să sun la client"'
              className="md:col-span-7 h-9 px-3 bg-[#0B0E14] border border-white/[0.1] rounded-xl text-xs text-white"
            />
            <button
              type="submit"
              className="md:col-span-2 h-9 px-3 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold rounded-xl text-xs cursor-pointer"
            >
              ⏰ Adaugă
            </button>
          </form>

          <div className="space-y-2">
            {reminders.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-500 bg-[#05070B] rounded-xl">Niciun memento creat încă.</div>
            ) : (
              reminders.map((r) => (
                <div key={r.id} className="p-3 rounded-xl bg-[#05070B] border border-white/[0.07] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <div className="space-y-0.5">
                    <div className="font-mono text-white">
                      {r.channel === 'telegram' ? '✈️ Telegram' : '💬 WhatsApp'} · ⏰{' '}
                      {new Date(r.remindAt).toLocaleString('ro-RO', { timeZone: 'Europe/Bucharest' })}
                    </div>
                    <div className="text-slate-300">{r.taskText}</div>
                  </div>
                  <div className="shrink-0">
                    {r.sent ? (
                      <span className="text-emerald-400 font-mono">✅ Trimis</span>
                    ) : r.cancelled ? (
                      <span className="text-slate-500 font-mono">🚫 Anulat</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleCancelReminder(r.id)}
                        className="h-8 px-3 bg-red-950/60 hover:bg-red-900 border border-red-500/40 text-red-200 rounded-lg text-xs cursor-pointer"
                      >
                        🚫 Anulează
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* 4. CONTACT MEMORY (ISOLATED PER CONTACT) */}
      {subTab === 'memory' && (
        <div className="space-y-2.5">
          {memories.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500 bg-[#05070B] rounded-xl">
              Memoria contactelor se completează automat pe măsură ce primești mesaje pe WhatsApp.
            </div>
          ) : (
            memories.map((mem) => (
              <div key={mem.contactRef || mem.phone} className="p-3.5 rounded-xl bg-[#05070B] border border-white/[0.07] flex flex-col sm:flex-row sm:items-start justify-between gap-3 text-xs">
                <div className="space-y-1.5 min-w-0 flex-1">
                  <div className="font-semibold text-white">
                    👤 {mem.name} <span className="font-mono text-slate-400">({mem.phone})</span> · {mem.interactionCount} interacțiuni
                  </div>
                  <div className="text-slate-300">
                    Ton: <span className="text-emerald-400">{mem.tone}</span> · Subiecte: <span className="text-amber-300">{(mem.keyTopics || []).join(', ') || 'generale'}</span>
                  </div>
                  {mem.summary && (
                    <div className="text-[11px] text-slate-400 bg-[#0B0E14] p-2 rounded border border-white/[0.05]">
                      📝 Rezumat compactat: {mem.summary}
                    </div>
                  )}
                  {mem.recentMessages && mem.recentMessages.length > 0 && (
                    <div className="text-[11px] font-mono text-slate-400 space-y-0.5">
                      {mem.recentMessages.slice(-4).map((rm, idx) => (
                        <div key={idx} className="truncate">
                          <span className={rm.role === 'assistant' ? 'text-emerald-400' : 'text-slate-300'}>
                            {rm.role === 'assistant' ? 'Alexia' : mem.name}:
                          </span>{' '}
                          {rm.text}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => handleDeleteMemory(mem.contactRef || mem.phone)}
                  className="h-8 px-3 bg-red-950/60 hover:bg-red-900 border border-red-500/40 text-red-200 rounded-lg text-xs cursor-pointer shrink-0"
                >
                  🧹 Șterge Memoria (Admin)
                </button>
              </div>
            ))
          )}
        </div>
      )}

      {/* 5. ON-DEMAND TRANSLATION */}
      {subTab === 'translate' && (
        <form onSubmit={handleTranslate} className="bg-[#05070B] p-4 rounded-xl border border-white/[0.08] space-y-3">
          <div className="flex flex-col sm:flex-row gap-2.5">
            <select
              value={transTarget}
              onChange={(e) => setTransTarget(e.target.value)}
              className="h-9 px-3 bg-[#0B0E14] border border-white/[0.1] rounded-xl text-xs text-white"
            >
              <option value="ro">➡️ Tradu în Română</option>
              <option value="en">➡️ Tradu în Engleză</option>
              <option value="fr">➡️ Tradu în Franceză</option>
              <option value="es">➡️ Tradu în Spaniolă</option>
              <option value="de">➡️ Tradu în Germană</option>
              <option value="it">➡️ Tradu în Italiană</option>
            </select>
            <input
              type="text"
              value={transText}
              onChange={(e) => setTransText(e.target.value)}
              placeholder="Scrie sau lipește textul de tradus..."
              className="flex-1 h-9 px-3 bg-[#0B0E14] border border-white/[0.1] rounded-xl text-xs text-white"
            />
            <button
              type="submit"
              disabled={translating || !transText.trim()}
              className="h-9 px-4 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold rounded-xl text-xs cursor-pointer"
            >
              {translating ? 'Traduc...' : '🌐 Tradu'}
            </button>
          </div>
          {transResult && (
            <div className="p-3 bg-[#0B0E14] rounded-xl border border-emerald-500/30 space-y-1 text-xs">
              <div className="flex justify-between font-mono text-[10px] text-emerald-400">
                <span>Limbă detectată: {transResult.detectedLanguage}</span>
                <span>Motor: {transResult.modelUsed}</span>
              </div>
              <p className="text-slate-100">{transResult.translatedText}</p>
            </div>
          )}
        </form>
      )}
    </section>
  );
}
