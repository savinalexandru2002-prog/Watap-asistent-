import React, { useCallback, useEffect, useState } from 'react';
import { Shield, Lock, Network, KeyRound, BookOpen, RefreshCw, Trash2, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { authedFetch } from '../lib/authedFetch.ts';

interface PortPreset {
  id: string;
  label: string;
  description: string;
  ports: number[];
}

interface DefenseLesson {
  id: string;
  title: string;
  level: string;
  summary: string;
  steps: string[];
}

interface JournalRow {
  id: string;
  atIso: string;
  atRo: string;
  kind: string;
  scope: string;
  result: 'gasit' | 'negasit';
  summary: string;
}

interface PortScanItem {
  port: number;
  service: string;
  state: 'deschis' | 'inchis' | 'filtrat';
  risk: 'scazut' | 'mediu' | 'ridicat';
  advice: string;
}

interface AppFinding {
  id: string;
  title: string;
  status: 'gasit' | 'negasit';
  severity: 'ok' | 'mediu' | 'ridicat';
  detail: string;
  remediation: string;
}

type KaliTab = 'audit' | 'ports' | 'passwords' | 'lessons';

export function KaliDefenseLabPage() {
  const [tab, setTab] = useState<KaliTab>('audit');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [presets, setPresets] = useState<PortPreset[]>([]);
  const [lessons, setLessons] = useState<DefenseLesson[]>([]);
  const [journal, setJournal] = useState<JournalRow[]>([]);

  // Explicit owner permission confirmation per action
  const [confirmedScope, setConfirmedScope] = useState(false);

  // Port scan state
  const [target, setTarget] = useState('127.0.0.1');
  const [portsInput, setPortsInput] = useState('80, 443, 3000, 8080, 8443');
  const [portResult, setPortResult] = useState<{
    result: 'gasit' | 'negasit';
    targetMasked: string;
    checkedAtRo: string;
    summary: string;
    items: PortScanItem[];
  } | null>(null);

  // Password audit state (cleared immediately after check; never persisted)
  const [accountLabel, setAccountLabel] = useState('cont propriu');
  const [passwordDraft, setPasswordDraft] = useState('');
  const [pwResult, setPwResult] = useState<{
    result: 'gasit' | 'negasit';
    score: number;
    verdictLabel: string;
    findings: string[];
    advice: string[];
    checkedAtRo: string;
  } | null>(null);

  // Own-app audit state
  const [appResult, setAppResult] = useState<{
    result: 'gasit' | 'negasit';
    summary: string;
    checkedAtRo: string;
    findings: AppFinding[];
  } | null>(null);

  const [confirmClearJournal, setConfirmClearJournal] = useState(false);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await authedFetch('/api/owner/kali/overview');
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        setError(data?.error || 'Acces permis exclusiv proprietarului.');
        return;
      }
      setPresets(Array.isArray(data.portPresets) ? data.portPresets : []);
      setLessons(Array.isArray(data.lessons) ? data.lessons : []);
      setJournal(Array.isArray(data.journal) ? data.journal : []);
    } catch {
      setError('Nu am putut încărca laboratorul de apărare.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const handleRunAppAudit = async () => {
    if (!confirmedScope) {
      setError('Bifează confirmarea că testezi doar ce îți aparține.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await authedFetch('/api/owner/kali/app-audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmedByOwner: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        setError(data?.error || 'Auditul aplicației a eșuat.');
        return;
      }
      setAppResult({
        result: data.result,
        summary: data.summary,
        checkedAtRo: data.checkedAtRo,
        findings: Array.isArray(data.findings) ? data.findings : [],
      });
      await loadOverview();
    } catch {
      setError('Eroare de rețea la audit.');
    } finally {
      setBusy(false);
    }
  };

  const handleRunPortScan = async () => {
    if (!confirmedScope) {
      setError('Bifează confirmarea că rețeaua țintă îți aparține sau ai permisiune scrisă.');
      return;
    }
    const parsedPorts = portsInput
      .split(/[,\s;]+/)
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isInteger(n) && n >= 1 && n <= 65535);
    setBusy(true);
    setError(null);
    try {
      const res = await authedFetch('/api/owner/kali/port-scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target, ports: parsedPorts, confirmedByOwner: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        setError(data?.error || 'Scanarea de porturi a fost oprită.');
        return;
      }
      setPortResult({
        result: data.result,
        targetMasked: data.targetMasked,
        checkedAtRo: data.checkedAtRo,
        summary: data.summary,
        items: Array.isArray(data.items) ? data.items : [],
      });
      await loadOverview();
    } catch {
      setError('Eroare de rețea la scanarea locală.');
    } finally {
      setBusy(false);
    }
  };

  const handleAuditPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmedScope) {
      setError('Bifează confirmarea că verifici doar o parolă dintr-un cont propriu.');
      return;
    }
    const toCheck = passwordDraft;
    setPasswordDraft('');
    setBusy(true);
    setError(null);
    try {
      const res = await authedFetch('/api/owner/kali/password-audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: toCheck, accountLabel, confirmedByOwner: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        setError(data?.error || 'Verificarea parolei a eșuat.');
        return;
      }
      setPwResult({
        result: data.result,
        score: data.score,
        verdictLabel: data.verdictLabel,
        findings: Array.isArray(data.findings) ? data.findings : [],
        advice: Array.isArray(data.advice) ? data.advice : [],
        checkedAtRo: data.checkedAtRo,
      });
      await loadOverview();
    } catch {
      setError('Eroare de rețea la verificarea parolei.');
    } finally {
      setBusy(false);
    }
  };

  const handleClearJournal = async () => {
    if (!confirmClearJournal) {
      setConfirmClearJournal(true);
      return;
    }
    setConfirmClearJournal(false);
    setBusy(true);
    setError(null);
    try {
      const res = await authedFetch('/api/owner/kali/journal?confirmed=1', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmedByOwner: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        setJournal(Array.isArray(data.journal) ? data.journal : []);
      } else {
        setError(data?.error || 'Nu am putut curăța jurnalul.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* Header */}
      <section className="bg-[#0B0E14] border border-white/[0.08] rounded-2xl p-6 space-y-4">
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-slate-400 text-xs">
              <Lock className="w-3.5 h-3.5 text-amber-400" />
              <span>Acces exclusiv proprietar · Mod apărare</span>
            </div>
            <h2 className="font-display text-xl font-semibold text-white tracking-tight">
              Laborator Kali Linux pentru apărare
            </h2>
            <p className="text-xs text-slate-400 max-w-2xl leading-relaxed">
              Teste de securitate permise numai pe rețeaua, conturile și aplicația proprie sau cu permisiune scrisă.
              Fără atacuri, fără spargere de conturi și fără colectare de date. Jurnalul este mascat și rezultatele sunt raportate cinstit: găsit sau negăsit.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadOverview()}
            disabled={loading || busy}
            className="h-9 px-4 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-xs font-medium text-slate-200 flex items-center gap-2 shrink-0 cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Reîncarcă
          </button>
        </div>

        {/* Owner confirmation gate */}
        <label className="flex items-start gap-3 p-3.5 rounded-xl bg-[#05070B] border border-white/[0.08] text-xs text-slate-200 cursor-pointer">
          <input
            type="checkbox"
            checked={confirmedScope}
            onChange={(e) => {
              setConfirmedScope(e.target.checked);
              if (error && e.target.checked) setError(null);
            }}
            className="mt-0.5 h-4 w-4 accent-emerald-500 cursor-pointer shrink-0"
          />
          <span>
            Confirm că fiecare verificare pornită aici vizează exclusiv rețeaua, conturile sau aplicația mea proprie (ori am permisiune scrisă).
          </span>
        </label>

        {/* Segmented tabs */}
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#05070B] border border-white/[0.07] rounded-xl w-fit">
          {(
            [
              { id: 'audit', label: 'Audit aplicație', icon: Shield },
              { id: 'ports', label: 'Porturi rețea proprie', icon: Network },
              { id: 'passwords', label: 'Parole slabe', icon: KeyRound },
              { id: 'lessons', label: 'Raport și lecții', icon: BookOpen },
            ] as Array<{ id: KaliTab; label: string; icon: React.ComponentType<{ className?: string }> }>
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`h-9 px-3.5 rounded-lg text-xs font-medium flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-white/[0.1] text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>

        {error && (
          <div role="alert" className="p-3 rounded-xl bg-rose-950/35 border border-rose-500/35 text-xs text-rose-200 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </section>

      {/* TAB 1: Audit aplicație proprie */}
      {tab === 'audit' && (
        <section className="bg-[#0B0E14] border border-white/[0.08] rounded-2xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-white">Verificare configurație și sesiuni Alexia</h3>
              <p className="text-xs text-slate-400 mt-1">
                Controlează .gitignore, regulile Firebase Firestore, urmele de test din auth_info_users/ și setările serverului (fără să afișeze secrete).
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleRunAppAudit()}
              disabled={busy}
              className="h-9 px-4 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold cursor-pointer disabled:opacity-50 shrink-0 whitespace-nowrap"
            >
              {busy ? 'Se verifică...' : 'Rulează auditul'}
            </button>
          </div>

          {!appResult ? (
            <div className="py-8 text-center text-xs text-slate-400 border-t border-white/[0.06]">
              Bifează confirmarea de mai sus și apasă „Rulează auditul” pentru a obține raportul curent.
            </div>
          ) : (
            <div className="space-y-3 border-t border-white/[0.06] pt-4">
              <div className="flex items-center justify-between text-xs">
                <span className={appResult.result === 'gasit' ? 'text-amber-300 font-medium' : 'text-emerald-400 font-medium'}>
                  {appResult.summary}
                </span>
                <span className="font-mono tabular-nums text-slate-500">{appResult.checkedAtRo}</span>
              </div>
              <div className="divide-y divide-white/[0.06] border border-white/[0.07] rounded-xl overflow-hidden">
                {appResult.findings.map((f) => (
                  <div key={f.id} className="p-4 bg-[#05070B] space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-medium text-white">{f.title}</span>
                      <span className={`font-mono text-[11px] shrink-0 ${f.status === 'gasit' ? (f.severity === 'ridicat' ? 'text-rose-400' : 'text-amber-300') : 'text-emerald-400'}`}>
                        {f.status === 'gasit' ? 'Găsit' : 'Negăsit'}
                      </span>
                    </div>
                    <p className="text-slate-300 leading-relaxed">{f.detail}</p>
                    <p className="text-slate-500 leading-relaxed">Reparație: {f.remediation}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* TAB 2: Porturi rețea proprie */}
      {tab === 'ports' && (
        <section className="bg-[#0B0E14] border border-white/[0.08] rounded-2xl p-6 space-y-5">
          <div>
            <h3 className="text-sm font-semibold text-white">Scanare porturi pe rețeaua proprie</h3>
            <p className="text-xs text-slate-400 mt-1">
              Acceptă doar 127.0.0.1, localhost sau IP-uri private (192.168.x.x, 10.x.x.x, 172.16–31.x.x). Adresele publice sunt blocate automat.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {presets.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPortsInput(p.ports.join(', '))}
                className="h-8 px-3 rounded-lg bg-[#05070B] hover:bg-white/[0.08] border border-white/[0.09] text-xs text-slate-200 cursor-pointer whitespace-nowrap"
                title={p.description}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <label className="space-y-1 text-xs text-slate-400">
              <span>Țintă locală sau LAN</span>
              <input
                type="text"
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                placeholder="127.0.0.1"
                className="w-full h-9 px-3 rounded-lg bg-[#05070B] border border-white/[0.1] text-slate-100 font-mono text-xs"
              />
            </label>
            <label className="space-y-1 text-xs text-slate-400 md:col-span-2">
              <span>Porturi (maxim 16, separate prin virgulă)</span>
              <input
                type="text"
                value={portsInput}
                onChange={(e) => setPortsInput(e.target.value)}
                placeholder="80, 443, 3000"
                className="w-full h-9 px-3 rounded-lg bg-[#05070B] border border-white/[0.1] text-slate-100 font-mono text-xs"
              />
            </label>
          </div>

          <button
            type="button"
            onClick={() => void handleRunPortScan()}
            disabled={busy}
            className="h-9 px-4 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            {busy ? 'Se verifică porturile...' : 'Verifică porturile'}
          </button>

          {portResult && (
            <div className="space-y-3 border-t border-white/[0.06] pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className={portResult.result === 'gasit' ? 'text-amber-300 font-medium' : 'text-emerald-400 font-medium'}>
                  {portResult.summary}
                </span>
                <span className="font-mono tabular-nums text-slate-500">
                  {portResult.targetMasked} · {portResult.checkedAtRo}
                </span>
              </div>
              <div className="overflow-x-auto border border-white/[0.07] rounded-xl">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#05070B] text-slate-400 border-b border-white/[0.07]">
                    <tr>
                      <th className="py-2.5 px-3 font-medium">Port</th>
                      <th className="py-2.5 px-3 font-medium">Serviciu</th>
                      <th className="py-2.5 px-3 font-medium">Stare</th>
                      <th className="py-2.5 px-3 font-medium">Recomandare</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05] bg-[#05070B]/60">
                    {portResult.items.map((row) => (
                      <tr key={row.port}>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-white">{row.port}</td>
                        <td className="py-2.5 px-3 text-slate-300">{row.service}</td>
                        <td className={`py-2.5 px-3 font-mono ${row.state === 'deschis' ? (row.risk === 'ridicat' ? 'text-rose-400' : 'text-amber-300') : 'text-slate-400'}`}>
                          {row.state === 'deschis' ? 'Deschis (găsit)' : row.state === 'inchis' ? 'Închis' : 'Filtrat'}
                        </td>
                        <td className="py-2.5 px-3 text-slate-400">{row.advice}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
      )}

      {/* TAB 3: Parole slabe */}
      {tab === 'passwords' && (
        <section className="bg-[#0B0E14] border border-white/[0.08] rounded-2xl p-6 space-y-5">
          <div>
            <h3 className="text-sm font-semibold text-white">Verificare parole slabe pe conturile proprii</h3>
            <p className="text-xs text-slate-400 mt-1">
              Analiza rulează local. Parola introdusă se șterge imediat din câmp, nu se salvează în baza de date și nu intră niciodată în jurnal.
            </p>
          </div>

          <form onSubmit={handleAuditPassword} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <label className="space-y-1 text-xs text-slate-400">
                <span>Etichetă cont (opțional)</span>
                <input
                  type="text"
                  value={accountLabel}
                  onChange={(e) => setAccountLabel(e.target.value)}
                  placeholder="ex: router acasă"
                  className="w-full h-9 px-3 rounded-lg bg-[#05070B] border border-white/[0.1] text-slate-100 text-xs"
                />
              </label>
              <label className="space-y-1 text-xs text-slate-400 md:col-span-2">
                <span>Parola de verificat</span>
                <input
                  type="password"
                  autoComplete="off"
                  value={passwordDraft}
                  onChange={(e) => setPasswordDraft(e.target.value)}
                  placeholder="Nu se salvează și nu apare în jurnal"
                  className="w-full h-9 px-3 rounded-lg bg-[#05070B] border border-white/[0.1] text-slate-100 text-xs"
                />
              </label>
            </div>
            <button
              type="submit"
              disabled={busy || !passwordDraft}
              className="h-9 px-4 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              {busy ? 'Se analizează...' : 'Verifică tăria parolei'}
            </button>
          </form>

          {pwResult && (
            <div className="p-4 rounded-xl bg-[#05070B] border border-white/[0.08] space-y-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {pwResult.result === 'negasit' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0" />
                  )}
                  <span className="font-semibold text-white">
                    {pwResult.result === 'gasit' ? 'Găsit: parolă de întărit' : 'Negăsit: fără slăbiciuni majore'} · {pwResult.verdictLabel}
                  </span>
                </div>
                <span className="font-mono tabular-nums text-slate-300">{pwResult.score}/100 · {pwResult.checkedAtRo}</span>
              </div>
              {pwResult.findings.length > 0 && (
                <ul className="list-disc list-inside space-y-1 text-amber-200">
                  {pwResult.findings.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              )}
              <ul className="list-disc list-inside space-y-1 text-slate-300">
                {pwResult.advice.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {/* TAB 4: Raport & Lecții */}
      {tab === 'lessons' && (
        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {lessons.map((lesson) => (
            <article key={lesson.id} className="bg-[#0B0E14] border border-white/[0.08] rounded-2xl p-5 space-y-3">
              <div className="text-[11px] text-slate-400">{lesson.level}</div>
              <h3 className="text-sm font-semibold text-white">{lesson.title}</h3>
              <p className="text-xs text-slate-300 leading-relaxed">{lesson.summary}</p>
              <ol className="list-decimal list-inside space-y-1.5 text-xs text-slate-400 leading-relaxed pt-1 border-t border-white/[0.06]">
                {lesson.steps.map((s, idx) => (
                  <li key={idx}>{s}</li>
                ))}
              </ol>
            </article>
          ))}
        </section>
      )}

      {/* Masked persistent journal */}
      <section className="bg-[#0B0E14] border border-white/[0.08] rounded-2xl p-6 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-white">Jurnal mascat de apărare</h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Fără parole, fără email, fără UID și fără IP-uri complete.
            </p>
          </div>
          {journal.length > 0 && (
            <button
              type="button"
              onClick={() => void handleClearJournal()}
              onBlur={() => setConfirmClearJournal(false)}
              disabled={busy}
              className={`h-8 px-3 rounded-lg border text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap ${
                confirmClearJournal
                  ? 'bg-rose-600 border-rose-400 text-white'
                  : 'bg-white/[0.05] hover:bg-rose-950/60 border-white/[0.1] text-slate-300'
              }`}
            >
              <Trash2 className="w-3.5 h-3.5" />
              {confirmClearJournal ? 'Confirmă ștergerea' : 'Curăță jurnalul'}
            </button>
          )}
        </div>

        {journal.length === 0 ? (
          <div className="text-xs text-slate-500 py-4 border-t border-white/[0.06]">
            Nicio verificare înregistrată încă.
          </div>
        ) : (
          <div className="divide-y divide-white/[0.06] border border-white/[0.07] rounded-xl overflow-hidden">
            {journal.map((row) => (
              <div key={row.id} className="px-4 py-3 bg-[#05070B] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div className="min-w-0 space-y-0.5">
                  <div className="text-slate-200">{row.summary}</div>
                  <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                    {row.atRo} · {row.scope}
                  </div>
                </div>
                <span className={`font-mono text-[11px] shrink-0 ${row.result === 'gasit' ? 'text-amber-300' : 'text-emerald-400'}`}>
                  {row.result === 'gasit' ? 'Găsit' : 'Negăsit'}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
