import React, { useState, useEffect } from 'react';
import { authedFetch } from '../lib/authedFetch';

export interface CalendarEvent {
  id: string;
  title: string;
  dateStr: string; // YYYY-MM-DD
  timeStr: string; // HH:MM
  note: string;
  reminderMinutesBefore: number;
  type?: 'event' | 'birthday' | 'orthodox';
  createdAt: string;
}

export interface BirthdayItem {
  id: string;
  name: string;
  dateStr: string; // MM-DD or YYYY-MM-DD
  relation?: string;
}

// Orthodox Feast data provider (Romanian Orthodox / New Style & Russian Orthodox / Old Style)
const ORTHODOX_FEASTS_RO: Record<string, string> = {
  '01-01': 'Sf. Vasile cel Mare / Anul Nou',
  '01-06': 'Botezul Domnului (Boboteaza)',
  '01-07': 'Soborul Sf. Prooroc Ioan Botezătorul',
  '01-30': 'Sfinții Trei Ierarhi (Vasile, Grigore, Ioan)',
  '02-02': 'Întâmpinarea Domnului',
  '03-25': 'Buna Vestire',
  '04-23': 'Sf. Mare Mucenic Gheorghe',
  '05-21': 'Sfinții Împărați Constantin și Elena',
  '06-29': 'Sfinții Apostoli Petru și Pavel',
  '08-06': 'Schimbarea la Față a Domnului',
  '08-15': 'Adormirea Maicii Domnului (Sf. Maria)',
  '09-08': 'Nașterea Maicii Domnului',
  '09-14': 'Înălțarea Sfintei Cruci',
  '10-14': 'Sf. Cuvioasă Parascheva',
  '11-21': 'Intrarea în Biserică a Maicii Domnului',
  '11-30': 'Sf. Apostol Andrei, Ocrotitorul României',
  '12-06': 'Sf. Ierarh Nicolae',
  '12-25': 'Nașterea Domnului (Crăciunul)',
  '12-26': 'Soborul Maicii Domnului',
  '12-27': 'Sf. Apostol și Arhidiacon Ștefan',
};

// Russian Orthodox (Old Style - 13 days later for fixed feasts)
const ORTHODOX_FEASTS_RU: Record<string, string> = {
  '01-14': 'Crăciunul / Nașterea Domnului (Stil Vechi)',
  '01-19': 'Botezul Domnului / Boboteaza (Stil Vechi)',
  '02-15': 'Întâmpinarea Domnului (Stil Vechi)',
  '04-07': 'Buna Vestire (Stil Vechi)',
  '05-06': 'Sf. Gheorghe (Stil Vechi)',
  '06-03': 'Sf. Împărați Constantin și Elena (Stil Vechi)',
  '07-12': 'Sfinții Apostoli Petru și Pavel (Stil Vechi)',
  '08-19': 'Schimbarea la Față (Stil Vechi)',
  '08-28': 'Adormirea Maicii Domnului (Stil Vechi)',
  '09-21': 'Nașterea Maicii Domnului (Stil Vechi)',
  '09-27': 'Înălțarea Sfintei Cruci (Stil Vechi)',
  '10-14': 'Acoperământul Maicii Domnului (Stil Vechi)',
  '12-19': 'Sf. Nicolae (Stil Vechi)',
};

