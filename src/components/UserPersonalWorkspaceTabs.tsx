import React, { useEffect, useState, useCallback } from 'react';
import { QrCode, Sparkles, Music, RefreshCw, Unplug, Trash2, Send, ExternalLink, Heart } from 'lucide-react';
import { authedFetch } from '../lib/authedFetch.ts';

interface UserWaStatus {
  status: 'disconnected' | 'connecting' | 'connected' | 'reconnecting';
  statusLabel: string;
  isConnected: boolean;
  isRegistered: boolean;
  qrCodeUrl: string | null;
  pairingCode: string | null;
  userPhone: string | null;
  userName: string | null;
  connectedAt: string | null;
  lastError: string | null;
  autoReplyEnabled?: boolean;
  autoRepliesSent?: number;
  checkedAtRo: string;
}

interface MusicItem {
  id: string;
  title: string;
  artist: string;
  officialUrl: string;
  musicUrl?: string;
  verified?: boolean;
}

interface MusicSearchView {
  found: boolean;
  verified?: boolean;
  title: string;
  artist: string;
  officialUrl: string;
  musicUrl: string;
  message: string;
}

interface AiChatMessage {
  role: 'user' | 'assistant';
  text: string;
  modelUsed?: string;
}

interface Props {
  isEn: boolean;
  onQuotaUpdated: () => Promise<void> | void;
}

