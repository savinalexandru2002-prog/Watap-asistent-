import React, { useCallback, useEffect, useState } from 'react';
import { Cloud, Trash2, RefreshCw, CheckCircle2, AlertCircle } from 'lucide-react';
import { QueryDocumentSnapshot, DocumentData } from 'firebase/firestore';
import { authedFetch } from '../lib/authedFetch.ts';
import {
  FirestoreBackupItem,
  FirestoreGlobalProviderEntry,
  FirestoreProjectFileDoc,
  FirestoreAppMemoryDoc,
  checkFirestoreBackupReady,
  verifyOwnerConfigDoc,
  syncBackupToFirestore,
  syncMemoryFilesToFirestore,
  listFirestoreBackups,
  listFirestoreGlobalProviders,
  listFirestoreProjectFiles,
  listFirestoreAppMemory,
  deleteFirestoreBackup,
  restoreBackupFromFirestore,
  cleanupFirestoreJunk,
  deleteSpecificFirestoreDoc,
} from '../lib/firestoreBackup.ts';

function formatRo(iso?: string): string {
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

export function FirestoreBackupCard() {
  const [status, setStatus] = useState<{ ok: boolean; message: string } | null>(null);
  const [ownerDocStatus, setOwnerDocStatus] = useState<{ ok: boolean; exists: boolean; matchesUid: boolean; message: string } | null>(null);
  const [backups, setBackups] = useState<FirestoreBackupItem[]>([]);
  const [providers, setProviders] = useState<FirestoreGlobalProviderEntry[]>([]);
  const [projectFiles, setProjectFiles] = useState<FirestoreProjectFileDoc[]>([]);
  const [appMemories, setAppMemories] = useState<FirestoreAppMemoryDoc[]>([]);
  const [lastDoc, setLastDoc] = useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [busy, setBusy] = useState<'idle' | 'load' | 'sync' | 'files' | 'cleanup' | 'delete' | 'restore'>('idle');
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [junkDocId, setJunkDocId] = useState('lO7aCGaOxIBfd2TtLbML');
  const [junkCollection, setJunkCollection] = useState<'test' | 'owner_backups' | 'global_ai_providers' | 'project_files' | 'app_memory' | 'app_memory_files'>('test');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [pendingRestore, setPendingRestore] = useState<{ backupId: string; confirmationId: string; summary: string; backupData: Record<string, any> } | null>(null);

  const loadFirestoreState = useCallback(async (append = false, cursor?: QueryDocumentSnapshot<DocumentData> | null) => {
    setBusy('load');
    try {
      const [ready, ownerCheck] = await Promise.all([
        checkFirestoreBackupReady(),
        verifyOwnerConfigDoc(),
      ]);
      setStatus(ready);
      setOwnerDocStatus(ownerCheck);
      if (!ready.ok) return;

      const [page, provs, files, mems] = await Promise.all([
        listFirestoreBackups(5, append ? cursor : null),
        append ? Promise.resolve(null) : listFirestoreGlobalProviders(),
        append ? Promise.resolve(null) : listFirestoreProjectFiles(30),
        append ? Promise.resolve(null) : listFirestoreAppMemory(30),
      ]);

      setBackups((prev) => (append ? [...prev, ...page.items] : page.items));
      setLastDoc(page.lastDoc);
      setHasMore(page.hasMore);
      if (provs !== null) setProviders(provs);
      if (files !== null) setProjectFiles(files);
      if (mems !== null) setAppMemories(mems);
    } catch (e: any) {
      setNotice({
        kind: 'error',
        text: e?.message || 'Eroare la citirea backup-urilor din Firebase Firestore.',
      });
    } finally {
      setBusy('idle');
    }
  }, []);

  useEffect(() => {
    void loadFirestoreState(false, null);
  }, [loadFirestoreState]);

  const handleSyncBackup = async () => {
    setBusy('sync');
    setNotice(null);
    try {
      const [snapRes, provRes, memRes] = await Promise.all([
        authedFetch('/api/backup/auto-snapshot').then((r) => r.json()).catch(() => null),
        authedFetch('/api/ai/providers').then((r) => r.json()).catch(() => null),
        authedFetch('/api/owner/memory-files').then((r) => r.json()).catch(() => null),
      ]);
      const result = await syncBackupToFirestore({
        snapshot: snapRes?.snapshot || null,
        globalProviders: Array.isArray(provRes?.providers) ? provRes.providers : undefined,
        source: snapRes?.source === 'local_fallback' ? 'local_fallback' : 'manual_firestore',
      });
      const filesOut =
        Array.isArray(memRes?.entries) && memRes.entries.length > 0
          ? await syncMemoryFilesToFirestore(memRes.entries)
          : { syncedCount: 0, filesCount: 0, memoriesCount: 0 };
      setNotice({
        kind: 'ok',
        text: `Backup Firestore salvat (${result.backupId}): ${result.providersSynced} furnizori AI global (${result.globalAiConfigured} config, ${result.globalAiWorking} activi) + ${filesOut.filesCount} fișiere și ${filesOut.memoriesCount} intrări memorie.`,
      });
      await loadFirestoreState(false, null);
    } catch (e: any) {
      setNotice({
        kind: 'error',
        text: e?.message || 'Nu am putut salva backup-ul în Firebase Firestore.',
      });
    } finally {
      setBusy('idle');
    }
  };

  const handleSyncMemoryFiles = async () => {
    setBusy('files');
    setNotice(null);
    try {
      const memRes = await authedFetch('/api/owner/memory-files').then((r) => r.json());
      if (!memRes?.success || !Array.isArray(memRes.entries)) {
        throw new Error(memRes?.error || 'Nu am putut citi fișierele și memoria aplicației.');
      }
      const out = await syncMemoryFilesToFirestore(memRes.entries);
      setNotice({
        kind: 'ok',
        text: `Sincronizat separat: ${out.filesCount} fișiere în project_files + ${out.memoriesCount} memorii în app_memory.`,
      });
      await loadFirestoreState(false, null);
    } catch (e: any) {
      setNotice({
        kind: 'error',
        text: e?.message || 'Nu am putut sincroniza fișierele în Firestore.',
      });
    } finally {
      setBusy('idle');
    }
  };

  const handleCleanup = async () => {
    setBusy('cleanup');
    setNotice(null);
    try {
      const res = await cleanupFirestoreJunk({
        keepLatestBackups: 10,
        specificIds: junkDocId.trim() ? [junkDocId.trim()] : [],
      });
      const totalDeleted =
        res.deletedTestDocs +
        res.deletedStaleBackups +
        res.deletedInvalidProviders +
        res.deletedInvalidMemoryFiles +
        res.deletedSpecificIds.length;
      if (res.errors.length > 0 && totalDeleted === 0) {
        setNotice({
          kind: 'error',
          text: `Curățare blocată: ${res.errors[0]}`,
        });
      } else {
        setNotice({
          kind: 'ok',
          text:
            totalDeleted > 0
              ? `Firestore curățat: ${res.deletedTestDocs} doc. test, ${res.deletedStaleBackups} backup-uri vechi/invalide, ${res.deletedInvalidProviders} furnizori invalizi, ${res.deletedInvalidMemoryFiles} fișiere/memorii invalide${
                  res.deletedSpecificIds.length ? `, șterse țintit: ${res.deletedSpecificIds.join(', ')}` : ''
                }.`
              : 'Nu au fost găsite documente vechi sau invalide de șters în colecțiile permise.',
        });
      }
      await loadFirestoreState(false, null);
    } catch (e: any) {
      setNotice({
        kind: 'error',
        text: e?.message || 'Curățarea Firebase Firestore a eșuat.',
      });
    } finally {
      setBusy('idle');
    }
  };

  const handleDeleteSpecific = async () => {
    const cleanId = junkDocId.trim();
    if (!cleanId) return;
    setBusy('delete');
    setNotice(null);
    try {
      const removed = await deleteSpecificFirestoreDoc(junkCollection, cleanId);
      setNotice({
        kind: removed ? 'ok' : 'error',
        text: removed
          ? `Documentul ${junkCollection}/${cleanId} a fost șters din Firestore.`
          : `Documentul ${junkCollection}/${cleanId} nu a fost găsit în această colecție.`,
      });
      await loadFirestoreState(false, null);
    } catch (e: any) {
      setNotice({
        kind: 'error',
        text: e?.message || 'Nu am putut șterge documentul specificat.',
      });
    } finally {
      setBusy('idle');
    }
  };

  const handleDeleteRow = async (id: string) => {
    if (confirmDeleteId !== id) {
      setConfirmDeleteId(id);
      return;
    }
    setConfirmDeleteId(null);
    setBusy('delete');
    setNotice(null);
    try {
      await deleteFirestoreBackup(id);
      setBackups((prev) => prev.filter((b) => b.id !== id));
      setNotice({ kind: 'ok', text: `Backup-ul ${id} a fost șters din Firestore.` });
    } catch (e: any) {
      setNotice({ kind: 'error', text: e?.message || 'Eroare la ștergerea backup-ului.' });
    } finally {
      setBusy('idle');
    }
  };

  const handleRestoreRow = async (backupId: string, stagedConfirmationId?: string, preloadedData?: Record<string, any>) => {
    setBusy('restore');
    setNotice(null);
    try {
      let backupData = preloadedData;
      if (!backupData) {
        const loaded = await restoreBackupFromFirestore(backupId);
        if (!loaded.ok || !loaded.backupData) {
          setNotice({ kind: 'error', text: loaded.error || 'Nu am putut citi backup-ul Firestore.' });
          return;
        }
        backupData = loaded.backupData;
      }
      const res = await authedFetch('/api/backup/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          backupData,
          ...(stagedConfirmationId ? { stagedConfirmationId } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (data?.success) {
        setPendingRestore(null);
        setNotice({ kind: 'ok', text: `Backup-ul Firestore ${backupId} a fost restaurat (setări, VIP și memorie).` });
      } else if (res.status === 409 && data?.confirmationId) {
        setPendingRestore({
          backupId,
          confirmationId: String(data.confirmationId),
          summary: String(data.summary || data.error || 'Restaurarea atinge o zonă protejată — confirmă separat.'),
          backupData,
        });
        setNotice({ kind: 'error', text: 'Confirmă separat restaurarea backup-ului mai jos.' });
      } else {
        setNotice({ kind: 'error', text: data?.error || 'Restaurarea backup-ului Firestore a eșuat.' });
      }
    } catch (e: any) {
      setNotice({ kind: 'error', text: e?.message || 'Eroare la restaurarea backup-ului din Firestore.' });
    } finally {
      setBusy('idle');
    }
  };

  const configuredCount = providers.filter((p) => p.isConfigured).length;
  const workingCount = providers.filter((p) => p.verifiedWorking).length;

  return (
    <div className="bg-[#05070B] p-5 rounded-xl border border-white/[0.08] space-y-4 lg:col-span-2">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Cloud className="w-4 h-4 text-emerald-400" />
            <span className="text-xs font-semibold text-white">
              Backup Firebase Firestore &amp; Curățare (Toți AI Global)
            </span>
          </div>
          <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">
            Copie de siguranță secundară în Firestore (fără secrete, chei API sau numere de telefon) pentru setări, toți furnizorii AI global, fișiere și memorie (cu explicații).
            Salvare automată activă: la fiecare <strong>2 ore</strong> de la pornirea aplicației.
            {(() => {
              try {
                const nextIso = localStorage.getItem('alexia_next_firestore_auto_backup_at');
                if (!nextIso) return '';
                return ` Următoarea salvare: ${formatRo(nextIso)}.`;
              } catch {
                return '';
              }
            })()}
          </p>
        </div>
        <button
          type="button"
          disabled={busy !== 'idle'}
          onClick={() => void loadFirestoreState(false, null)}
          className="h-8 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-xs text-slate-200 flex items-center gap-1.5 self-start cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${busy === 'load' ? 'animate-spin' : ''}`} />
          Verifică Firestore
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-[11px] font-mono">
        <div className="p-3 rounded-lg bg-[#0B0E14] border border-white/[0.06] flex items-center gap-2">
          {status?.ok ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
          )}
          <span className="text-slate-300 truncate">{status?.message || 'Se verifică conexiunea...'}</span>
        </div>
        <div className="p-3 rounded-lg bg-[#0B0E14] border border-white/[0.06] text-slate-300">
          AI Global sincronizați: <span className="text-white font-semibold">{providers.length}</span>{' '}
          <span className="text-emerald-400">({configuredCount} config · {workingCount} activi)</span>
        </div>
        <div className="p-3 rounded-lg bg-[#0B0E14] border border-white/[0.06] text-slate-300">
          Fișiere: <span className="text-white font-semibold">{projectFiles.length}</span> · Memorie:{' '}
          <span className="text-white font-semibold">{appMemories.length}</span> · Backup-uri:{' '}
          <span className="text-white font-semibold">{backups.length}</span>
        </div>
      </div>

      {ownerDocStatus && (
        <div
          className={`px-3.5 py-2 rounded-lg border text-[11px] flex items-center gap-2 ${
            ownerDocStatus.ok
              ? 'bg-emerald-950/30 border-emerald-500/30 text-emerald-200'
              : 'bg-amber-950/30 border-amber-500/30 text-amber-200'
          }`}
        >
          {ownerDocStatus.ok ? (
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          ) : (
            <AlertCircle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          )}
          <span>{ownerDocStatus.message}</span>
        </div>
      )}

      {notice && (
        <div
          role="status"
          className={`px-3.5 py-2.5 rounded-lg border text-xs ${
            notice.kind === 'ok'
              ? 'bg-emerald-950/35 border-emerald-500/35 text-emerald-200'
              : 'bg-red-950/35 border-red-500/35 text-red-200'
          }`}
        >
          {notice.text}
        </div>
      )}

      <div className="flex flex-wrap gap-2.5">
        <button
          type="button"
          disabled={busy !== 'idle'}
          onClick={handleSyncBackup}
          className="h-9 px-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
        >
          <Cloud className="w-3.5 h-3.5" />
          {busy === 'sync' ? 'Se salvează...' : 'Salvează Tot în Firestore (AI + Fișiere)'}
        </button>
        <button
          type="button"
          disabled={busy !== 'idle'}
          onClick={handleSyncMemoryFiles}
          className="h-9 px-3.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.12] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${busy === 'files' ? 'animate-spin' : ''}`} />
          {busy === 'files' ? 'Se sincronizează...' : 'Sincronizează fișiere & memorie'}
        </button>
        <button
          type="button"
          disabled={busy !== 'idle'}
          onClick={handleCleanup}
          className="h-9 px-3.5 rounded-xl bg-red-950/60 hover:bg-red-900/70 border border-red-500/40 text-red-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
        >
          <Trash2 className="w-3.5 h-3.5" />
          {busy === 'cleanup' ? 'Se curăță...' : 'Curăță Firestore (test & vechi)'}
        </button>
      </div>

      <div className="p-3 rounded-lg bg-[#0B0E14] border border-white/[0.06] flex flex-col sm:flex-row sm:items-center gap-2">
        <select
          aria-label="Colecție Firestore"
          value={junkCollection}
          onChange={(e) =>
            setJunkCollection(
              e.target.value as 'test' | 'owner_backups' | 'global_ai_providers' | 'project_files' | 'app_memory' | 'app_memory_files'
            )
          }
          className="h-8 px-2.5 rounded-lg bg-[#05070B] border border-white/[0.1] text-xs text-slate-200"
        >
          <option value="test">test</option>
          <option value="owner_backups">owner_backups</option>
          <option value="global_ai_providers">global_ai_providers</option>
          <option value="project_files">project_files</option>
          <option value="app_memory">app_memory</option>
          <option value="app_memory_files">app_memory_files (vechi)</option>
        </select>
        <input
          type="text"
          value={junkDocId}
          onChange={(e) => setJunkDocId(e.target.value)}
          placeholder="ID document de șters (ex: lO7aCGaOxIBfd2TtLbML)"
          className="h-8 flex-1 px-2.5 rounded-lg bg-[#05070B] border border-white/[0.1] text-xs font-mono text-slate-200"
        />
        <button
          type="button"
          disabled={busy !== 'idle' || !junkDocId.trim()}
          onClick={handleDeleteSpecific}
          className="h-8 px-3 rounded-lg bg-white/[0.06] hover:bg-red-950/60 border border-white/[0.12] hover:border-red-500/40 text-xs text-slate-200 cursor-pointer disabled:opacity-50"
        >
          Șterge ID țintit
        </button>
      </div>

      {backups.length > 0 && (
        <div className="border border-white/[0.06] rounded-xl divide-y divide-white/[0.05] overflow-hidden">
          {backups.map((b) => (
            <div key={b.id} className="px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <div className="min-w-0">
                <div className="font-mono text-slate-200 truncate">{b.id}</div>
                <div className="text-[11px] text-slate-400">
                  {formatRo(b.createdAt)} · VIP: {b.vipCount} · Memorii: {b.memoriesCount} · AI Global: {b.globalAiConfigured}/{b.globalAiTotal} ({b.globalAiWorking} activi)
                </div>
              </div>
              <div className="flex items-center gap-1.5 self-start sm:self-center">
                <button
                  type="button"
                  disabled={busy !== 'idle'}
                  onClick={() => void handleRestoreRow(b.id)}
                  className="h-7 px-2.5 rounded-lg border border-amber-500/35 bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 text-[11px] cursor-pointer disabled:opacity-50"
                >
                  Restaurează
                </button>
                <button
                  type="button"
                  disabled={busy !== 'idle'}
                  onClick={() => handleDeleteRow(b.id)}
                  onBlur={() => {
                    if (confirmDeleteId === b.id) setConfirmDeleteId(null);
                  }}
                  className={`h-7 px-2.5 rounded-lg border text-[11px] cursor-pointer disabled:opacity-50 ${
                    confirmDeleteId === b.id
                      ? 'bg-red-600 border-red-400 text-white'
                      : 'bg-white/[0.04] hover:bg-red-950/60 border-white/[0.1] text-slate-300'
                  }`}
                >
                  {confirmDeleteId === b.id ? 'Confirmă' : 'Șterge'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {pendingRestore && (
        <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/35 space-y-2 text-xs">
          <div className="font-semibold text-amber-200">Confirmare restaurare din Firestore ({pendingRestore.backupId})</div>
          <div className="text-[11px] text-amber-100/80">{pendingRestore.summary}</div>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy !== 'idle'}
              onClick={() => void handleRestoreRow(pendingRestore.backupId, pendingRestore.confirmationId, pendingRestore.backupData)}
              className="h-7 px-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] font-semibold cursor-pointer disabled:opacity-50"
            >
              Confirmă restaurarea
            </button>
            <button
              type="button"
              onClick={() => setPendingRestore(null)}
              className="h-7 px-3 rounded-lg bg-white/[0.06] text-slate-300 text-[11px] cursor-pointer"
            >
              Anulează
            </button>
          </div>
        </div>
      )}

      {(projectFiles.length > 0 || appMemories.length > 0) && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <div className="text-[11px] font-medium text-slate-400">
              Fișiere proiect (`project_files`, {projectFiles.length}):
            </div>
            <div className="max-h-48 overflow-y-auto border border-white/[0.06] rounded-xl divide-y divide-white/[0.05]">
              {projectFiles.length === 0 ? (
                <div className="px-3 py-2 text-[11px] text-slate-500">Niciun fișier sincronizat încă.</div>
              ) : (
                projectFiles.map((f) => (
                  <div key={f.entryId} className="px-3 py-2 space-y-0.5 text-[11px]">
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-mono text-slate-200 truncate">{f.path}</span>
                      <span className="font-mono text-slate-500 shrink-0">{Math.round(f.sizeBytes / 1024)} KB</span>
                    </div>
                    {f.explanation && <div className="text-slate-400 leading-snug">{f.explanation}</div>}
                  </div>
                ))
              )}
            </div>
          </div>
          <div className="space-y-1.5">
            <div className="text-[11px] font-medium text-slate-400">
              Memorie aplicație (`app_memory`, {appMemories.length}):
            </div>
            <div className="max-h-48 overflow-y-auto border border-white/[0.06] rounded-xl divide-y divide-white/[0.05]">
              {appMemories.length === 0 ? (
                <div className="px-3 py-2 text-[11px] text-slate-500">Nicio intrare de memorie sincronizată încă.</div>
              ) : (
                appMemories.map((m) => (
                  <div key={m.entryId} className="px-3 py-2 space-y-0.5 text-[11px]">
                    <div className="font-mono text-emerald-300 truncate">{m.label}</div>
                    {m.explanation && <div className="text-slate-300 leading-snug">{m.explanation}</div>}
                    <div className="text-slate-500 truncate">{m.excerpt}</div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {hasMore && (
        <button
          type="button"
          disabled={busy !== 'idle'}
          onClick={() => void loadFirestoreState(true, lastDoc)}
          className="h-8 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-xs text-slate-200 cursor-pointer disabled:opacity-50"
        >
          Încarcă mai multe backup-uri
        </button>
      )}
    </div>
  );
}