export function CalendarPage() {
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [birthdays, setBirthdays] = useState<BirthdayItem[]>([]);
  const [activeSubTab, setActiveSubTab] = useState<'calendar' | 'birthdays' | 'orthodox'>('calendar');
  const [selectedDate, setSelectedDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [title, setTitle] = useState('');
  const [time, setTime] = useState('10:00');
  const [note, setNote] = useState('');
  const [reminder, setReminder] = useState(15);
  
  // Birthday form state
  const [bName, setBName] = useState('');
  const [bDate, setBDate] = useState('2000-01-01');
  const [bRelation, setBRelation] = useState('');

  const [notice, setNotice] = useState<string | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  const loadAll = async () => {
    try {
      const res = await authedFetch('/api/calendar/events');
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.events)) setEvents(data.events);
        if (Array.isArray(data.birthdays)) setBirthdays(data.birthdays);
      }
    } catch {
      try {
        const localEv = localStorage.getItem('alexia_calendar_events_v2');
        const localB = localStorage.getItem('alexia_birthdays_v1');
        if (localEv) setEvents(JSON.parse(localEv));
        if (localB) setBirthdays(JSON.parse(localB));
      } catch {}
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const saveEvents = async (next: CalendarEvent[]) => {
    setEvents(next);
    try {
      localStorage.setItem('alexia_calendar_events_v2', JSON.stringify(next));
      await authedFetch('/api/calendar/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ events: next, birthdays }),
      });
    } catch {}
  };

  const saveBirthdays = async (next: BirthdayItem[]) => {
    setBirthdays(next);
    try {
      localStorage.setItem('alexia_birthdays_v1', JSON.stringify(next));
      await authedFetch('/api/calendar/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ events, birthdays: next }),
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
      type: 'event',
      createdAt: new Date().toISOString(),
    };
    const updated = [newEv, ...events];
    await saveEvents(updated);
    setTitle('');
    setNote('');
    setNotice(`✅ Eveniment "${newEv.title}" adăugat pentru ${selectedDate}.`);
  };

  const handleAddBirthday = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bName.trim() || !bDate) return;
    const newB: BirthdayItem = {
      id: `b-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: bName.trim(),
      dateStr: bDate, // YYYY-MM-DD
      relation: bRelation.trim() || 'Prieten / Familie',
    };
    const updated = [newB, ...birthdays];
    await saveBirthdays(updated);
    setBName('');
    setBRelation('');
    setNotice(`🎂 Zi de naștere adăugată pentru ${newB.name}!`);
  };

  const handleDeleteEvent = async (id: string) => {
    const updated = events.filter((ev) => ev.id !== id);
    await saveEvents(updated);
    setDeleteConfirmId(null);
    setNotice('🗑️ Eveniment șters cu confirmare.');
  };

  const handleDeleteBirthday = async (id: string) => {
    const updated = birthdays.filter((b) => b.id !== id);
    await saveBirthdays(updated);
    setDeleteConfirmId(null);
    setNotice('🗑️ Zi de naștere ștearsă.');
  };

  // Convert birthdays into virtual calendar events for display
  const allEventsForDate = (dateStr: string) => {
    const regular = events.filter((ev) => ev.dateStr === dateStr);
    const mmDd = dateStr.slice(5, 10); // MM-DD
    const matchedBirthdays = birthdays.filter((b) => {
      const bMmDd = b.dateStr.length >= 10 ? b.dateStr.slice(5, 10) : b.dateStr;
      return bMmDd === mmDd;
    }).map((b): CalendarEvent => ({
      id: `virtual-b-${b.id}`,
      title: `🎂 Zi de naștere: ${b.name} (${b.relation || 'Familie'})`,
      dateStr,
      timeStr: '09:00',
      note: `Aniversare pentru ${b.name}`,
      reminderMinutesBefore: 60,
      type: 'birthday',
      createdAt: b.dateStr,
    }));

    const roFeast = ORTHODOX_FEASTS_RO[mmDd] ? [{
      id: `virtual-ro-${mmDd}`,
      title: `⛪ [RO] ${ORTHODOX_FEASTS_RO[mmDd]}`,
      dateStr,
      timeStr: '08:00',
      note: 'Sărbătoare în Calendarul Creștin Ortodox (Român)',
      reminderMinutesBefore: 0,
      type: 'orthodox' as const,
      createdAt: dateStr,
    }] : [];

    const ruFeast = ORTHODOX_FEASTS_RU[mmDd] ? [{
      id: `virtual-ru-${mmDd}`,
      title: `⛪ [RU] ${ORTHODOX_FEASTS_RU[mmDd]}`,
      dateStr,
      timeStr: '08:00',
      note: 'Sărbătoare în Calendarul Rus (Stil Vechi)',
      reminderMinutesBefore: 0,
      type: 'orthodox' as const,
      createdAt: dateStr,
    }] : [];

    return [...regular, ...matchedBirthdays, ...roFeast, ...ruFeast];
  };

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
              Calendar Creștin Ortodox, Rus &amp; Zile de Naștere
            </h2>
          </div>
          <p className="text-xs text-slate-400 mt-1 max-w-xl leading-relaxed">
            Sincronizare completă a sărbătorilor ortodoxe române și rusești (stil vechi), gestionare zile de naștere și evenimente personale.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveSubTab('calendar')}
            className={`h-9 px-3.5 rounded-xl text-xs font-semibold cursor-pointer ${activeSubTab === 'calendar' ? 'bg-emerald-500 text-slate-950' : 'bg-[#05070B] text-slate-400 border border-white/[0.08]'}`}
          >
            📅 Calendar Lunar
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('birthdays')}
            className={`h-9 px-3.5 rounded-xl text-xs font-semibold cursor-pointer ${activeSubTab === 'birthdays' ? 'bg-emerald-500 text-slate-950' : 'bg-[#05070B] text-slate-400 border border-white/[0.08]'}`}
          >
            🎂 Zile de Naștere ({birthdays.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('orthodox')}
            className={`h-9 px-3.5 rounded-xl text-xs font-semibold cursor-pointer ${activeSubTab === 'orthodox' ? 'bg-emerald-500 text-slate-950' : 'bg-[#05070B] text-slate-400 border border-white/[0.08]'}`}
          >
            ⛪ Sărbători Ortodoxe
          </button>
        </div>
      </div>

      {notice && (
        <div className="p-3 bg-[#05070B] border border-emerald-500/35 rounded-xl text-xs text-emerald-200 flex justify-between items-center">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="text-slate-400 hover:text-white cursor-pointer ml-3">✕</button>
        </div>
      )}

      {activeSubTab === 'calendar' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 animate-fadeIn">
          {/* Left: Month Grid */}
          <div className="lg:col-span-7 bg-[#05070B] p-5 rounded-2xl border border-white/[0.08] space-y-4">
            <div className="flex justify-between items-center text-sm font-bold text-white">
              <span>{monthNamesRo[month]} {year}</span>
              <span className="text-xs font-mono text-slate-400">Include sărbători RO &amp; RU + Nașteri</span>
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
                const dayItems = allEventsForDate(dateStr);
                const isSelected = selectedDate === dateStr;
                const isToday = dateStr === new Date().toISOString().slice(0, 10);

                return (
                  <div
                    key={dateStr}
                    onClick={() => setSelectedDate(dateStr)}
                    className={`h-20 p-1.5 rounded-xl border cursor-pointer flex flex-col justify-between transition-all overflow-hidden ${
                      isSelected
                        ? 'bg-emerald-500/20 border-emerald-500'
                        : isToday
                        ? 'bg-blue-500/10 border-blue-500/40'
                        : 'bg-[#0B0E14] border-white/[0.06] hover:border-white/[0.15]'
                    }`}
                  >
                    <div className="flex justify-between items-center text-xs font-mono">
                      <span className={isToday ? 'text-blue-400 font-bold' : 'text-slate-300'}>{dayNum}</span>
                      {dayItems.length > 0 && (
                        <span className="px-1 py-0.2 rounded bg-emerald-500/20 text-emerald-300 text-[9px]">
                          {dayItems.length}
                        </span>
                      )}
                    </div>
                    <div className="space-y-0.5 overflow-hidden">
                      {dayItems.slice(0, 2).map((ev) => (
                        <div key={ev.id} className="text-[9px] bg-white/[0.08] px-1 rounded truncate text-slate-200">
                          {ev.type === 'birthday' ? '🎂' : ev.type === 'orthodox' ? '⛪' : '🕒'} {ev.title}
                        </div>
                      ))}
                      {dayItems.length > 2 && (
                        <div className="text-[8px] text-slate-400">+{dayItems.length - 2} altele</div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right: Add Event & Selected Day Items */}
          <div className="lg:col-span-5 space-y-6">
            <div className="bg-[#05070B] p-5 rounded-2xl border border-white/[0.08] space-y-4">
              <h3 className="text-sm font-bold text-white">Adaugă Eveniment ({selectedDate})</h3>
              <form onSubmit={handleAddEvent} className="space-y-3">
                <div>
                  <label className="block text-[11px] font-mono text-slate-400 mb-1">Titlu Eveniment</label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Ex: Întâlnire / Rugăciune..."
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
                    <label className="block text-[11px] font-mono text-slate-400 mb-1">Memento</label>
                    <select
                      value={reminder}
                      onChange={(e) => setReminder(Number(e.target.value))}
                      className="w-full h-10 px-3 bg-[#0B0E14] border border-white/[0.12] rounded-xl text-xs text-white focus:outline-none focus:border-emerald-500"
                    >
                      <option value={5}>5 min</option>
                      <option value={15}>15 min</option>
                      <option value={30}>30 min</option>
                      <option value={60}>1 oră</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-mono text-slate-400 mb-1">Notă</label>
                  <textarea
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Detalii..."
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

            {/* Selected Day Items */}
            <div className="bg-[#05070B] p-5 rounded-2xl border border-white/[0.08] space-y-3">
              <div className="flex justify-between items-center text-xs font-semibold text-white">
                <span>Toate înregistrările pentru {selectedDate}</span>
                <span className="font-mono text-slate-400">{allEventsForDate(selectedDate).length}</span>
              </div>

              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {allEventsForDate(selectedDate).length === 0 ? (
                  <div className="text-xs text-slate-500 py-4 text-center">Niciun eveniment sau sărbătoare în această zi.</div>
                ) : (
                  allEventsForDate(selectedDate).map((ev) => (
                    <div key={ev.id} className="p-3 bg-[#0B0E14] rounded-xl border border-white/[0.06] space-y-1">
                      <div className="flex justify-between items-start gap-2">
                        <div>
                          <div className="text-xs font-bold text-white">{ev.title}</div>
                          <div className="text-[10px] font-mono text-emerald-400">🕒 {ev.timeStr}</div>
                        </div>
                        {ev.type === 'event' && (
                          deleteConfirmId === ev.id ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => void handleDeleteEvent(ev.id)}
                                className="px-2 py-1 bg-red-500 text-white rounded text-[10px] font-semibold cursor-pointer"
                              >
                                Șterge?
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
                            >
                              🗑️
                            </button>
                          )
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
      )}

      {activeSubTab === 'birthdays' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 animate-fadeIn">
          <div className="lg:col-span-5 bg-[#05070B] p-5 rounded-2xl border border-white/[0.08] space-y-4">
            <h3 className="text-sm font-bold text-white">Adaugă Zi de Naștere 🎂</h3>
            <form onSubmit={handleAddBirthday} className="space-y-3">
              <div>
                <label className="block text-[11px] font-mono text-slate-400 mb-1">Nume Sărbătorit</label>
                <input
                  type="text"
                  value={bName}
                  onChange={(e) => setBName(e.target.value)}
                  placeholder="Ex: Alexandru / Maria..."
                  className="w-full h-10 px-3 bg-[#0B0E14] border border-white/[0.12] rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                  required
                />
              </div>

              <div>
                <label className="block text-[11px] font-mono text-slate-400 mb-1">Data Nașterii</label>
                <input
                  type="date"
                  value={bDate}
                  onChange={(e) => setBDate(e.target.value)}
                  className="w-full h-10 px-3 bg-[#0B0E14] border border-white/[0.12] rounded-xl text-xs text-white focus:outline-none focus:border-emerald-500"
                  required
                />
              </div>

              <div>
                <label className="block text-[11px] font-mono text-slate-400 mb-1">Relație / Grup</label>
                <input
                  type="text"
                  value={bRelation}
                  onChange={(e) => setBRelation(e.target.value)}
                  placeholder="Ex: Familie / VIP / Prieten..."
                  className="w-full h-10 px-3 bg-[#0B0E14] border border-white/[0.12] rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <button
                type="submit"
                className="w-full h-10 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold rounded-xl text-xs transition-colors cursor-pointer shadow"
              >
                Salvează Zi de Naștere
              </button>
            </form>
          </div>

          <div className="lg:col-span-7 bg-[#05070B] p-5 rounded-2xl border border-white/[0.08] space-y-3">
            <h3 className="text-sm font-bold text-white">Lista Zilelor de Naștere Salvate ({birthdays.length})</h3>
            <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
              {birthdays.length === 0 ? (
                <div className="text-xs text-slate-500 py-8 text-center">Nicio zi de naștere adăugată încă.</div>
              ) : (
                birthdays.map((b) => (
                  <div key={b.id} className="p-3 bg-[#0B0E14] rounded-xl border border-white/[0.06] flex justify-between items-center text-xs">
                    <div>
                      <div className="font-bold text-white flex items-center gap-2">
                        <span>🎂</span> <span>{b.name}</span>
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-white/[0.08] text-slate-300">{b.relation}</span>
                      </div>
                      <div className="text-[11px] font-mono text-emerald-400 mt-1">Data: {b.dateStr}</div>
                    </div>
                    {deleteConfirmId === b.id ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleDeleteBirthday(b.id)}
                          className="px-2.5 py-1 bg-red-500 text-white rounded text-[10px] font-semibold cursor-pointer"
                        >
                          Șterge?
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
                        onClick={() => setDeleteConfirmId(b.id)}
                        className="text-slate-400 hover:text-red-400 text-xs cursor-pointer p-1"
                      >
                        🗑️
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {activeSubTab === 'orthodox' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 animate-fadeIn">
          {/* Romanian Orthodox Feasts */}
          <div className="bg-[#05070B] p-5 rounded-2xl border border-white/[0.08] space-y-3">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <span>⛪</span> Calendarul Creștin Ortodox (Român / Stil Nou)
            </h3>
            <p className="text-[11px] text-slate-400">Sărbători cu dată fixă integrate automat în calendarul lunar.</p>
            <div className="space-y-1.5 max-h-96 overflow-y-auto pr-1 font-mono text-xs">
              {Object.entries(ORTHODOX_FEASTS_RO).map(([dt, name]) => (
                <div key={dt} className="p-2.5 bg-[#0B0E14] rounded-lg border border-white/[0.06] flex justify-between items-center">
                  <span className="text-emerald-400 font-bold">{dt}</span>
                  <span className="text-slate-200">{name}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Russian Orthodox Feasts */}
          <div className="bg-[#05070B] p-5 rounded-2xl border border-white/[0.08] space-y-3">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <span>⛪</span> Calendarul Rus Ortodox (Stil Vechi / Iulian)
            </h3>
            <p className="text-[11px] text-slate-400">Sărbători importante după calendarul rusesc (diferență de 13 zile).</p>
            <div className="space-y-1.5 max-h-96 overflow-y-auto pr-1 font-mono text-xs">
              {Object.entries(ORTHODOX_FEASTS_RU).map(([dt, name]) => (
                <div key={dt} className="p-2.5 bg-[#0B0E14] rounded-lg border border-white/[0.06] flex justify-between items-center">
                  <span className="text-amber-400 font-bold">{dt}</span>
                  <span className="text-slate-200">{name}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
