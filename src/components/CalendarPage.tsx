import React, { useState, useEffect } from 'react';
import { authedFetch } from '../lib/authedFetch';

export interface CalendarEvent {
  id: string;
  title: string;
  dateStr: string; // YYYY-MM-DD
  timeStr: string; // HH:MM
  note: string;
  reminderMinutesBefore: number;
  ownerUid?: string;
  createdAt: string;
}

export function CalendarPage() {
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [selectedDate, setSelectedDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [title, setTitle] = useState('');
  const [time, setTime] = useState('10:00');
  const [note, setNote] = useState('');
  const [reminder, setReminder] = useState(15);
  const [notice, setNotice] = useState<string | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  const loadEvents = async () => {
    try {
      const res = await authedFetch('/api/calendar/events');
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.events)) {
          setEvents(data.events);
        }
      }
    } catch {
      // fallback to localStorage
      try {
        const local = localStorage.getItem('alexia_calendar_events_v1');
        if (local) setEvents(JSON.parse(local));
      } catch {}
    }
  };

  useEffect(() => {
    void loadEvents();
  }, []);

  const saveEvents = async (next: CalendarEvent[]) => {
    setEvents(next);
    try {
      localStorage.setItem('alexia_calendar_events_v1', JSON.stringify(next));
      await authedFetch('/api/calendar/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ events: next }),
      });
    } catch {}
  };

  const handleAddEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !selectedDate) return;
    const newEv: CalendarEvent = {
      id: `ev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: title.trim(),
      dateStr: selectedDate,
      timeStr: time || '10:00',
      note: note.trim(),
      reminderMinutesBefore: Number(reminder) || 15,
      createdAt: new Date().toISOString(),
    };
    const updated = [newEv, ...events];
    await saveEvents(updated);
    setTitle('');
    setNote('');
    setNotice(`✅ Eveniment "${newEv.title}" adăugat pentru ${selectedDate} la ${newEv.timeStr}.`);
  };

  const handleDeleteEvent = async (id: string) => {
    const updated = events.filter((ev) => ev.id !== id);
    await saveEvents(updated);
    setDeleteConfirmId(null);
    setNotice('🗑️ Eveniment șters cu confirmare.');
  };

  // Generate current month days
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();
  const firstDayIndex = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const monthNamesRo = ['Ianuarie', 'Februarie', 'Martie', 'Aprilie', 'Mai', 'Iunie', 'Iulie', 'August', 'Septembrie', 'Octombrie', 'Noiembrie', 'Decembrie'];

  return (
    <div className="bg-[#0B0E14] text-[#E5E7EB] p-4 sm:p-6 md:p-7 rounded-2xl border border-white/[0.08] space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 pb-5 border-b border-white/[0.08]">
        <div>
          <div className="flex items-center gap-2.5">
            <span className="text-2xl">🗓️</span>
            <h2 className="font-display text-lg sm:text-xl font-bold text-white">
              Calendar Privat &amp; Memento-uri
            </h2>
          </div>
          <p className="text-xs text-slate-400 mt-1 max-w-xl leading-relaxed">
            Calendar complet lunar, gestionare evenimente per zi, ore, notițe și memento-uri cu salvare persistentă.
          </p>
        </div>
        <div className="bg-[#05070B] px-3 py-1.5 rounded-xl border border-white/[0.1] text-xs font-mono">
          Total evenimente: <strong className="text-emerald-400">{events.length}</strong>
        </div>
      </div>

      {notice && (
        <div className="p-3 bg-[#05070B] border border-emerald-500/35 rounded-xl text-xs text-emerald-200 flex justify-between items-center">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="text-slate-400 hover:text-white cursor-pointer ml-3">✕</button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Month Grid */}
        <div className="lg:col-span-7 bg-[#05070B] p-5 rounded-2xl border border-white/[0.08] space-y-4">
          <div className="flex justify-between items-center text-sm font-bold text-white">
            <span>{monthNamesRo[month]} {year}</span>
            <span className="text-xs font-mono text-slate-400">Selectează o zi pentru a adăuga evenimente</span>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center font-mono text-xs text-slate-400 pb-2 border-b border-white/[0.06]">
            <span>Du</span><span>Lu</span><span>Ma</span><span>Mi</span><span>Jo</span><span>Vi</span><span>Sâ</span>
          </div>

          <div className="grid grid-cols-7 gap-1">
            {Array.from({ length: (firstDayIndex + 6) % 7 }).map((_, i) => (
              <div key={`empty-${i}`} className="h-20 bg-transparent" />
            ))}
            {Array.from({ length: daysInMonth }).map((_, i) => {
              const dayNum = i + 1;
              const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
              const dayEvents = events.filter((ev) => ev.dateStr === dateStr);
              const isSelected = selectedDate === dateStr;
              const isToday = dateStr === new Date().toISOString().slice(0, 10);

              return (
                <div
                  key={dateStr}
                  onClick={() => setSelectedDate(dateStr)}
                  className={`h-20 p-1.5 rounded-xl border cursor-pointer flex flex-col justify-between transition-all ${
                    isSelected
                      ? 'bg-emerald-500/20 border-emerald-500'
                      : isToday
                      ? 'bg-blue-500/10 border-blue-500/40'
                      : 'bg-[#0B0E14] border-white/[0.06] hover:border-white/[0.15]'
                  }`}
                >
                  <div className="flex justify-between items-center text-xs font-mono">
                    <span className={isToday ? 'text-blue-400 font-bold' : 'text-slate-300'}>{dayNum}</span>
                    {dayEvents.length > 0 && (
                      <span className="w-2 h-2 rounded-full bg-emerald-400" title={`${dayEvents.length} evenimente`} />
                    )}
                  </div>
                  <div className="space-y-0.5 overflow-hidden">
                    {dayEvents.slice(0, 2).map((ev) => (
                      <div key={ev.id} className="text-[9px] bg-white/[0.08] px-1 rounded truncate text-slate-200">
                        {ev.timeStr} {ev.title}
                      </div>
                    ))}
                    {dayEvents.length > 2 && (
                      <div className="text-[8px] text-slate-400">+{dayEvents.length - 2} altele</div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right: Add Event Form & Selected Day Events */}
        <div className="lg:col-span-5 space-y-6">
          <div className="bg-[#05070B] p-5 rounded-2xl border border-white/[0.08] space-y-4">
            <h3 className="text-sm font-bold text-white">Adaugă Eveniment / Memento ({selectedDate})</h3>
            <form onSubmit={handleAddEvent} className="space-y-3">
              <div>
                <label className="block text-[11px] font-mono text-slate-400 mb-1">Titlu Eveniment</label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Ex: Întâlnire contabilitate / Revizie server..."
                  className="w-full h-10 px-3 bg-[#0B0E14] border border-white/[0.12] rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-mono text-slate-400 mb-1">Oră</label>
                  <input
                    type="time"
                    value={time}
                    onChange={(e) => setTime(e.target.value)}
                    className="w-full h-10 px-3 bg-[#0B0E14] border border-white/[0.12] rounded-xl text-xs text-white focus:outline-none focus:border-emerald-500"
                    required
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-mono text-slate-400 mb-1">Memento înainte</label>
                  <select
                    value={reminder}
                    onChange={(e) => setReminder(Number(e.target.value))}
                    className="w-full h-10 px-3 bg-[#0B0E14] border border-white/[0.12] rounded-xl text-xs text-white focus:outline-none focus:border-emerald-500"
                  >
                    <option value={5}>5 minute</option>
                    <option value={15}>15 minute</option>
                    <option value={30}>30 minute</option>
                    <option value={60}>1 oră</option>
                    <option value={1440}>1 zi</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-mono text-slate-400 mb-1">Notă / Detalii</label>
                <textarea
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Detalii opționale despre eveniment..."
                  className="w-full h-20 px-3 py-2 bg-[#0B0E14] border border-white/[0.12] rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500 resize-none"
                />
              </div>

              <button
                type="submit"
                className="w-full h-10 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold rounded-xl text-xs transition-colors cursor-pointer shadow"
              >
                Salvează Eveniment
              </button>
            </form>
          </div>

          {/* Selected Day Events List */}
          <div className="bg-[#05070B] p-5 rounded-2xl border border-white/[0.08] space-y-3">
            <div className="flex justify-between items-center text-xs font-semibold text-white">
              <span>Evenimente pentru {selectedDate}</span>
              <span className="font-mono text-slate-400">{events.filter((ev) => ev.dateStr === selectedDate).length}</span>
            </div>

            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
              {events.filter((ev) => ev.dateStr === selectedDate).length === 0 ? (
                <div className="text-xs text-slate-500 py-4 text-center">Niciun eveniment programat pentru această zi.</div>
              ) : (
                events
                  .filter((ev) => ev.dateStr === selectedDate)
                  .map((ev) => (
                    <div key={ev.id} className="p-3 bg-[#0B0E14] rounded-xl border border-white/[0.06] space-y-1.5">
                      <div className="flex justify-between items-start gap-2">
                        <div>
                          <div className="text-xs font-bold text-white">{ev.title}</div>
                          <div className="text-[10px] font-mono text-emerald-400">🕒 {ev.timeStr} · Memento: {ev.reminderMinutesBefore}m înainte</div>
                        </div>
                        {deleteConfirmId === ev.id ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleDeleteEvent(ev.id)}
                              className="px-2 py-1 bg-red-500 hover:bg-red-400 text-white rounded text-[10px] font-semibold cursor-pointer"
                            >
                              Sigur ștergi?
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteConfirmId(null)}
                              className="px-2 py-1 bg-white/[0.08] text-slate-300 rounded text-[10px] cursor-pointer"
                            >
                              Nu
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setDeleteConfirmId(ev.id)}
                            className="text-slate-400 hover:text-red-400 text-xs cursor-pointer p-1"
                            title="Șterge eveniment"
                          >
                            🗑️
                          </button>
                        )}
                      </div>
                      {ev.note && <p className="text-[11px] text-slate-300 leading-relaxed">{ev.note}</p>}
                    </div>
                  ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
