import React, { useState } from 'react';

export interface SocialProfileAvatar {
  id: string;
  network: 'whatsapp' | 'gravatar' | 'github' | 'unavatar' | 'telegram' | 'libravatar' | 'reddit';
  networkName: string;
  emoji: string;
  avatarUrl: string;
  sourceLabel: string;
  identifier: string;
  profileUrl: string | null;
  displayName: string | null;
  bio?: string | null;
  verified: boolean;
  resolution?: string;
}

interface SocialAvatarLookupProps {
  authedFetch: (url: string, init?: RequestInit) => Promise<Response>;
  onSelectAvatar?: (url: string) => void;
  defaultEmail?: string;
  defaultPhone?: string;
  isWhatsAppConnected?: boolean;
}

export const SocialAvatarLookup: React.FC<SocialAvatarLookupProps> = ({
  authedFetch,
  onSelectAvatar,
  defaultEmail = '',
  defaultPhone = '40751391684',
  isWhatsAppConnected = false,
}) => {
  const [email, setEmail] = useState<string>(defaultEmail || 'savinalexandru2002@gmail.com');
  const [phone, setPhone] = useState<string>(defaultPhone || '40751391684');
  const [username, setUsername] = useState<string>('savinalexandru2002-prog');
  const [loading, setLoading] = useState<boolean>(false);
  const [applyingAvatarId, setApplyingAvatarId] = useState<string | null>(null);
  const [profiles, setProfiles] = useState<SocialProfileAvatar[]>([]);
  const [hasSearched, setHasSearched] = useState<boolean>(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);

  const showNotice = (type: 'success' | 'error' | 'info', text: string) => {
    setNotice({ type, text });
    setTimeout(() => {
      setNotice((prev) => (prev?.text === text ? null : prev));
    }, 5000);
  };

  const handleSearch = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!email.trim() && !phone.trim() && !username.trim()) {
      showNotice('error', 'Introdu cel puțin o adresă de email sau un număr de telefon.');
      return;
    }

    setLoading(true);
    setHasSearched(true);
    try {
      const res = await authedFetch('/api/social-avatar/lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim() || undefined,
          phone: phone.trim() || undefined,
          username: username.trim() || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Căutarea a eșuat.');
      }

      setProfiles(data.profiles || []);
      if (data.profiles && data.profiles.length > 0) {
        showNotice('success', `Am găsit ${data.profiles.length} imagini de profil pe rețelele sociale!`);
      } else {
        showNotice('info', 'Nu s-au găsit imagini publice pentru aceste date. Încearcă un alt email sau handle.');
      }
    } catch (err: any) {
      showNotice('error', err?.message || 'Eroare la căutarea imaginilor de profil.');
      setProfiles([]);
    } finally {
      setLoading(false);
    }
  };

  const handleApplyToWhatsApp = async (profile: SocialProfileAvatar) => {
    setApplyingAvatarId(profile.id);
    try {
      const res = await authedFetch('/api/social-avatar/apply-to-whatsapp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          avatarUrl: profile.avatarUrl,
          sourceLabel: profile.networkName,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Nu s-a putut aplica avatarul pe WhatsApp.');
      }

      showNotice('success', `✅ Avatarul de pe ${profile.networkName} a fost aplicat cu succes pe WhatsApp!`);
      if (onSelectAvatar) {
        onSelectAvatar(profile.avatarUrl);
      }
    } catch (err: any) {
      showNotice('error', err?.message || 'Eroare la actualizarea avatarului pe WhatsApp.');
    } finally {
      setApplyingAvatarId(null);
    }
  };

  const copyUrl = (url: string) => {
    navigator.clipboard.writeText(url);
    showNotice('info', 'Linkul imaginii a fost copiat în clipboard!');
  };

  return (
    <div className="space-y-6">
      {/* Notice Banner */}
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

      {/* Header and Search Form */}
      <div className="bg-[#0B0E14] border border-white/[0.08] rounded-2xl p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-white/[0.07]">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-purple-500/15 border border-purple-500/30 flex items-center justify-center text-xl shrink-0">
              🔍
            </div>
            <div>
              <div className="flex items-center gap-2.5">
                <h3 className="text-base font-semibold text-white">
                  Preluare Poză de Profil din Rețele Sociale
                </h3>
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-purple-500/15 border border-purple-500/30 text-purple-300">
                  Multi-Network
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-1">
                Caută și extrage automat avatarele utilizatorului de pe WhatsApp, Gravatar, GitHub, Google/Unavatar, Libravatar, Telegram și Reddit.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs font-mono text-slate-400">
            <span>🟢 WhatsApp: {isWhatsAppConnected ? 'Conectat' : 'Standby'}</span>
          </div>
        </div>

        {/* Quick presets */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-slate-400 font-medium">Completare rapidă:</span>
          <button
            type="button"
            onClick={() => {
              setEmail('savinalexandru2002@gmail.com');
              setPhone('40751391684');
              setUsername('savinalexandru2002-prog');
            }}
            className="px-2.5 py-1 rounded-lg bg-[#141A23] hover:bg-[#1E2633] text-slate-300 border border-white/[0.08] cursor-pointer transition-colors"
          >
            👑 Alexandru (Owner)
          </button>
          <button
            type="button"
            onClick={() => {
              setEmail('savinalexandru2002@gmail.com');
              setUsername('savinalexandru2002');
            }}
            className="px-2.5 py-1 rounded-lg bg-[#141A23] hover:bg-[#1E2633] text-slate-300 border border-white/[0.08] cursor-pointer transition-colors"
          >
            ✉️ Email Savin
          </button>
          <button
            type="button"
            onClick={() => {
              setPhone('40751391684');
            }}
            className="px-2.5 py-1 rounded-lg bg-[#141A23] hover:bg-[#1E2633] text-slate-300 border border-white/[0.08] cursor-pointer transition-colors"
          >
            📱 Telefon WhatsApp
          </button>
        </div>

        {/* Input Fields */}
        <form onSubmit={handleSearch} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-slate-400 mb-1 flex items-center gap-1.5">
                <span>✉️</span>
                <span>Adresă de Email</span>
              </label>
              <input
                type="email"
                placeholder="ex: nume@domeniu.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full h-10 px-3.5 bg-[#05070B] border border-white/[0.1] rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-purple-500"
              />
              <span className="text-[10px] text-slate-500 mt-0.5 block">Gravatar, Google, Libravatar, GitHub</span>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-400 mb-1 flex items-center gap-1.5">
                <span>📱</span>
                <span>Număr de Telefon</span>
              </label>
              <input
                type="text"
                placeholder="ex: 0751391684 sau +40751..."
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full h-10 px-3.5 bg-[#05070B] border border-white/[0.1] rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-purple-500"
              />
              <span className="text-[10px] text-slate-500 mt-0.5 block">WhatsApp real cloud, Telegram</span>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-400 mb-1 flex items-center gap-1.5">
                <span>👤</span>
                <span>Handle / Username (opțional)</span>
              </label>
              <input
                type="text"
                placeholder="ex: alexandru, savinalexandru2002-prog"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full h-10 px-3.5 bg-[#05070B] border border-white/[0.1] rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-purple-500"
              />
              <span className="text-[10px] text-slate-500 mt-0.5 block">GitHub, Telegram, Reddit</span>
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="submit"
              disabled={loading || (!email.trim() && !phone.trim() && !username.trim())}
              className="h-10 px-6 bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white font-semibold rounded-xl text-xs flex items-center gap-2 cursor-pointer shadow-sm transition-all"
            >
              <span>{loading ? '⏳' : '🔍'}</span>
              <span>{loading ? 'Se caută pe rețele...' : 'Caută Imagini de Profil'}</span>
            </button>
          </div>
        </form>
      </div>

      {/* Discovered Profiles Gallery */}
      {hasSearched && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-2">
              <span>🖼️</span>
              <span>Rezultate Descoperite ({profiles.length})</span>
            </h4>
            {profiles.length > 0 && (
              <span className="text-xs text-emerald-400 font-mono">
                ✓ Toate imaginile au fost verificate
              </span>
            )}
          </div>

          {loading ? (
            <div className="bg-[#0B0E14] border border-white/[0.08] rounded-2xl p-12 text-center space-y-3">
              <div className="text-3xl animate-bounce">🌐</div>
              <p className="text-xs text-slate-300 font-medium">
                Se interoghează WhatsApp, Gravatar, GitHub, Google Identity, Libravatar și Telegram...
              </p>
              <p className="text-[11px] text-slate-500">Verificăm rezoluția și accesibilitatea fiecărei imagini.</p>
            </div>
          ) : profiles.length === 0 ? (
            <div className="bg-[#0B0E14] border border-white/[0.08] rounded-2xl p-10 text-center space-y-2">
              <div className="text-3xl">📭</div>
              <p className="text-xs text-slate-300 font-medium">Nu s-a găsit nicio poză publică de profil.</p>
              <p className="text-[11px] text-slate-500 max-w-md mx-auto">
                Verifică dacă adresa de email are un cont Gravatar / GitHub activ sau dacă numărul de telefon are o poză publică pe WhatsApp.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {profiles.map((p) => {
                const isApplying = applyingAvatarId === p.id;
                return (
                  <div
                    key={p.id}
                    className="bg-[#0B0E14] border border-white/[0.08] hover:border-purple-500/40 rounded-2xl p-4.5 flex flex-col justify-between space-y-4 transition-all"
                  >
                    {/* Header */}
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-lg">{p.emoji}</span>
                        <div className="min-w-0">
                          <span className="text-xs font-semibold text-white block truncate">
                            {p.networkName}
                          </span>
                          <span className="text-[10px] text-slate-400 truncate block">
                            {p.sourceLabel}
                          </span>
                        </div>
                      </div>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 font-mono shrink-0">
                        Verificat
                      </span>
                    </div>

                    {/* Image Preview */}
                    <div className="relative mx-auto w-36 h-36 rounded-full overflow-hidden border-2 border-white/[0.12] bg-[#05070B] group">
                      <img
                        src={p.avatarUrl}
                        alt={p.displayName || p.networkName}
                        className="w-full h-full object-cover"
                        crossOrigin="anonymous"
                        referrerPolicy="no-referrer"
                      />
                      <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                        <button
                          type="button"
                          onClick={() => copyUrl(p.avatarUrl)}
                          title="Copiază linkul imaginii"
                          className="w-8 h-8 rounded-full bg-[#141A23]/90 text-white flex items-center justify-center text-xs hover:bg-[#1E2633] cursor-pointer"
                        >
                          📋
                        </button>
                        {p.profileUrl && (
                          <a
                            href={p.profileUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="Deschide profilul"
                            className="w-8 h-8 rounded-full bg-[#141A23]/90 text-white flex items-center justify-center text-xs hover:bg-[#1E2633]"
                          >
                            ↗️
                          </a>
                        )}
                      </div>
                    </div>

                    {/* Info */}
                    <div className="text-center space-y-1">
                      <p className="text-xs font-medium text-slate-200 truncate">
                        {p.displayName || p.identifier}
                      </p>
                      <p className="text-[11px] text-slate-400 font-mono truncate">
                        {p.identifier}
                      </p>
                      {p.bio && (
                        <p className="text-[10px] text-slate-500 line-clamp-2 leading-relaxed">
                          {p.bio}
                        </p>
                      )}
                    </div>

                    {/* Actions */}
                    <div className="space-y-2 pt-2 border-t border-white/[0.06]">
                      <button
                        type="button"
                        onClick={() => handleApplyToWhatsApp(p)}
                        disabled={isApplying}
                        className="w-full h-9 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-slate-950 font-semibold rounded-xl text-xs flex items-center justify-center gap-1.5 cursor-pointer shadow-sm transition-colors"
                      >
                        <span>{isApplying ? '⏳' : '🟢'}</span>
                        <span>{isApplying ? 'Se aplică pe WhatsApp...' : 'Aplică pe WhatsApp'}</span>
                      </button>

                      {onSelectAvatar && (
                        <button
                          type="button"
                          onClick={() => {
                            onSelectAvatar(p.avatarUrl);
                            showNotice('info', `Imaginea de pe ${p.networkName} a fost încărcată în Studio!`);
                          }}
                          className="w-full h-8 bg-[#141A23] hover:bg-[#1C2533] text-slate-300 rounded-xl text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                        >
                          <span>🎨</span>
                          <span>Selectează în Studio Poză</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
