import React, { useEffect, useState } from 'react';
import { authedFetch } from '../lib/authedFetch.ts';

interface TelegramCommandDoc {
  command: string;
  description: string;
  ownerOnly: boolean;
}

interface TelegramStatusData {
  configured: boolean;
  state: 'unconfigured' | 'connected' | 'stopped' | 'error';
  statusLabel: string;
  botUsername: string | null;
  enabledByAdmin: boolean;
  ownerLinked: boolean;
  ownerChatIdMasked: string | null;
  ownerSource: 'env' | 'db' | 'none';
  lastError: string | null;
  lastAdminActionAtRo?: string | null;
  stats?: {
    pendingUpdatesCount: number;
    lastCheckAt: string | null;
    lastCheckAtRo: string | null;
    authorizedUsersCount: number;
    groupsSeenCount: number;
  };
  lastMessage: {
    timestamp: string;
    senderName: string;
    incomingText: string;
    replyText?: string;
    action: string;
  } | null;
  commands: TelegramCommandDoc[];
  totalLogs: number;
}

interface TelegramLogEntry {
  id: string;
  timestamp: string;
  chatId: string;
  senderName: string;
  username?: string;
  isOwner: boolean;
  direction: 'in' | 'out' | 'alert' | 'callback';
  action: 'chat_reply' | 'command' | 'command_denied' | 'alert' | 'approval' | 'rollback' | 'error';
  incomingText: string;
  replyText?: string;
  modelUsed?: string;
  durationMs?: number;
  reason?: string;
}

