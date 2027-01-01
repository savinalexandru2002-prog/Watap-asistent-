import React, { useState } from 'react';
import { Crown, Database, LogIn, MessageCircle, RefreshCw, ShieldAlert, Copy, ExternalLink } from 'lucide-react';
import authHeroObsidian from '../assets/images/auth_hero_obsidian_1797006934012.jpg';

interface AuthGate2027Props {
  loginError: string | null;
  loginLoading: boolean;
  onGoogleLogin: () => void;
  onDirectAdminLogin: (adminToken?: string) => void;
}

export const AuthGate2027: React.FC<AuthGate2027Props> = ({
  loginError,
  loginLoading,
  onGoogleLogin,
  onDirectAdminLogin,
}) => {
  const [adminTokenInput, setAdminTokenInput] = useState('');
  const [copiedDomain, setCopiedDomain] = useState<string | null>(null);
  return (
    <div className="min-h-screen bg-[#05070B] text-slate-100 grid grid-cols-1 lg:grid-cols-12">
      {/* Left Architectural Showcase (Desktop Split Canvas) */}
      <div className="hidden lg:flex lg:col-span-7 relative overflow-hidden border-r border-white/[0.07] bg-[#06080C] flex-col justify-between p-12">
        <img
          src={authHeroObsidian}
          alt=""
          className="absolute inset-0 w-full h-full object-cover opacity-55 pointer-events-none select-none"
        />
        <div className="absolute inset-0 bg-[#05070B]/70 pointer-events-none" />

        <div className="relative z-10 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center text-emerald-400">
              <MessageCircle className="w-4 h-4" />
            </div>
            <div>
              <div className="font-display text-lg font-semibold text-white tracking-tight">Alexia</div>
              <div className="font-mono text-[11px] text-slate-400">WhatsOmni Spatial OS · 2027</div>
            </div>
          </div>

          <div className="font-mono text-[11px] text-slate-400 tabular-nums">
            Cloud SQL · Multi-AI · SCiPNET
          </div>
        </div>

        <div className="relative z-10 max-w-xl space-y-6">
          <h1 className="font-display text-4xl xl:text-5xl font-semibold text-white leading-[1.08] tracking-tight">
            Orchestrare autonomă WhatsApp &amp; Inteligență 24/7.
          </h1>
          <p className="text-sm text-slate-300 leading-relaxed max-w-lg">
            Sesiune multi-device persistentă, auto-reply VIP fără mențiune, sincronizare vizuală și consolă tactică S.C.P. într-un singur spațiu de lucru.
          </p>

          <div className="pt-6 border-t border-white/[0.1] grid grid-cols-3 gap-6 font-mono text-xs">
            <div>
              <div className="text-[11px] text-slate-500 uppercase tracking-wider">Persistență</div>
              <div className="text-white font-semibold mt-1">Cloud SQL 24/7</div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500 uppercase tracking-wider">VIP Trigger</div>
              <div className="text-amber-300 font-semibold mt-1">Fără @Alexandru</div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500 uppercase tracking-wider">Motoare AI</div>
              <div className="text-emerald-400 font-semibold mt-1">Ensemble + S.C.P.</div>
            </div>
          </div>
        </div>
      </div>

      {/* Right Authentication Surface */}
      <div className="lg:col-span-5 flex items-center justify-center p-6 sm:p-10 lg:p-14">
        <div className="w-full max-w-md space-y-8 animate-fadeIn">
          {/* Mobile Brand Header */}
          <div className="lg:hidden flex items-center gap-3 pb-6 border-b border-white/[0.08]">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center text-emerald-400">
              <MessageCircle className="w-5 h-5" />
            </div>
            <div>
              <div className="font-display text-xl font-semibold text-white">Alexia</div>
              <div className="font-mono text-[11px] text-slate-400">WhatsOmni Spatial OS · 2027</div>
            </div>
          </div>

          <div className="space-y-2">
            <div className="font-mono text-[11px] uppercase tracking-widest text-emerald-400">
              Acces Operator
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-semibold text-white">
              Conectare în Stația de Control
            </h2>
            <p className="text-xs text-slate-400 leading-relaxed">
              Autentifică-te cu contul Google sau intră direct ca administrator pentru a gestiona dispozitivul WhatsApp, contactele VIP și asistenții AI.
            </p>
          </div>

          {loginError && (
            <div className="p-4 rounded-xl bg-red-950/40 border border-red-500/30 text-xs text-red-200 space-y-3">
              <div className="font-semibold flex items-center justify-between text-red-400">
                <div className="flex items-center gap-1.5">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>Notificare Autentificare</span>
                </div>
                <button
                  type="button"
                  onClick={() => onDirectAdminLogin(adminTokenInput.trim() || undefined)}
                  className="px-2.5 py-1 bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-lg font-semibold text-[11px] cursor-pointer flex items-center gap-1"
                >
                  <Crown className="w-3 h-3" />
                  <span>Intră ca Admin</span>
                </button>
              </div>
              <p className="text-[11px] opacity-90 leading-relaxed">{loginError}</p>

              {(loginError.toLowerCase().includes('autorizat') || loginError.toLowerCase().includes('unauthorized-domain')) && (
                <div className="pt-2 border-t border-red-500/20 space-y-2.5 text-slate-300">
                  <div className="font-semibold text-white text-xs flex items-center gap-1.5">
                    <span>🛠️</span>
                    <span>Autorizare domeniu în Firebase Console (o singură dată):</span>
                  </div>
                  <ol className="list-decimal list-inside space-y-1 text-[11px] text-slate-400">
                    <li>Deschide setările de autentificare din Firebase Console.</li>
                    <li>La <strong>Authorized domains (Domenii autorizate)</strong>, apasă <strong>Add domain</strong>.</li>
                    <li>Lipește domeniul tunelului (sau domeniile de mai jos) și salvează.</li>
                  </ol>

                  <div className="space-y-1.5 pt-1">
                    <div className="text-[10px] uppercase font-mono text-slate-400">Domenii de adăugat:</div>
                    <div className="flex flex-wrap gap-1.5">
                      {['shares.zrok.io', 'trycloudflare.com', typeof window !== 'undefined' ? window.location.hostname : ''].filter(Boolean).map((domain) => (
                        <button
                          key={domain}
                          type="button"
                          onClick={() => {
                            if (typeof navigator !== 'undefined') {
                              navigator.clipboard.writeText(domain);
                              setCopiedDomain(domain);
                              setTimeout(() => setCopiedDomain(null), 2500);
                            }
                          }}
                          className="px-2 py-1 rounded bg-[#0B0E14] border border-white/[0.12] hover:border-emerald-500/50 text-[11px] font-mono text-emerald-300 flex items-center gap-1 cursor-pointer"
                        >
                          <Copy className="w-3 h-3" />
                          <span>{domain}</span>
                          {copiedDomain === domain && <span className="text-[10px] text-emerald-400 font-sans">Copiat!</span>}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <a
                      href="https://console.firebase.google.com/project/adroit-timer-dz37z/authentication/settings"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-8 px-3 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Deschide Firebase Console</span>
                    </a>
                    <button
                      type="button"
                      onClick={onGoogleLogin}
                      disabled={loginLoading}
                      className="h-8 px-3 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.15] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${loginLoading ? 'animate-spin' : ''}`} />
                      <span>Verifică &amp; Reîncearcă</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Clean unboxed feature list separated by hairlines */}
          <div className="divide-y divide-white/[0.07] border-y border-white/[0.07]">
            <div className="py-3.5 flex items-start gap-3">
              <Database className="w-4 h-4 text-emerald-400 mt-0.5 shrink-0" />
              <div className="text-xs">
                <div className="font-semibold text-white">Cloud SQL Permanent &amp; Keep-Alive</div>
                <div className="text-slate-400 text-[11px] mt-0.5">
                  Istoric complet, credențiale multi-device și funcționare continuă 24/7.
                </div>
              </div>
            </div>
            <div className="py-3.5 flex items-start gap-3">
              <Crown className="w-4 h-4 text-amber-400 mt-0.5 shrink-0" />
              <div className="text-xs">
                <div className="font-semibold text-white">Contacte VIP Autonome</div>
                <div className="text-slate-400 text-[11px] mt-0.5">
                  Numerele VIP primesc răspunsuri automate instant, fără să scrie @Alexandru.
                </div>
              </div>
            </div>
          </div>

          <div className="space-y-3">
            <div>
              <label className="block text-[11px] font-mono text-slate-400 mb-1">
                🔑 Token Admin (ADMIN_API_TOKEN pentru login direct)
              </label>
              <input
                type="password"
                value={adminTokenInput}
                onChange={(e) => setAdminTokenInput(e.target.value)}
                placeholder="Introdu ADMIN_API_TOKEN din .env..."
                className="w-full h-10 px-3 bg-[#0B0E14] border border-white/[0.12] rounded-xl text-xs font-mono text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500/60"
              />
            </div>

            <button
              type="button"
              onClick={() => onDirectAdminLogin(adminTokenInput.trim() || undefined)}
              className="w-full h-12 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer text-sm"
            >
              <Crown className="w-4 h-4" />
              <span>Intră Direct ca Alexandru (Admin)</span>
            </button>

            <button
              type="button"
              onClick={onGoogleLogin}
              disabled={loginLoading}
              className="w-full h-12 bg-[#0B0E14] hover:bg-white/[0.06] disabled:opacity-60 text-white border border-white/[0.12] font-medium rounded-xl transition-colors flex items-center justify-center gap-2.5 cursor-pointer text-sm"
            >
              {loginLoading ? <RefreshCw className="w-4 h-4 animate-spin text-emerald-400" /> : <LogIn className="w-4 h-4 text-slate-300" />}
              <span>Continuă cu Google</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
