import React, { useState } from 'react';
import { Crown, Database, KeyRound, LogIn, MessageCircle, RefreshCw, ShieldAlert } from 'lucide-react';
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
  const [adminToken, setAdminToken] = useState('');
  return (
    <div className="min-h-screen bg-[#05070B] text-slate-100 grid grid-cols-1 lg:grid-cols-12">
      {/* Left Architectural Showcase (Desktop Split Canvas) */}
      <div className="hidden lg:flex lg:col-span-7 relative overflow-hidden border-r border-white/[0.07] bg-[#06080C] flex-col justify-between p-12">
        <img
          src={authHeroObsidian}
          alt=""
          className="absolute inset-0 w-full h-full object-cover opacity-55 pointer-events-none select-none"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#05070B] via-[#05070B]/40 to-[#05070B]/70 pointer-events-none" />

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
            <div className="p-3.5 rounded-xl bg-red-950/40 border border-red-500/30 text-xs text-red-200 space-y-1">
              <div className="font-semibold flex items-center gap-1.5 text-red-400">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>Notificare Autentificare</span>
              </div>
              <p className="text-[11px] opacity-90">{loginError}</p>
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
            <label className="block">
              <span className="flex items-center gap-1.5 text-[11px] font-medium text-slate-400 mb-1.5">
                <KeyRound className="w-3.5 h-3.5" />
                Token admin (din .env, ADMIN_API_TOKEN) — necesar pentru acțiuni, la intrarea directă
              </span>
              <input
                type="password"
                value={adminToken}
                onChange={(e) => setAdminToken(e.target.value)}
                placeholder="Se salvează doar în acest browser"
                autoComplete="off"
                className="w-full h-11 px-3.5 rounded-xl bg-[#0B0E14] border border-white/[0.12] text-sm text-white placeholder:text-slate-500 outline-none focus:border-emerald-500/60"
              />
            </label>

            <button
              type="button"
              onClick={() => onDirectAdminLogin(adminToken.trim() || undefined)}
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
