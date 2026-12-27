import React, { useEffect, useState, useCallback } from 'react';
import { authedFetch } from '../lib/authedFetch.ts';

interface MaterialRow {
  id: string;
  name: string;
  quantity: string;
  unit: string;
}

interface ReportPhoto {
  id: string;
  caption: string;
  mimeType: string;
  dataUrl: string;
}

interface ElectricianReport {
  id: string;
  number: number;
  date: string;
  beneficiary: string;
  location: string;
  workers: string[];
  startTime: string;
  endTime: string;
  preparedBy: string;
  materials: MaterialRow[];
  observations: string;
  photos: ReportPhoto[];
}

export function ElectricianReportPanel() {
  const [reports, setReports] = useState<ElectricianReport[]>([]);
  const [active, setActive] = useState<ElectricianReport | null>(null);
  const [whatsappText, setWhatsappText] = useState<string>('');
  const [showList, setShowList] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [noticeIsError, setNoticeIsError] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Quick form inputs for editing
  const [workersText, setWorkersText] = useState('');
  const [newMatName, setNewMatName] = useState('');
  const [newMatQty, setNewMatQty] = useState('1');
  const [newMatUnit, setNewMatUnit] = useState('buc');

  const loadReports = useCallback(async () => {
    try {
      const res = await authedFetch('/api/reports');
      if (res.ok) {
        const d = await res.json();
        setReports(Array.isArray(d.reports) ? d.reports : []);
      }
    } catch {}
  }, []);

  useEffect(() => {
    void loadReports();
  }, [loadReports]);

  const openReport = async (id: string) => {
    setNotice(null);
    setConfirmDeleteId(null);
    const res = await authedFetch(`/api/reports/${encodeURIComponent(id)}`);
    if (res.ok) {
      const d = await res.json();
      setActive(d.report);
      setWorkersText((d.report.workers || []).join('\n'));
      setWhatsappText(d.whatsappText || '');
      setShowList(false);
    }
  };

  const CREATE_KEY_STORAGE = 'alexia_report_pending_create_key_v1';
  const PHOTO_KEY_STORAGE = 'alexia_report_pending_photo_keys_v1';
  const IDEMPOTENCY_KEY_TTL_MS = 24 * 60 * 60 * 1000;
  const createKeyRef = React.useRef<string | null>(null);
  const photoKeyMapRef = React.useRef<Record<string, string>>({});

  const readStoredCreateKey = (): string | null => {
    if (createKeyRef.current) return createKeyRef.current;
    try {
      const raw = typeof window !== 'undefined' ? window.localStorage?.getItem(CREATE_KEY_STORAGE) : null;
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed.key === 'string' && typeof parsed.expiresAt === 'number') {
          if (parsed.expiresAt > Date.now()) {
            createKeyRef.current = parsed.key;
            return parsed.key;
          }
          window.localStorage?.removeItem(CREATE_KEY_STORAGE);
        }
      }
    } catch {}
    return null;
  };
  const writeStoredCreateKey = (key: string | null) => {
    createKeyRef.current = key;
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        if (key) {
          window.localStorage.setItem(
            CREATE_KEY_STORAGE,
            JSON.stringify({ key, expiresAt: Date.now() + IDEMPOTENCY_KEY_TTL_MS })
          );
        } else {
          window.localStorage.removeItem(CREATE_KEY_STORAGE);
        }
      }
    } catch {}
  };
  const readStoredPhotoKeys = (): Record<string, string> => {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const raw = window.localStorage.getItem(PHOTO_KEY_STORAGE);
        if (raw) {
          const parsed = JSON.parse(raw);
          const now = Date.now();
          if (parsed && typeof parsed === 'object' && typeof parsed.expiresAt === 'number' && parsed.map && typeof parsed.map === 'object') {
            if (parsed.expiresAt > now) {
              photoKeyMapRef.current = { ...parsed.map, ...photoKeyMapRef.current };
            } else {
              window.localStorage.removeItem(PHOTO_KEY_STORAGE);
            }
          } else {
            window.localStorage.removeItem(PHOTO_KEY_STORAGE);
          }
        }
      }
    } catch {}
    return photoKeyMapRef.current;
  };
  const writeStoredPhotoKeys = (map: Record<string, string>) => {
    photoKeyMapRef.current = map;
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        if (Object.keys(map).length > 0) {
          window.localStorage.setItem(
            PHOTO_KEY_STORAGE,
            JSON.stringify({ map, expiresAt: Date.now() + IDEMPOTENCY_KEY_TTL_MS })
          );
        } else {
          window.localStorage.removeItem(PHOTO_KEY_STORAGE);
        }
      }
    } catch {}
  };

  const handleCreate = async () => {
    setBusy(true);
    setNotice(null);
    setNoticeIsError(false);
    const idempotencyKey =
      readStoredCreateKey() || `rep-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    writeStoredCreateKey(idempotencyKey);
    try {
      const res = await authedFetch('/api/reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idempotencyKey }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.report) {
        setNoticeIsError(true);
        setNotice(d.error || 'Eroare la crearea raportului în baza de date.');
        return;
      }
      writeStoredCreateKey(null);
      setActive(d.report);
      setWorkersText('');
      setWhatsappText(d.whatsappText || '');
      setShowList(false);
      await loadReports();
      setNotice(
        d.deduplicated
          ? `Raport #${d.report.number} recuperat fără duplicat.`
          : `Raport #${d.report.number} creat (data automată azi).`
      );
    } catch {
      setNoticeIsError(true);
      setNotice('Eroare rețea la crearea raportului.');
    } finally {
      setBusy(false);
    }
  };

  const handleSave = async () => {
    if (!active) return;
    setBusy(true);
    setNotice(null);
    setNoticeIsError(false);
    try {
      const workers = workersText
        .split(/\r?\n/)
        .map((w) => w.trim())
        .filter(Boolean);
      const res = await authedFetch(`/api/reports/${encodeURIComponent(active.id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          date: active.date,
          beneficiary: active.beneficiary,
          location: active.location,
          workers,
          startTime: active.startTime,
          endTime: active.endTime,
          preparedBy: active.preparedBy,
          observations: active.observations,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.report) {
        setNoticeIsError(true);
        setNotice(d.error || 'Eroare la salvarea raportului în baza de date.');
        return;
      }
      setActive(d.report);
      setWhatsappText(d.whatsappText || '');
      await loadReports();
      setNotice('Raport salvat în baza de date (secrete mascate automat).');
    } catch {
      setNoticeIsError(true);
      setNotice('Eroare rețea la salvarea raportului.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddMaterial = async () => {
    if (!active || !newMatName.trim()) return;
    setNoticeIsError(false);
    try {
      const res = await authedFetch(`/api/reports/${encodeURIComponent(active.id)}/materials`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newMatName.trim(), quantity: newMatQty.trim() || '1', unit: newMatUnit.trim() || 'buc' }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.report) {
        setNoticeIsError(true);
        setNotice(d.error || 'Eroare la salvarea materialului în baza de date.');
        return;
      }
      setActive(d.report);
      setWhatsappText(d.whatsappText || '');
      setNewMatName('');
      setNewMatQty('1');
      await loadReports();
    } catch {
      setNoticeIsError(true);
      setNotice('Eroare rețea la adăugarea materialului.');
    }
  };

  const handleDeleteMaterial = async (matId: string) => {
    if (!active) return;
    setNoticeIsError(false);
    try {
      const res = await authedFetch(`/api/reports/${encodeURIComponent(active.id)}/materials/${encodeURIComponent(matId)}`, {
        method: 'DELETE',
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.report) {
        setNoticeIsError(true);
        setNotice(d.error || 'Eroare la ștergerea materialului din baza de date.');
        return;
      }
      setActive(d.report);
      setWhatsappText(d.whatsappText || '');
      await loadReports();
    } catch {
      setNoticeIsError(true);
      setNotice('Eroare rețea la ștergerea materialului.');
    }
  };

  const handleAttachPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!active || !e.target.files?.[0]) return;
    const file = e.target.files[0];
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl.startsWith('data:image/')) {
        setNoticeIsError(true);
        setNotice('Fișier invalid: selectează o imagine (JPEG/PNG/WebP).');
        return;
      }
      setNoticeIsError(false);
      const sig = `${active.id}:${file.name}:${file.size}:${file.lastModified}`;
      const existingPhotoMap = { ...readStoredPhotoKeys() };
      const idempotencyKey =
        existingPhotoMap[sig] || `ph-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      existingPhotoMap[sig] = idempotencyKey;
      writeStoredPhotoKeys(existingPhotoMap);
      try {
        const res = await authedFetch(`/api/reports/${encodeURIComponent(active.id)}/photos`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ caption: file.name, mimeType: file.type || 'image/jpeg', dataUrl, idempotencyKey }),
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok || !d.report) {
          setNoticeIsError(true);
          setNotice(d.error || 'Eroare la salvarea pozei în baza de date.');
          return;
        }
        const clearedMap = { ...readStoredPhotoKeys() };
        delete clearedMap[sig];
        writeStoredPhotoKeys(clearedMap);
        setActive(d.report);
        if (typeof d.whatsappText === 'string') setWhatsappText(d.whatsappText);
        await loadReports();
        setNotice(
          d.deduplicated
            ? 'Poză deja atașată (evitat duplicat).'
            : d.persistOk === false
            ? 'Poză atașată doar local (verifică baza de date).'
            : 'Poză atașată raportului.'
        );
      } catch {
        setNoticeIsError(true);
        setNotice('Eroare rețea la atașarea pozei.');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleDeleteReport = async (id: string) => {
    setNoticeIsError(false);
    try {
      const res = await authedFetch(`/api/reports/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmed: true }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNoticeIsError(true);
        setNotice(d.error || 'Eroare la ștergerea raportului din baza de date.');
        return;
      }
      setConfirmDeleteId(null);
      if (active?.id === id) {
        setActive(null);
        setShowList(true);
      }
      await loadReports();
      setNotice('Raport șters cu confirmare.');
    } catch {
      setNoticeIsError(true);
      setNotice('Eroare rețea la ștergerea raportului.');
    }
  };

  const handleCopyWhatsApp = async () => {
    if (!whatsappText) return;
    try {
      await navigator.clipboard.writeText(whatsappText);
      setNotice('Textul pentru WhatsApp a fost copiat.');
    } catch {
      setNotice('Nu s-a putut copia automat; selectează textul din casetă.');
    }
  };

  const handlePrint = () => {
    if (!active) return;
    if (showList) {
      setShowList(false);
      setTimeout(() => window.print(), 80);
      return;
    }
    window.print();
  };

  return (
    <div className={`p-4 rounded-2xl bg-[#111620] border border-white/[0.08] space-y-3 ${active && !showList ? 'electrician-print-root' : ''} print:bg-white print:text-black print:border-none print:p-2`}>
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <div>
          <h3 className="text-sm font-bold text-white">Raport Zilnic de Electrician</h3>
          <p className="text-[11px] text-slate-400">
            Salvat în baza de date (rămâne după restart), fără secrete, cu print/PDF pe o pagină și text pentru WhatsApp.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleCreate()}
            className="h-8 px-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold cursor-pointer disabled:opacity-50"
          >
            Raport nou
          </button>
          <button
            type="button"
            onClick={() => {
              setShowList(true);
              void loadReports();
            }}
            className="h-8 px-3 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] border border-white/[0.12] text-white text-xs font-semibold cursor-pointer"
          >
            Lista rapoartelor ({reports.length})
          </button>
          {active && (
            <>
              <button
                type="button"
                onClick={handlePrint}
                className="h-8 px-3 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/40 text-sky-200 text-xs font-semibold cursor-pointer"
              >
                Print / PDF
              </button>
              <button
                type="button"
                onClick={() => void handleCopyWhatsApp()}
                className="h-8 px-3 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-200 text-xs font-semibold cursor-pointer"
              >
                Copiază text WhatsApp
              </button>
            </>
          )}
        </div>
      </div>

      {notice && (
        <div
          className={`p-2 rounded-lg bg-[#0B0E14] border text-xs print:hidden ${
            noticeIsError ? 'border-rose-500/40 text-rose-300' : 'border-white/[0.06] text-emerald-300'
          }`}
        >
          {notice}
        </div>
      )}

      {showList ? (
        <div className="space-y-1.5 max-h-60 overflow-y-auto print:hidden">
          {reports.length === 0 ? (
            <div className="text-xs text-slate-400 py-2">Niciun raport salvat încă. Apasă „Raport nou”.</div>
          ) : (
            reports.map((r) => (
              <div
                key={r.id}
                className="p-2.5 rounded-xl bg-[#0B0E14] border border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="text-slate-200">
                  <span className="font-bold text-emerald-400">#{r.number}</span> · {r.date} · {r.beneficiary || 'fără beneficiar'} ·{' '}
                  {r.location || 'fără locație'} ({r.materials.length} materiale, {r.photos.length} poze)
                </div>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => void openReport(r.id)}
                    className="h-7 px-2.5 rounded bg-white/[0.08] hover:bg-white/[0.15] text-white cursor-pointer"
                  >
                    Deschide
                  </button>
                  {confirmDeleteId === r.id ? (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleDeleteReport(r.id)}
                        className="h-7 px-2.5 rounded bg-rose-600 text-white font-bold cursor-pointer"
                      >
                        Confirmă ștergerea
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="h-7 px-2 rounded bg-white/[0.08] text-slate-300 cursor-pointer"
                      >
                        Anulează
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(r.id)}
                      className="h-7 px-2.5 rounded bg-rose-500/20 text-rose-300 cursor-pointer"
                    >
                      Șterge
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      ) : active ? (
        <div className="space-y-3 text-xs">
          <div className="text-sm font-bold text-white print:text-black">
            Raport Zilnic Electrician #{active.number} — {active.date}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            <label className="space-y-1">
              <span className="text-slate-400 print:text-black">Data</span>
              <input
                type="date"
                value={active.date}
                onChange={(e) => setActive({ ...active, date: e.target.value })}
                className="w-full h-8 px-2 rounded-lg bg-[#0B0E14] border border-white/[0.1] text-white print:bg-white print:text-black"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400 print:text-black">Beneficiar</span>
              <input
                value={active.beneficiary}
                onChange={(e) => setActive({ ...active, beneficiary: e.target.value })}
                className="w-full h-8 px-2 rounded-lg bg-[#0B0E14] border border-white/[0.1] text-white print:bg-white print:text-black"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400 print:text-black">Locație</span>
              <input
                value={active.location}
                onChange={(e) => setActive({ ...active, location: e.target.value })}
                className="w-full h-8 px-2 rounded-lg bg-[#0B0E14] border border-white/[0.1] text-white print:bg-white print:text-black"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400 print:text-black">Ora început</span>
              <input
                value={active.startTime}
                onChange={(e) => setActive({ ...active, startTime: e.target.value })}
                placeholder="08:00"
                className="w-full h-8 px-2 rounded-lg bg-[#0B0E14] border border-white/[0.1] text-white print:bg-white print:text-black"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400 print:text-black">Ora sfârșit</span>
              <input
                value={active.endTime}
                onChange={(e) => setActive({ ...active, endTime: e.target.value })}
                placeholder="16:30"
                className="w-full h-8 px-2 rounded-lg bg-[#0B0E14] border border-white/[0.1] text-white print:bg-white print:text-black"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400 print:text-black">Întocmit de</span>
              <input
                value={active.preparedBy}
                onChange={(e) => setActive({ ...active, preparedBy: e.target.value })}
                className="w-full h-8 px-2 rounded-lg bg-[#0B0E14] border border-white/[0.1] text-white print:bg-white print:text-black"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            <label className="space-y-1">
              <span className="text-slate-400 print:text-black">Lucrători (unul pe rând)</span>
              <textarea
                rows={3}
                value={workersText}
                onChange={(e) => setWorkersText(e.target.value)}
                placeholder={'Ion Popescu\nVasile Ionescu'}
                className="w-full p-2 rounded-lg bg-[#0B0E14] border border-white/[0.1] text-white print:bg-white print:text-black"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400 print:text-black">Observații</span>
              <textarea
                rows={3}
                value={active.observations}
                onChange={(e) => setActive({ ...active, observations: e.target.value })}
                className="w-full p-2 rounded-lg bg-[#0B0E14] border border-white/[0.1] text-white print:bg-white print:text-black"
              />
            </label>
          </div>

          <div className="space-y-1.5">
            <div className="text-slate-300 font-semibold print:text-black">Materiale folosite</div>
            {active.materials.length > 0 && (
              <div className="space-y-1">
                {active.materials.map((m) => (
                  <div key={m.id} className="flex items-center justify-between px-2.5 py-1.5 rounded bg-[#0B0E14] border border-white/[0.06] print:bg-white print:border-gray-300">
                    <span>
                      {m.name} — <strong>{m.quantity}</strong> {m.unit}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleDeleteMaterial(m.id)}
                      className="text-rose-300 hover:text-rose-200 cursor-pointer print:hidden"
                    >
                      Șterge
                    </button>
                  </div>
                ))}
              </div>
            )}
            <div className="flex flex-wrap gap-2 print:hidden">
              <input
                value={newMatName}
                onChange={(e) => setNewMatName(e.target.value)}
                placeholder="Material (ex: cablu CYABY 3x2.5)"
                className="flex-1 min-w-[160px] h-8 px-2 rounded-lg bg-[#0B0E14] border border-white/[0.1] text-white"
              />
              <input
                value={newMatQty}
                onChange={(e) => setNewMatQty(e.target.value)}
                placeholder="Cant."
                className="w-20 h-8 px-2 rounded-lg bg-[#0B0E14] border border-white/[0.1] text-white"
              />
              <input
                value={newMatUnit}
                onChange={(e) => setNewMatUnit(e.target.value)}
                placeholder="Unit."
                className="w-20 h-8 px-2 rounded-lg bg-[#0B0E14] border border-white/[0.1] text-white"
              />
              <button
                type="button"
                onClick={() => void handleAddMaterial()}
                className="h-8 px-3 rounded-lg bg-white/[0.1] hover:bg-white/[0.2] text-white font-semibold cursor-pointer"
              >
                Adaugă material
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-slate-300 font-semibold print:text-black">Poze atașate ({active.photos.length})</span>
              <label className="h-7 px-2.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] text-white flex items-center cursor-pointer print:hidden">
                + Atașează poză
                <input type="file" accept="image/*" onChange={(e) => void handleAttachPhoto(e)} className="hidden" />
              </label>
            </div>
            {active.photos.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {active.photos.map((p) => (
                  <div key={p.id} className="rounded-lg overflow-hidden border border-white/[0.08] bg-[#0B0E14]">
                    <img src={p.dataUrl} alt={p.caption || 'Poză raport'} className="w-full h-24 object-cover" />
                    <div className="p-1 text-[10px] text-slate-400 truncate">{p.caption || 'Poză'}</div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-2 print:hidden">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSave()}
              className="h-8 px-4 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold cursor-pointer disabled:opacity-50"
            >
              Salvează modificările
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