export function TelegramPanel() {
  const [tgStatus, setTgStatus] = useState<TelegramStatusData | null>(null);
  const [logs, setLogs] = useState<TelegramLogEntry[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [actionFilter, setActionFilter] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [ownerChatIdInput, setOwnerChatIdInput] = useState('');
  const [loadingToggle, setLoadingToggle] = useState(false);
  const [savingOwner, setSavingOwner] = useState(false);
  const [pairingCodeInfo, setPairingCodeInfo] = useState<{ code: string; expiresAt: string } | null>(null);
  const [generatingPairing, setGeneratingPairing] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);

  const fetchTelegramData = async () => {
    try {
      const params = new URLSearchParams();
      if (searchQuery.trim()) params.set('search', searchQuery.trim());
      if (actionFilter) params.set('action', actionFilter);
      if (dateFilter) params.set('date', dateFilter);

      const [statusRes, logsRes] = await Promise.all([
        authedFetch('/api/telegram/status'),
        authedFetch(`/api/telegram/logs?${params.toString()}`),
      ]);

      if (statusRes.ok) {
        const sData = await statusRes.json();
        if (sData?.telegram) setTgStatus(sData.telegram);
      }
      if (logsRes.ok) {
        const lData = await logsRes.json();
        if (Array.isArray(lData?.logs)) setLogs(lData.logs);
      }
    } catch {}
  };

  useEffect(() => {
    fetchTelegramData();
    const timer = setInterval(fetchTelegramData, 6000);
    return () => clearInterval(timer);
  }, [searchQuery, actionFilter, dateFilter]);

  const handleToggleTelegram = async () => {
    if (!tgStatus || loadingToggle) return;
    setLoadingToggle(true);
    setNotice(null);
    try {
      const res = await authedFetch('/api/telegram/toggle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: !tgStatus.enabledByAdmin }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Nu s-a putut comuta starea Telegram.');
      }
      setTgStatus(data.telegram);
      setNotice({
        type: 'success',
        text: data.telegram.enabledByAdmin ? 'Telegram pornit de administrator.' : 'Telegram oprit din dashboard.',
      });
      fetchTelegramData();
    } catch (e: any) {
      setNotice({ type: 'error', text: e?.message || 'Eroare la comutare Telegram.' });
    } finally {
      setLoadingToggle(false);
    }
  };

  const handleSaveOwnerChatId = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingOwner) return;
    setSavingOwner(true);
    setNotice(null);
    try {
      const res = await authedFetch('/api/telegram/set-owner', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chatId: ownerChatIdInput.trim() || null }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Nu s-a putut salva Chat ID proprietar.');
      }
      setTgStatus(data.telegram);
      setOwnerChatIdInput('');
      setNotice({
        type: 'success',
        text: data.telegram.ownerLinked ? 'Chat ID proprietar actualizat.' : 'Chat ID proprietar resetat.',
      });
      fetchTelegramData();
    } catch (e: any) {
      setNotice({ type: 'error', text: e?.message || 'Eroare la salvarea Chat ID.' });
    } finally {
      setSavingOwner(false);
    }
  };

  const handleGeneratePairingCode = async () => {
    if (generatingPairing) return;
    setGeneratingPairing(true);
    setNotice(null);
    try {
      const res = await authedFetch('/api/telegram/pairing-code', { method: 'POST' });
      const data = await res.json();
      if (!res.ok || !data.success || !data.code) {
        throw new Error(data.error || 'Nu s-a putut genera codul de asociere.');
      }
      setPairingCodeInfo({ code: data.code, expiresAt: data.expiresAt });
      setNotice({
        type: 'info',
        text: `Trimite botului pe Telegram: /start ${data.code} (valabil 10 minute).`,
      });
    } catch (e: any) {
      setNotice({ type: 'error', text: e?.message || 'Eroare generare cod Telegram.' });
    } finally {
      setGeneratingPairing(false);
    }
  };

  const stateBadgeClass =
    tgStatus?.state === 'connected'
      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
      : tgStatus?.state === 'stopped'
      ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
      : tgStatus?.state === 'error'
      ? 'bg-red-950/60 border-red-500/40 text-red-300'
      : 'bg-[#05070B] border-white/[0.12] text-slate-300';

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* 1. HEADER & STATUS OVERVIEW */}
      <section className="bg-[#0B0E14] border border-white/[0.08] rounded-2xl p-5 sm:p-7 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-white/[0.07]">
          <div className="flex items-start sm:items-center gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-[#05070B] border border-white/[0.12] flex items-center justify-center text-2xl shrink-0">
              ✈️
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-white flex flex-wrap items-center gap-2.5">
                <span>Bot Telegram Alexia</span>
                <span className={`px-2.5 py-0.5 rounded-lg border text-xs font-mono ${stateBadgeClass}`}>
                  {tgStatus ? tgStatus.statusLabel : 'Se verifică...'}
                </span>
              </h2>
              <p className="text-xs text-slate-400 mt-1">
                Tokenul se citește exclusiv din secretul/variabila de mediu <code className="text-slate-300">TELEGRAM_BOT_TOKEN</code> și nu este salvat sau afișat niciodată în cod ori dashboard.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleToggleTelegram}
              disabled={loadingToggle || !tgStatus?.configured}
              className={`h-9 px-4 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-50 ${
                tgStatus?.enabledByAdmin
                  ? 'bg-red-950/70 hover:bg-red-900 border border-red-500/40 text-red-200'
                  : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
              }`}
            >
              {tgStatus?.enabledByAdmin ? '🛑 Oprește Telegram (Admin)' : '🟢 Pornește Telegram (Admin)'}
            </button>
            <button
              type="button"
              onClick={fetchTelegramData}
              className="h-9 px-3 rounded-xl bg-[#05070B] hover:bg-white/[0.06] border border-white/[0.1] text-xs text-slate-200 cursor-pointer"
            >
              🔄 Actualizează
            </button>
          </div>
        </div>

        {notice && (
          <div
            className={`px-4 py-2.5 rounded-xl border text-xs ${
              notice.type === 'success'
                ? 'bg-[#0B1612] border-emerald-500/40 text-emerald-200'
                : 'bg-[#190B0E] border-red-500/40 text-red-200'
            }`}
          >
            {notice.type === 'success' ? '✅ ' : '❌ '}
            {notice.text}
          </div>
        )}

        {tgStatus && !tgStatus.configured && (
          <div className="p-4 rounded-xl bg-[#05070B] border border-amber-500/35 text-xs text-amber-200 space-y-1.5">
            <div className="font-semibold">ℹ️ Telegram neconfigurat</div>
            <p className="text-slate-300 leading-relaxed">
              Variabila <code className="text-amber-300">TELEGRAM_BOT_TOKEN</code> lipsește din mediul curent. Modulul Telegram stă oprit cinstit și nu consumă resurse. Adaugă tokenul în panoul <strong>Secrets</strong> (Google AI Studio) sau în <code>.env</code> și repornește serverul.
            </p>
          </div>
        )}

        {tgStatus?.state === 'error' && tgStatus?.lastError && (
          <div className="p-3.5 rounded-xl bg-[#190B0E] border border-red-500/40 text-xs text-red-200">
            🔴 Eroare Telegram API: {tgStatus.lastError}
          </div>
        )}

        {/* Telegram Live Counters */}
        {tgStatus?.stats && (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="p-3 rounded-xl bg-[#05070B] border border-white/[0.08]">
              <div className="text-[10px] font-mono text-slate-400">Pending updates</div>
              <div className="text-sm font-mono font-semibold text-white mt-0.5 tabular-nums">
                {tgStatus.stats.pendingUpdatesCount}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-[#05070B] border border-white/[0.08]">
              <div className="text-[10px] font-mono text-slate-400">Ultima verificare</div>
              <div className="text-sm font-mono font-semibold text-emerald-300 mt-0.5 tabular-nums">
                {tgStatus.stats.lastCheckAtRo || '—'}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-[#05070B] border border-white/[0.08]">
              <div className="text-[10px] font-mono text-slate-400">Autorizați</div>
              <div className="text-sm font-mono font-semibold text-white mt-0.5 tabular-nums">
                {tgStatus.stats.authorizedUsersCount}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-[#05070B] border border-white/[0.08]">
              <div className="text-[10px] font-mono text-slate-400">Grupuri văzute</div>
              <div className="text-sm font-mono font-semibold text-slate-200 mt-0.5 tabular-nums">
                {tgStatus.stats.groupsSeenCount}
              </div>
            </div>
          </div>
        )}

        {/* Quick Telemetry Grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
          <div className="p-4 rounded-xl bg-[#05070B] border border-white/[0.08] space-y-1.5">
            <div className="text-[11px] font-mono text-slate-400">👤 Cont Proprietar (Control &amp; Alerte)</div>
            <div className="text-sm font-semibold text-white">
              {tgStatus?.ownerLinked ? `🔒 Asociat (${tgStatus.ownerChatIdMasked})` : '🔓 Neasociat încă'}
            </div>
            <div className="text-[11px] text-slate-400">
              {tgStatus?.ownerLinked
                ? `Sursă: ${tgStatus.ownerSource === 'env' ? 'TELEGRAM_OWNER_CHAT_ID (.env)' : 'Bază de date (asociat cu cod)'}`
                : 'Generează un cod unic și trimite /start COD din Telegram, sau setează Chat ID.'}
            </div>
            {!tgStatus?.ownerLinked && (
              <div className="pt-1 space-y-1.5">
                <button
                  type="button"
                  onClick={handleGeneratePairingCode}
                  disabled={generatingPairing}
                  className="h-7 px-2.5 bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 rounded-lg text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                >
                  {generatingPairing ? '⏳ Se generează...' : '🎟️ Generează cod asociere'}
                </button>
                {pairingCodeInfo && (
                  <div className="text-[11px] font-mono text-emerald-300 bg-[#0B0E14] px-2 py-1 rounded border border-emerald-500/30">
                    /start {pairingCodeInfo.code} (expiră la {new Date(pairingCodeInfo.expiresAt).toLocaleTimeString('ro-RO')})
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="p-4 rounded-xl bg-[#05070B] border border-white/[0.08] space-y-1.5">
            <div className="text-[11px] font-mono text-slate-400">💬 Ultimul Mesaj Telegram</div>
            {tgStatus?.lastMessage ? (
              <>
                <div className="text-xs font-semibold text-emerald-300 truncate">
                  {tgStatus.lastMessage.senderName} · {new Date(tgStatus.lastMessage.timestamp).toLocaleTimeString('ro-RO')}
                </div>
                <div className="text-xs text-slate-300 line-clamp-2">{tgStatus.lastMessage.incomingText}</div>
              </>
            ) : (
              <div className="text-xs text-slate-500">Niciun mesaj primit încă.</div>
            )}
          </div>

          <div className="p-4 rounded-xl bg-[#05070B] border border-white/[0.08] space-y-2">
            <div className="text-[11px] font-mono text-slate-400">🔑 Chat ID Proprietar (Admin)</div>
            <form onSubmit={handleSaveOwnerChatId} className="flex items-center gap-2">
              <input
                type="text"
                value={ownerChatIdInput}
                onChange={(e) => setOwnerChatIdInput(e.target.value)}
                placeholder="ex: 123456789 (gol = reset)"
                className="flex-1 min-w-0 h-8 px-2.5 bg-[#0B0E14] border border-white/[0.1] rounded-lg text-xs font-mono text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500/60"
              />
              <button
                type="submit"
                disabled={savingOwner}
                className="h-8 px-3 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold text-xs rounded-lg cursor-pointer shrink-0"
              >
                {savingOwner ? '...' : 'Salvează'}
              </button>
            </form>
          </div>
        </div>
      </section>

      {/* 2. AVAILABLE COMMANDS & ALERTS INFO */}
      <section className="bg-[#0B0E14] border border-white/[0.08] rounded-2xl p-5 sm:p-7 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/[0.07]">
          <h3 className="font-display text-base font-semibold text-white">📜 Comenzi Telegram &amp; Reguli de Securitate</h3>
          <span className="font-mono text-[11px] text-slate-400">1 apel AI / răspuns · Aprobări cod cu butoane inline</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {(tgStatus?.commands || []).map((cmd) => (
            <div
              key={cmd.command}
              className="p-3.5 rounded-xl bg-[#05070B] border border-white/[0.07] flex items-center justify-between gap-3"
            >
              <div>
                <div className="font-mono text-xs font-bold text-emerald-400">{cmd.command}</div>
                <div className="text-xs text-slate-300 mt-0.5">{cmd.description}</div>
              </div>
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-mono shrink-0 ${
                  cmd.ownerOnly
                    ? 'bg-amber-500/15 border border-amber-500/35 text-amber-300'
                    : 'bg-white/[0.06] text-slate-300'
                }`}
              >
                {cmd.ownerOnly ? '🔒 Doar Proprietar' : '🌐 Public'}
              </span>
            </div>
          ))}
        </div>

        <div className="p-3.5 rounded-xl bg-[#05070B] border border-white/[0.07] text-xs text-slate-300 leading-relaxed">
          🚨 <strong>Alerte automate pe Telegram către proprietar:</strong> QR WhatsApp necesar, WhatsApp deconectat, bază de date jos, cotă AI epuizată, ciclu zilnic terminat cu verdictul Remy (+ butoane <code className="text-emerald-300">👍 Aprob</code> / <code className="text-red-300">👎 Resping</code> pentru modificările de cod Nivel 2–3 și notificare de rollback automat).
        </div>
      </section>

      {/* 3. SEPARATE SEARCHABLE TELEGRAM JOURNAL */}
      <section className="bg-[#0B0E14] border border-white/[0.08] rounded-2xl p-5 sm:p-7 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-4 border-b border-white/[0.07]">
          <div>
            <h3 className="font-display text-base font-semibold text-white">📒 Jurnal Telegram Separat ({logs.length})</h3>
            <p className="text-xs text-slate-400">Căutabil după cuvânt, contact, zi sau acțiune (fără secrete).</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="🔍 Caută text sau contact..."
              className="h-9 px-3 bg-[#05070B] border border-white/[0.1] rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500/60"
            />
            <select
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              className="h-9 px-3 bg-[#05070B] border border-white/[0.1] rounded-xl text-xs text-slate-200 focus:outline-none focus:border-emerald-500/60"
            >
              <option value="">Toate acțiunile</option>
              <option value="chat_reply">💬 Răspuns Chat</option>
              <option value="command">⌨️ Comandă</option>
              <option value="command_denied">🚫 Comandă Refuzată</option>
              <option value="alert">🚨 Alertă</option>
              <option value="approval">👍 Aprobare / Respingere</option>
              <option value="rollback">🔄 Rollback</option>
              <option value="error">🔴 Eroare</option>
            </select>
            <input
              type="date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              className="h-9 px-3 bg-[#05070B] border border-white/[0.1] rounded-xl text-xs font-mono text-slate-200 focus:outline-none focus:border-emerald-500/60"
            />
          </div>
        </div>

        {logs.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-400 space-y-1.5">
            <div className="text-2xl">✈️</div>
            <div className="font-semibold text-white">Niciun eveniment Telegram înregistrat</div>
            <div className="text-[11px] text-slate-500">
              Mesajele, comenzile, alertele și aprobările cu butoane vor apărea aici automat.
            </div>
          </div>
        ) : (
          <div className="divide-y divide-white/[0.06] max-h-[520px] overflow-y-auto pr-1 custom-scrollbar">
            {logs.map((item) => (
              <div key={item.id} className="py-3.5 space-y-1.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-white">
                      {item.isOwner ? '👑 ' : '👤 '}
                      {item.senderName}
                      {item.username ? ` (@${item.username})` : ''}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-[#05070B] border border-white/[0.08] font-mono text-[10px] text-emerald-300">
                      {item.action}
                    </span>
                    {item.modelUsed && (
                      <span className="font-mono text-[10px] text-slate-400">· {item.modelUsed}</span>
                    )}
                    {typeof item.durationMs === 'number' && item.durationMs > 0 && (
                      <span className="font-mono text-[10px] text-slate-500">· {item.durationMs}ms</span>
                    )}
                  </div>
                  <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                    {new Date(item.timestamp).toLocaleString('ro-RO')}
                  </span>
                </div>

                <div className="text-slate-300">
                  <span className="text-slate-500">Primit/Eveniment: </span>
                  {item.incomingText}
                </div>
                {item.replyText && (
                  <div className="text-emerald-200 bg-[#05070B] p-2.5 rounded-lg border border-white/[0.06] whitespace-pre-wrap">
                    {item.replyText}
                  </div>
                )}
                {item.reason && (
                  <div className="text-[11px] text-amber-300">ℹ️ {item.reason}</div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