export function UserPersonalWorkspaceTabs({ isEn, onQuotaUpdated }: Props) {
  const [tab, setTab] = useState<'whatsapp' | 'classroom' | 'music'>('whatsapp');

  // Isolated per-user WhatsApp state
  const [waStatus, setWaStatus] = useState<UserWaStatus | null>(null);
  const [waPairingPhone, setWaPairingPhone] = useState('');
  const [waBusy, setWaBusy] = useState(false);
  const [waNotice, setWaNotice] = useState<string | null>(null);

  // Personal AI Classroom state
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiMessages, setAiMessages] = useState<AiChatMessage[]>([]);
  const [aiError, setAiError] = useState<string | null>(null);

  // Personal Music state
  const [musicQuery, setMusicQuery] = useState('');
  const [musicBusy, setMusicBusy] = useState(false);
  const [musicResult, setMusicResult] = useState<MusicSearchView | null>(null);
  const [favorites, setFavorites] = useState<MusicItem[]>([]);
  const [musicNotice, setMusicNotice] = useState<string | null>(null);

  const loadWaStatus = useCallback(async () => {
    try {
      const res = await authedFetch('/api/user/whatsapp/status');
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        setWaStatus(data.whatsapp || null);
      }
    } catch {}
  }, []);

  const loadFavorites = useCallback(async () => {
    try {
      const res = await authedFetch('/api/user/music/favorites');
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success && Array.isArray(data.favorites)) {
        setFavorites(data.favorites);
      }
    } catch {}
  }, []);

  useEffect(() => {
    loadWaStatus();
    loadFavorites();
  }, [loadWaStatus, loadFavorites]);

  const handleWaConnect = async (usePairing: boolean) => {
    setWaBusy(true);
    setWaNotice(null);
    try {
      const res = await authedFetch('/api/user/whatsapp/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(usePairing ? { pairingPhone: waPairingPhone.trim() } : {}),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        setWaStatus(data.whatsapp || null);
        setWaNotice(
          isEn
            ? 'Your isolated WhatsApp session is ready. Scan the QR or enter the pairing code.'
            : 'Sesiunea ta izolată WhatsApp este pregătită. Scanează codul QR sau introdu codul de asociere.'
        );
      } else {
        setWaNotice(data?.error || (isEn ? 'Could not start WhatsApp session.' : 'Nu s-a putut porni sesiunea WhatsApp.'));
      }
    } finally {
      setWaBusy(false);
    }
  };

  const handleWaDisconnect = async () => {
    setWaBusy(true);
    setWaNotice(null);
    try {
      const res = await authedFetch('/api/user/whatsapp/disconnect', { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        setWaStatus(data.whatsapp || null);
        setWaNotice(isEn ? 'Your WhatsApp session was disconnected.' : 'Sesiunea ta WhatsApp a fost deconectată.');
      }
    } finally {
      setWaBusy(false);
    }
  };

  const handleToggleAutoReply = async (next: boolean) => {
    setWaBusy(true);
    setWaNotice(null);
    try {
      const res = await authedFetch('/api/user/whatsapp/auto-reply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: next }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        setWaStatus(data.whatsapp || null);
        setWaNotice(
          next
            ? isEn ? 'Auto-reply enabled (private chats only, uses your quota).' : 'Răspunsul automat a fost pornit (doar privat, pe cota ta).'
            : isEn ? 'Auto-reply paused.' : 'Răspunsul automat a fost oprit.'
        );
      }
    } finally {
      setWaBusy(false);
    }
  };

  const handleAiSend = async () => {
    const clean = aiPrompt.trim();
    if (!clean || aiBusy) return;
    setAiBusy(true);
    setAiError(null);
    setAiMessages((prev) => [...prev.slice(-19), { role: 'user', text: clean }]);
    setAiPrompt('');
    try {
      const res = await authedFetch('/api/user/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: clean }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        setAiMessages((prev) => [
          ...prev.slice(-19),
          { role: 'assistant', text: data.reply || '', modelUsed: data.modelUsed },
        ]);
      } else {
        setAiError(data?.error || (isEn ? 'AI request failed.' : 'Cererea AI nu a reușit.'));
      }
      await onQuotaUpdated();
    } catch {
      setAiError(isEn ? 'Network error.' : 'Eroare de rețea.');
    } finally {
      setAiBusy(false);
    }
  };

  const handleMusicSearch = async () => {
    const q = musicQuery.trim();
    if (!q || musicBusy) return;
    setMusicBusy(true);
    setMusicNotice(null);
    try {
      const res = await authedFetch(`/api/user/music/search?q=${encodeURIComponent(q)}`);
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        setMusicResult(data.result || null);
      } else {
        setMusicNotice(data?.error || (isEn ? 'Music search failed.' : 'Căutarea muzicală a eșuat.'));
      }
    } finally {
      setMusicBusy(false);
    }
  };

  const handleAddFavorite = async (item: MusicSearchView) => {
    if (!item.found || !item.officialUrl) return;
    setMusicBusy(true);
    setMusicNotice(null);
    try {
      const res = await authedFetch('/api/user/music/favorites', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: item.title, artist: item.artist, url: item.officialUrl }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        setFavorites(Array.isArray(data.favorites) ? data.favorites : favorites);
        setMusicNotice(data.message || (isEn ? 'Added to favorites.' : 'Adăugat la favorite.'));
      } else {
        setMusicNotice(data?.error || data?.message || (isEn ? 'Could not save favorite.' : 'Nu s-a putut salva favorita.'));
      }
    } finally {
      setMusicBusy(false);
    }
  };

  const handleRemoveFavorite = async (id: string) => {
    setMusicBusy(true);
    try {
      const res = await authedFetch(`/api/user/music/favorites/${encodeURIComponent(id)}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success && Array.isArray(data.favorites)) {
        setFavorites(data.favorites);
      }
    } finally {
      setMusicBusy(false);
    }
  };

  const tabs: Array<{ id: 'whatsapp' | 'classroom' | 'music'; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'whatsapp', label: isEn ? 'My WhatsApp' : 'WhatsApp-ul meu', icon: QrCode },
    { id: 'classroom', label: isEn ? 'AI Classroom' : 'Clasa AI', icon: Sparkles },
    { id: 'music', label: isEn ? 'Music' : 'Muzică', icon: Music },
  ];

  return (
    <div className="rounded-xl bg-white/[0.03] border border-white/[0.08] overflow-hidden">
      <div className="flex flex-wrap border-b border-white/[0.08] bg-[#070B11]">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3.5 py-2.5 text-xs font-medium flex items-center gap-1.5 border-b-2 cursor-pointer transition-colors ${
                active
                  ? 'border-emerald-400 text-white bg-white/[0.04]'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="w-3.5 h-3.5 text-emerald-400" />
              {t.label}
            </button>
          );
        })}
      </div>

      <div className="p-4 space-y-3 text-xs">
        {tab === 'whatsapp' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-semibold text-white">
                  {isEn ? 'Your isolated WhatsApp session' : 'Sesiunea ta izolată WhatsApp'}
                </div>
                <div className="text-[11px] text-slate-400">
                  {waStatus ? `${waStatus.statusLabel} · ${waStatus.checkedAtRo}` : isEn ? 'Loading...' : 'Se încarcă...'}
                </div>
              </div>
              <button
                type="button"
                disabled={waBusy}
                onClick={loadWaStatus}
                className="h-7 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-slate-200 flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className="w-3 h-3" />
                {isEn ? 'Refresh' : 'Verifică'}
              </button>
            </div>

            {waNotice && (
              <div className="p-2.5 rounded-lg bg-emerald-950/30 border border-emerald-500/30 text-emerald-200 text-[11px]">
                {waNotice}
              </div>
            )}
            {waStatus?.lastError && (
              <div className="p-2.5 rounded-lg bg-amber-950/30 border border-amber-500/30 text-amber-200 text-[11px]">
                {waStatus.lastError}
              </div>
            )}

            <label className="inline-flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                disabled={waBusy}
                checked={waStatus?.autoReplyEnabled !== false}
                onChange={(e) => handleToggleAutoReply(e.target.checked)}
              />
              <span>
                {isEn
                  ? `Private auto-reply (uses your daily quota · sent: ${waStatus?.autoRepliesSent ?? 0})`
                  : `Răspuns automat privat (folosește cota ta · trimise: ${waStatus?.autoRepliesSent ?? 0})`}
              </span>
            </label>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={waBusy}
                onClick={() => handleWaConnect(false)}
                className="h-8 px-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold cursor-pointer disabled:opacity-50"
              >
                {isEn ? 'Generate my QR' : 'Generează QR propriu'}
              </button>
              <input
                value={waPairingPhone}
                onChange={(e) => setWaPairingPhone(e.target.value)}
                placeholder={isEn ? 'Or phone (ex: 407...)' : 'Sau telefon (ex: 407...)'}
                className="h-8 px-2.5 rounded-lg bg-[#0B0E14] border border-white/[0.12] text-white w-44"
              />
              <button
                type="button"
                disabled={waBusy || waPairingPhone.replace(/\D+/g, '').length < 8}
                onClick={() => handleWaConnect(true)}
                className="h-8 px-3 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.12] text-slate-100 cursor-pointer disabled:opacity-50"
              >
                {isEn ? 'Pairing code' : 'Cod asociere'}
              </button>
              {(waStatus?.isConnected || waStatus?.status === 'connecting' || waStatus?.qrCodeUrl) && (
                <button
                  type="button"
                  disabled={waBusy}
                  onClick={handleWaDisconnect}
                  className="h-8 px-3 rounded-lg bg-red-950/60 border border-red-500/40 text-red-200 flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <Unplug className="w-3.5 h-3.5" />
                  {isEn ? 'Disconnect' : 'Deconectează'}
                </button>
              )}
            </div>

            {waStatus?.qrCodeUrl && (
              <div className="p-3 rounded-lg bg-white inline-block">
                <img src={waStatus.qrCodeUrl} alt="WhatsApp QR personal" className="w-48 h-48" />
              </div>
            )}
            {waStatus?.pairingCode && (
              <div className="p-3 rounded-lg bg-[#0B0E14] border border-emerald-500/40 font-mono text-base text-emerald-300 tracking-widest">
                {waStatus.pairingCode}
              </div>
            )}
          </div>
        )}

        {tab === 'classroom' && (
          <div className="space-y-3">
            <div className="text-[11px] text-slate-400">
              {isEn
                ? 'Personal AI Classroom — uses 1 unit from your daily quota. No owner secrets or Telegram access.'
                : 'Clasa AI personală — folosește 1 unitate din cota ta zilnică. Fără acces la Telegram sau secretele proprietarului.'}
            </div>
            <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
              {aiMessages.length === 0 ? (
                <div className="text-slate-500 text-[11px]">
                  {isEn ? 'Ask a question below.' : 'Scrie o întrebare mai jos.'}
                </div>
              ) : (
                aiMessages.map((m, i) => (
                  <div
                    key={i}
                    className={`p-2.5 rounded-lg border ${
                      m.role === 'user'
                        ? 'bg-emerald-950/25 border-emerald-500/25 text-emerald-100'
                        : 'bg-[#0B0E14] border-white/[0.08] text-slate-200'
                    }`}
                  >
                    <div className="whitespace-pre-wrap break-words">{m.text}</div>
                    {m.modelUsed && (
                      <div className="text-[10px] text-slate-500 mt-1 font-mono">{m.modelUsed}</div>
                    )}
                  </div>
                ))
              )}
            </div>
            {aiError && (
              <div className="p-2 rounded-lg bg-red-950/40 border border-red-500/30 text-red-200 text-[11px]">
                {aiError}
              </div>
            )}
            <div className="flex gap-2">
              <input
                value={aiPrompt}
                onChange={(e) => setAiPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleAiSend();
                }}
                placeholder={isEn ? 'Ask Alexia...' : 'Întreabă Alexia...'}
                className="flex-1 h-9 px-3 rounded-lg bg-[#0B0E14] border border-white/[0.12] text-white"
              />
              <button
                type="button"
                disabled={aiBusy || !aiPrompt.trim()}
                onClick={handleAiSend}
                className="h-9 px-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                {aiBusy ? '...' : isEn ? 'Send' : 'Trimite'}
              </button>
            </div>
          </div>
        )}

        {tab === 'music' && (
          <div className="space-y-3">
            <div className="flex gap-2">
              <input
                value={musicQuery}
                onChange={(e) => setMusicQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleMusicSearch();
                }}
                placeholder={isEn ? 'Search song or artist (YouTube official)...' : 'Caută melodie sau artist (YouTube oficial)...'}
                className="flex-1 h-9 px-3 rounded-lg bg-[#0B0E14] border border-white/[0.12] text-white"
              />
              <button
                type="button"
                disabled={musicBusy || !musicQuery.trim()}
                onClick={handleMusicSearch}
                className="h-9 px-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold cursor-pointer disabled:opacity-50"
              >
                {musicBusy ? '...' : isEn ? 'Search' : 'Caută'}
              </button>
            </div>

            {musicNotice && (
              <div className="p-2 rounded-lg bg-white/[0.04] border border-white/[0.08] text-slate-200 text-[11px]">
                {musicNotice}
              </div>
            )}

            {musicResult && (
              <div className="p-3 rounded-lg bg-[#0B0E14] border border-white/[0.08] space-y-1.5">
                {musicResult.found ? (
                  <>
                    <div className="font-semibold text-white">
                      {musicResult.artist} — {musicResult.title}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {musicResult.officialUrl && (
                        <a
                          href={musicResult.officialUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="h-7 px-2.5 rounded bg-red-600/80 hover:bg-red-600 text-white text-[11px] flex items-center gap-1"
                        >
                          <ExternalLink className="w-3 h-3" />
                          YouTube
                        </a>
                      )}
                      {musicResult.musicUrl && (
                        <a
                          href={musicResult.musicUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="h-7 px-2.5 rounded bg-white/[0.08] hover:bg-white/[0.14] text-slate-200 text-[11px] flex items-center gap-1"
                        >
                          <ExternalLink className="w-3 h-3" />
                          YT Music
                        </a>
                      )}
                      <button
                        type="button"
                        disabled={musicBusy}
                        onClick={() => handleAddFavorite(musicResult)}
                        className="h-7 px-2.5 rounded bg-emerald-500/20 border border-emerald-500/40 text-emerald-200 text-[11px] flex items-center gap-1 cursor-pointer"
                      >
                        <Heart className="w-3 h-3" />
                        {isEn ? 'Favorite' : 'Favorite'}
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="text-amber-200 text-[11px]">{musicResult.message}</div>
                )}
              </div>
            )}

            <div className="space-y-1">
              <div className="text-[11px] text-slate-400">
                {isEn ? `My favorites (${favorites.length})` : `Favoritele mele (${favorites.length})`}
              </div>
              {favorites.length === 0 ? (
                <div className="text-slate-500 text-[11px]">
                  {isEn ? 'No saved favorites yet.' : 'Nicio melodie salvată la favorite.'}
                </div>
              ) : (
                <ul className="space-y-1">
                  {favorites.slice(0, 20).map((f) => (
                    <li key={f.id} className="p-2 rounded bg-[#0B0E14] border border-white/[0.06] flex items-center justify-between gap-2">
                      <a href={f.officialUrl} target="_blank" rel="noreferrer" className="text-emerald-300 hover:underline truncate">
                        {f.artist} — {f.title}
                      </a>
                      <button
                        type="button"
                        onClick={() => handleRemoveFavorite(f.id)}
                        className="text-slate-400 hover:text-red-300 cursor-pointer shrink-0"
                        aria-label={isEn ? 'Remove favorite' : 'Șterge favorita'}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
