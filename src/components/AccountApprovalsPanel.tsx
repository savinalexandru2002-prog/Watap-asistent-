import React, { useEffect, useState, useCallback } from 'react';
import { Check, X, RefreshCw, Shield, Clock, UserCheck, UserX, Trash2 } from 'lucide-react';
import { authedFetch } from '../lib/authedFetch.ts';

interface ManagedAccountItem {
  uid: string;
  email: string;
  displayName: string | null;
  photoUrl: string | null;
  status: 'pending' | 'approved' | 'blocked';
  createdAt: string;
  updatedAt: string;
  requestedAtRo?: string;
}

type StatusFilter = 'pending' | 'all' | 'approved' | 'blocked';

function formatRoDate(iso?: string): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('ro-RO', {
      timeZone: 'Europe/Bucharest',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  } catch {
    return iso;
  }
}

export function AccountApprovalsPanel() {
  const [users, setUsers] = useState<ManagedAccountItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [confirmDeleteUid, setConfirmDeleteUid] = useState<string | null>(null);
  const [cleaningTests, setCleaningTests] = useState(false);
  const [filter, setFilter] = useState<StatusFilter>('pending');
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setNotice((prev) => (prev?.kind === 'error' ? null : prev));
    try {
      const res = await authedFetch('/api/owner/users');
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        setNotice({
          kind: 'error',
          text: data?.error || 'Nu am putut încărca lista de conturi (acces doar proprietar).',
        });
        setUsers([]);
      } else {
        setUsers(Array.isArray(data.users) ? data.users : []);
      }
    } catch {
      setNotice({ kind: 'error', text: 'Eroare de rețea la citirea conturilor.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const handleDecision = async (uid: string, action: 'approved' | 'rejected') => {
    setBusyUid(uid);
    setNotice(null);
    try {
      const res = await authedFetch(`/api/owner/users/${encodeURIComponent(uid)}/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: action }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        setNotice({
          kind: 'error',
          text: data?.error || 'Acțiunea nu a putut fi salvată.',
        });
        return;
      }
      const nextStatus: 'pending' | 'approved' | 'blocked' =
        data?.user?.status || (action === 'approved' ? 'approved' : 'blocked');
      setUsers((prev) =>
        prev.map((u) => (u.uid === uid ? { ...u, status: nextStatus, updatedAt: data?.user?.updatedAt || new Date().toISOString() } : u))
      );
      setNotice({
        kind: 'ok',
        text:
          action === 'approved'
            ? 'Cont aprobat. Utilizatorul are acces doar la spațiul personal izolat.'
            : 'Cont respins/blocat. Spațiul personal rămâne închis.',
      });
    } catch {
      setNotice({ kind: 'error', text: 'Eroare de rețea la actualizarea statusului.' });
    } finally {
      setBusyUid(null);
    }
  };

  const handleDelete = async (uid: string) => {
    if (confirmDeleteUid !== uid) {
      setConfirmDeleteUid(uid);
      return;
    }
    setConfirmDeleteUid(null);
    setBusyUid(uid);
    setNotice(null);
    try {
      const res = await authedFetch(`/api/owner/users/${encodeURIComponent(uid)}`, {
        method: 'DELETE',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        setNotice({
          kind: 'error',
          text: data?.error || 'Contul nu a putut fi șters.',
        });
        return;
      }
      setUsers((prev) => prev.filter((u) => u.uid !== uid));
      setNotice({
        kind: 'ok',
        text: 'Cont șters definitiv din lista de aprobări.',
      });
    } catch {
      setNotice({ kind: 'error', text: 'Eroare de rețea la ștergerea contului.' });
    } finally {
      setBusyUid(null);
    }
  };

  const handleCleanupTests = async () => {
    setCleaningTests(true);
    setNotice(null);
    try {
      const res = await authedFetch('/api/owner/users/cleanup-tests', {
        method: 'POST',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        setNotice({
          kind: 'error',
          text: data?.error || 'Curățarea conturilor de test a eșuat.',
        });
        return;
      }
      if (Array.isArray(data.users)) {
        setUsers(data.users);
      } else {
        await loadUsers();
      }
      setNotice({
        kind: 'ok',
        text:
          data.removedCount > 0
            ? `Curățat: ${data.removedCount} conturi vechi de test șterse, ${data.keptCount} conturi reale păstrate.`
            : 'Nu există conturi vechi de test de șters.',
      });
    } catch {
      setNotice({ kind: 'error', text: 'Eroare de rețea la curățarea testelor vechi.' });
    } finally {
      setCleaningTests(false);
    }
  };

  const pendingCount = users.filter((u) => u.status === 'pending').length;
  const approvedCount = users.filter((u) => u.status === 'approved').length;
  const blockedCount = users.filter((u) => u.status === 'blocked').length;

  const visibleUsers = filter === 'all' ? users : users.filter((u) => u.status === filter);

  return (
    <section className="space-y-5">
      <div className="bg-[#0B0E14] border border-white/[0.08] rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Shield className="w-5 h-5 text-emerald-400" />
            <h2 className="font-display text-lg font-semibold text-white">Aprobări conturi</h2>
            <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-mono uppercase tracking-wider text-emerald-300">
              Doar proprietar
            </span>
          </div>
          <p className="text-xs text-slate-400 max-w-2xl">
            Aprobarea deschide exclusiv spațiul personal izolat al utilizatorului (rapoarte, memorie, temă, setări și cotă proprie).
            Conturile aprobate nu primesc acces la WhatsApp, Telegram, secrete, backup sau setări de server.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-center">
          <button
            type="button"
            onClick={handleCleanupTests}
            disabled={cleaningTests || loading}
            className="h-9 px-3.5 rounded-lg bg-red-950/50 hover:bg-red-900/60 border border-red-500/35 text-xs font-medium text-red-200 flex items-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <Trash2 className="w-3.5 h-3.5" />
            {cleaningTests ? 'Se curăță...' : 'Curăță testele'}
          </button>
          <button
            type="button"
            onClick={loadUsers}
            disabled={loading}
            className="h-9 px-3.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-xs font-medium text-slate-200 flex items-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Reîmprospătează
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-[#0B0E14] border border-amber-500/25 rounded-xl p-4 flex items-center justify-between">
          <div>
            <div className="text-[11px] uppercase tracking-wider text-amber-300/80">În așteptare</div>
            <div className="text-2xl font-mono font-bold text-white mt-0.5">{pendingCount}</div>
          </div>
          <Clock className="w-5 h-5 text-amber-400" />
        </div>
        <div className="bg-[#0B0E14] border border-emerald-500/25 rounded-xl p-4 flex items-center justify-between">
          <div>
            <div className="text-[11px] uppercase tracking-wider text-emerald-300/80">Aprobate</div>
            <div className="text-2xl font-mono font-bold text-white mt-0.5">{approvedCount}</div>
          </div>
          <UserCheck className="w-5 h-5 text-emerald-400" />
        </div>
        <div className="bg-[#0B0E14] border border-red-500/25 rounded-xl p-4 flex items-center justify-between">
          <div>
            <div className="text-[11px] uppercase tracking-wider text-red-300/80">Respinse / Blocate</div>
            <div className="text-2xl font-mono font-bold text-white mt-0.5">{blockedCount}</div>
          </div>
          <UserX className="w-5 h-5 text-red-400" />
        </div>
      </div>

      {notice && (
        <div
          role="status"
          className={`px-4 py-3 rounded-xl border text-xs ${
            notice.kind === 'ok'
              ? 'bg-emerald-950/35 border-emerald-500/35 text-emerald-200'
              : 'bg-red-950/35 border-red-500/35 text-red-200'
          }`}
        >
          {notice.text}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            { id: 'pending', label: `În așteptare (${pendingCount})` },
            { id: 'all', label: `Toate (${users.length})` },
            { id: 'approved', label: `Aprobate (${approvedCount})` },
            { id: 'blocked', label: `Respinse (${blockedCount})` },
          ] as Array<{ id: StatusFilter; label: string }>
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilter(tab.id)}
            className={`h-8 px-3 rounded-lg text-xs font-medium border cursor-pointer transition-colors ${
              filter === tab.id
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
                : 'bg-[#0B0E14] border-white/[0.08] text-slate-400 hover:text-white'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="bg-[#0B0E14] border border-white/[0.08] rounded-2xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-xs text-slate-400">Se încarcă lista conturilor...</div>
        ) : visibleUsers.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">
            {filter === 'pending'
              ? 'Nu există conturi în așteptarea aprobării.'
              : 'Nu există conturi în această categorie.'}
          </div>
        ) : (
          <div className="divide-y divide-white/[0.06]">
            {visibleUsers.map((account) => {
              const isBusy = busyUid === account.uid;
              return (
                <div
                  key={account.uid}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-white/[0.02]"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-white truncate">
                        {account.displayName || account.email || 'Cont Google'}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-mono uppercase ${
                          account.status === 'approved'
                            ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                            : account.status === 'blocked'
                            ? 'bg-red-500/15 text-red-300 border border-red-500/30'
                            : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                        }`}
                      >
                        {account.status === 'approved'
                          ? 'Aprobat · spațiu izolat'
                          : account.status === 'blocked'
                          ? 'Respins / blocat'
                          : 'În așteptare'}
                      </span>
                    </div>
                    <div className="text-xs text-slate-400 flex flex-wrap items-center gap-x-4 gap-y-1">
                      <span className="truncate">{account.email || 'fără email'}</span>
                      <span className="font-mono text-[11px] text-slate-500">
                        Cerere: {account.requestedAtRo || formatRoDate(account.createdAt)}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {account.status !== 'approved' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleDecision(account.uid, 'approved')}
                        className="h-9 px-3.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Aprobă
                      </button>
                    )}
                    {account.status !== 'blocked' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleDecision(account.uid, 'rejected')}
                        className="h-9 px-3.5 rounded-lg bg-red-950/70 hover:bg-red-900/70 border border-red-500/40 text-red-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <X className="w-3.5 h-3.5" />
                        Respinge
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleDelete(account.uid)}
                      onBlur={() => {
                        if (confirmDeleteUid === account.uid) setConfirmDeleteUid(null);
                      }}
                      className={`h-9 px-3 rounded-lg border text-xs font-medium flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors ${
                        confirmDeleteUid === account.uid
                          ? 'bg-red-600 hover:bg-red-500 border-red-400 text-white'
                          : 'bg-white/[0.04] hover:bg-red-950/60 border-white/[0.12] hover:border-red-500/40 text-slate-300 hover:text-red-200'
                      }`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      {confirmDeleteUid === account.uid ? 'Confirmă' : 'Șterge'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
