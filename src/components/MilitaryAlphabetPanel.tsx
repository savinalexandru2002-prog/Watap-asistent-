import React, { useEffect, useMemo, useState } from 'react';
import {
  Radio,
  BookOpen,
  GraduationCap,
  Lock,
  Unlock,
  Volume2,
  Copy,
  Check,
  RotateCcw,
  Maximize2,
  X,
  ArrowLeftRight,
} from 'lucide-react';
import {
  MILITARY_ALPHABET,
  MILITARY_POSTER_URL,
  PRACTICE_SECRET_WORDS,
  encodeMilitarySecret,
  decodeMilitarySecret,
  type MilitaryLetterEntry,
} from '../lib/militaryAlphabet.ts';

type AlphabetMode = 'learn' | 'quiz' | 'secret';
type QuizType = 'choice' | 'spell';

interface StoredProgress {
  mastered: string[];
  bestStreak: number;
  totalCorrect: number;
  totalAnswered: number;
}

const STORAGE_KEY = 'alexia_military_alphabet_progress_v1';

function loadProgress(): StoredProgress {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { mastered: [], bestStreak: 0, totalCorrect: 0, totalAnswered: 0 };
    const parsed = JSON.parse(raw);
    return {
      mastered: Array.isArray(parsed?.mastered)
        ? parsed.mastered.filter((x: unknown) => typeof x === 'string' && x.length === 1)
        : [],
      bestStreak: Number.isFinite(parsed?.bestStreak) ? Math.max(0, Number(parsed.bestStreak)) : 0,
      totalCorrect: Number.isFinite(parsed?.totalCorrect) ? Math.max(0, Number(parsed.totalCorrect)) : 0,
      totalAnswered: Number.isFinite(parsed?.totalAnswered) ? Math.max(0, Number(parsed.totalAnswered)) : 0,
    };
  } catch {
    return { mastered: [], bestStreak: 0, totalCorrect: 0, totalAnswered: 0 };
  }
}

function saveProgress(progress: StoredProgress) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
  } catch {}
}

function speakText(text: string) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'en-US';
    utter.rate = 0.88;
    window.speechSynthesis.speak(utter);
  } catch {}
}

function buildChoiceQuestion(previousLetter?: string) {
  const pool = previousLetter
    ? MILITARY_ALPHABET.filter((e) => e.letter !== previousLetter)
    : [...MILITARY_ALPHABET];
  const target = pool[Math.floor(Math.random() * pool.length)];
  const distractors = [...MILITARY_ALPHABET]
    .filter((e) => e.letter !== target.letter)
    .sort(() => Math.random() - 0.5)
    .slice(0, 3);
  const options = [target, ...distractors].sort(() => Math.random() - 0.5);
  return { target, options };
}

function pickPracticeWord(previousWord?: string) {
  const pool = previousWord
    ? PRACTICE_SECRET_WORDS.filter((w) => w !== previousWord)
    : [...PRACTICE_SECRET_WORDS];
  return pool[Math.floor(Math.random() * pool.length)];
}

export interface MilitaryAlphabetPanelProps {
  onNotify?: (notice: { type: 'success' | 'error'; text: string }) => void;
}

export const MilitaryAlphabetPanel: React.FC<MilitaryAlphabetPanelProps> = ({ onNotify }) => {
  const [mode, setMode] = useState<AlphabetMode>('learn');
  const [progress, setProgress] = useState<StoredProgress>(() => loadProgress());
  const [selectedEntry, setSelectedEntry] = useState<MilitaryLetterEntry>(MILITARY_ALPHABET[0]);
  const [posterZoomOpen, setPosterZoomOpen] = useState(false);

  // Quiz state
  const [quizType, setQuizType] = useState<QuizType>('choice');
  const [question, setQuestion] = useState(() => buildChoiceQuestion());
  const [selectedOption, setSelectedOption] = useState<string | null>(null);
  const [streak, setStreak] = useState(0);
  const [spellWord, setSpellWord] = useState(() => pickPracticeWord());
  const [spellInput, setSpellInput] = useState('');
  const [spellFeedback, setSpellFeedback] = useState<{ ok: boolean; expected: string } | null>(null);

  // /secret encoder-decoder state
  const [secretDirection, setSecretDirection] = useState<'encode' | 'decode'>('encode');
  const [secretInput, setSecretInput] = useState('/secret Salut Alex');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    saveProgress(progress);
  }, [progress]);

  const masteredSet = useMemo(() => new Set(progress.mastered), [progress.mastered]);
  const masteredCount = masteredSet.size;
  const masteryPct = Math.round((masteredCount / MILITARY_ALPHABET.length) * 100);

  const columns = useMemo(
    () => [
      MILITARY_ALPHABET.filter((e) => e.column === 1),
      MILITARY_ALPHABET.filter((e) => e.column === 2),
      MILITARY_ALPHABET.filter((e) => e.column === 3),
    ],
    []
  );

  const cleanedSecretPayload = useMemo(() => {
    const trimmed = secretInput.trim();
    if (!trimmed) return '';
    return trimmed
      .replace(/^\/secret(?:@[A-Za-z0-9_]+)?\s*(?:(?:dec|decode|decodifica|decodifică|-d)\s+)?/i, '')
      .trim();
  }, [secretInput]);

  const secretOutput = useMemo(() => {
    if (!cleanedSecretPayload) return '';
    return secretDirection === 'encode'
      ? encodeMilitarySecret(cleanedSecretPayload)
      : decodeMilitarySecret(cleanedSecretPayload);
  }, [cleanedSecretPayload, secretDirection]);

  const toggleMastered = (letter: string) => {
    setProgress((prev) => {
      const next = new Set(prev.mastered);
      if (next.has(letter)) next.delete(letter);
      else next.add(letter);
      return { ...prev, mastered: Array.from(next).sort() };
    });
  };

  const handleCopy = async (text: string, key: string, label: string) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      onNotify?.({ type: 'success', text: `${label} copiat.` });
      setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 1800);
    } catch {
      onNotify?.({ type: 'error', text: 'Nu am putut copia în clipboard.' });
    }
  };

  const handleAnswerChoice = (letter: string) => {
    if (selectedOption !== null) return;
    setSelectedOption(letter);
    const isCorrect = letter === question.target.letter;
    const nextStreak = isCorrect ? streak + 1 : 0;
    setStreak(nextStreak);
    setProgress((prev) => {
      const mastered = new Set(prev.mastered);
      if (isCorrect) mastered.add(question.target.letter);
      return {
        mastered: Array.from(mastered).sort(),
        bestStreak: Math.max(prev.bestStreak, nextStreak),
        totalCorrect: prev.totalCorrect + (isCorrect ? 1 : 0),
        totalAnswered: prev.totalAnswered + 1,
      };
    });
  };

  const nextChoiceQuestion = () => {
    setSelectedOption(null);
    setQuestion(buildChoiceQuestion(question.target.letter));
  };

  const handleCheckSpell = (e: React.FormEvent) => {
    e.preventDefault();
    const expected = encodeMilitarySecret(spellWord);
    const decodedUser = decodeMilitarySecret(spellInput).replace(/\s+/g, '');
    const isCorrect = decodedUser === spellWord;
    setSpellFeedback({ ok: isCorrect, expected });
    const nextStreak = isCorrect ? streak + 1 : 0;
    setStreak(nextStreak);
    setProgress((prev) => {
      const mastered = new Set(prev.mastered);
      if (isCorrect) {
        for (const ch of spellWord) mastered.add(ch);
      }
      return {
        mastered: Array.from(mastered).sort(),
        bestStreak: Math.max(prev.bestStreak, nextStreak),
        totalCorrect: prev.totalCorrect + (isCorrect ? 1 : 0),
        totalAnswered: prev.totalAnswered + 1,
      };
    });
  };

  const nextSpellWord = () => {
    setSpellFeedback(null);
    setSpellInput('');
    setSpellWord(pickPracticeWord(spellWord));
  };

  const handleResetProgress = () => {
    setStreak(0);
    setProgress({ mastered: [], bestStreak: 0, totalCorrect: 0, totalAnswered: 0 });
    onNotify?.({ type: 'success', text: 'Progresul de învățare a fost resetat.' });
  };

  return (
    <div className="space-y-6 text-slate-100 animate-fadeIn">
      {/* HEADER */}
      <section className="bg-[#0B0E14] border border-white/[0.08] rounded-2xl p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-2xl bg-lime-500/12 border border-lime-500/35 text-lime-400 flex items-center justify-center shrink-0">
              <Radio className="w-6 h-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <h1 className="font-display text-xl sm:text-2xl font-semibold text-white">
                  L&apos;Alphabet Militaire · Cod /secret
                </h1>
                <span className="font-mono text-[11px] text-lime-400 uppercase tracking-wider">
                  {masteredCount}/26 învățate
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-1">
                Alfabetul fonetic militar A–Z (identic cu planșa ta), antrenament interactiv și codare/decodare cu comanda <code className="text-amber-300 font-mono">/secret</code>.
              </p>
            </div>
          </div>

          <div
            role="tablist"
            aria-label="Moduri Alfabet Militar"
            className="flex items-center bg-[#05070B] p-1 rounded-xl border border-white/[0.08] gap-1 self-start lg:self-auto"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'learn'}
              onClick={() => setMode('learn')}
              className={`h-8 px-3 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                mode === 'learn'
                  ? 'bg-lime-500 text-slate-950 font-semibold'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              Învățare
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'quiz'}
              onClick={() => setMode('quiz')}
              className={`h-8 px-3 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                mode === 'quiz'
                  ? 'bg-lime-500 text-slate-950 font-semibold'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <GraduationCap className="w-3.5 h-3.5" />
              Quiz
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'secret'}
              onClick={() => setMode('secret')}
              className={`h-8 px-3 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                mode === 'secret'
                  ? 'bg-amber-500 text-slate-950 font-semibold'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Lock className="w-3.5 h-3.5" />
              Scrie /secret
            </button>
          </div>
        </div>

        {/* Mastery bar */}
        <div className="mt-4 pt-4 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-3">
          <div className="flex-1 min-w-[200px]">
            <div className="flex items-center justify-between text-[11px] font-mono text-slate-400 mb-1.5">
              <span>Progres memorare</span>
              <span className="tabular-nums text-lime-300">{masteryPct}% ({masteredCount}/26)</span>
            </div>
            <div className="h-2 rounded-full bg-white/[0.06] overflow-hidden">
              <div
                className="h-full bg-lime-500 transition-all duration-300"
                style={{ width: `${masteryPct}%` }}
              />
            </div>
          </div>
          <div className="flex items-center gap-4 text-[11px] font-mono text-slate-400 tabular-nums">
            <span>Serie: <strong className="text-white">{streak}</strong></span>
            <span>Record: <strong className="text-amber-300">{progress.bestStreak}</strong></span>
            <span>Scor: <strong className="text-lime-300">{progress.totalCorrect}/{progress.totalAnswered}</strong></span>
            <button
              type="button"
              onClick={handleResetProgress}
              className="text-slate-500 hover:text-slate-200 transition-colors cursor-pointer flex items-center gap-1"
              title="Resetează progresul"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset
            </button>
          </div>
        </div>
      </section>

      {/* ==================== MODE 1: LEARN & REFERENCE ==================== */}
      {mode === 'learn' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          {/* Original poster */}
          <section className="xl:col-span-4 bg-[#0B0E14] border border-white/[0.08] rounded-2xl p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-semibold text-white">Planșa ta originală</h2>
              <button
                type="button"
                onClick={() => setPosterZoomOpen(true)}
                className="h-7 px-2.5 rounded-lg border border-white/[0.1] bg-[#05070B] text-[11px] font-mono text-slate-300 hover:text-white flex items-center gap-1.5 cursor-pointer"
              >
                <Maximize2 className="w-3 h-3" />
                Mărește
              </button>
            </div>
            <button
              type="button"
              onClick={() => setPosterZoomOpen(true)}
              className="relative group rounded-xl overflow-hidden border border-white/[0.08] bg-[#05070B] cursor-zoom-in text-left"
            >
              <img
                src={MILITARY_POSTER_URL}
                alt="L'Alphabet Militaire — planșa A–Z"
                className="w-full h-auto object-contain block"
              />
            </button>
            <div className="rounded-xl bg-[#05070B] border border-white/[0.07] p-3 text-xs space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-mono text-amber-300 text-lg font-bold">
                  {selectedEntry.letter} — {selectedEntry.word}
                </span>
                <button
                  type="button"
                  onClick={() => speakText(`${selectedEntry.letter}. ${selectedEntry.word}`)}
                  className="h-8 px-2.5 rounded-lg bg-lime-500/15 border border-lime-500/35 text-lime-300 hover:bg-lime-500/25 flex items-center gap-1.5 text-[11px] font-mono cursor-pointer"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  Ascultă
                </button>
              </div>
              <p className="text-slate-400">
                Pronunție română: <span className="font-mono text-slate-200">{selectedEntry.pronunciationRo}</span>
              </p>
              <button
                type="button"
                onClick={() => toggleMastered(selectedEntry.letter)}
                className={`w-full h-8 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                  masteredSet.has(selectedEntry.letter)
                    ? 'bg-lime-500/20 border-lime-500/40 text-lime-300'
                    : 'bg-white/[0.04] border-white/[0.1] text-slate-200 hover:bg-white/[0.08]'
                }`}
              >
                {masteredSet.has(selectedEntry.letter)
                  ? `✓ Litera ${selectedEntry.letter} este învățată`
                  : `Marchează ${selectedEntry.letter} ca învățată`}
              </button>
            </div>
          </section>

          {/* Interactive 3-column chart matching poster */}
          <section className="xl:col-span-8 bg-[#0B0E14] border border-white/[0.08] rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-sm font-semibold text-white">
                Tabel interactiv A–Z (apasă o literă pentru pronunție)
              </h2>
              <button
                type="button"
                onClick={() => setMode('secret')}
                className="h-8 px-3 rounded-lg bg-amber-500/15 border border-amber-500/35 text-amber-300 hover:bg-amber-500/25 text-xs font-mono flex items-center gap-1.5 cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5" />
                Testează /secret
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {columns.map((colEntries, colIdx) => (
                <div key={colIdx} className="space-y-2">
                  {colEntries.map((entry) => {
                    const isSelected = selectedEntry.letter === entry.letter;
                    const isMastered = masteredSet.has(entry.letter);
                    return (
                      <button
                        key={entry.letter}
                        type="button"
                        onClick={() => {
                          setSelectedEntry(entry);
                          speakText(entry.word);
                        }}
                        className={`w-full px-3 py-2.5 rounded-xl border flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-amber-500/12 border-amber-500/45 text-white'
                            : isMastered
                            ? 'bg-lime-500/[0.07] border-lime-500/25 text-slate-100 hover:border-lime-500/45'
                            : 'bg-[#05070B] border-white/[0.07] text-slate-200 hover:border-white/[0.2]'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="w-7 h-7 rounded-lg bg-amber-500/15 text-amber-300 font-mono font-bold text-sm flex items-center justify-center shrink-0">
                            {entry.letter}
                          </span>
                          <div className="min-w-0">
                            <div className="font-mono text-sm font-semibold tracking-wide truncate">
                              {entry.word.toUpperCase()}
                            </div>
                            <div className="font-mono text-[10px] text-slate-500 truncate">
                              [{entry.pronunciationRo}]
                            </div>
                          </div>
                        </div>
                        {isMastered && <Check className="w-4 h-4 text-lime-400 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* ==================== MODE 2: QUIZ TRAINER ==================== */}
      {mode === 'quiz' && (
        <section className="bg-[#0B0E14] border border-white/[0.08] rounded-2xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-semibold text-white">Antrenament Alfabet Militar</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Alege între recunoaștere rapidă (literă → cuvânt) și scriere de cuvinte complete în cod <code className="font-mono text-amber-300">/secret</code>.
              </p>
            </div>
            <div className="flex items-center bg-[#05070B] p-1 rounded-xl border border-white/[0.08] gap-1">
              <button
                type="button"
                onClick={() => setQuizType('choice')}
                className={`h-8 px-3 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                  quizType === 'choice' ? 'bg-amber-500 text-slate-950 font-semibold' : 'text-slate-400 hover:text-white'
                }`}
              >
                Literă → Cod
              </button>
              <button
                type="button"
                onClick={() => setQuizType('spell')}
                className={`h-8 px-3 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                  quizType === 'spell' ? 'bg-amber-500 text-slate-950 font-semibold' : 'text-slate-400 hover:text-white'
                }`}
              >
                Scrie cuvânt
              </button>
            </div>
          </div>

          {quizType === 'choice' ? (
            <div className="max-w-xl mx-auto space-y-5 py-2">
              <div className="rounded-2xl bg-[#05070B] border border-white/[0.08] p-8 text-center">
                <div className="font-mono text-xs text-slate-400 uppercase tracking-wider mb-2">
                  Care este codul militar pentru litera
                </div>
                <div className="font-mono text-6xl font-bold text-amber-400 select-none">
                  {question.target.letter}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {question.options.map((opt) => {
                  const answered = selectedOption !== null;
                  const isCorrect = opt.letter === question.target.letter;
                  const isPicked = selectedOption === opt.letter;
                  let cls = 'bg-[#05070B] border-white/[0.1] text-slate-100 hover:border-amber-400/50';
                  if (answered) {
                    if (isCorrect) cls = 'bg-lime-500/20 border-lime-500 text-lime-200';
                    else if (isPicked) cls = 'bg-rose-500/20 border-rose-500 text-rose-200';
                    else cls = 'bg-[#05070B] border-white/[0.05] text-slate-500';
                  }
                  return (
                    <button
                      key={opt.letter}
                      type="button"
                      disabled={answered}
                      onClick={() => handleAnswerChoice(opt.letter)}
                      className={`h-14 rounded-xl border font-mono text-base font-semibold tracking-wider transition-colors cursor-pointer disabled:cursor-default ${cls}`}
                    >
                      {opt.word.toUpperCase()}
                    </button>
                  );
                })}
              </div>

              {selectedOption !== null && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#05070B] border border-white/[0.08] p-4">
                  <div className="text-xs">
                    {selectedOption === question.target.letter ? (
                      <span className="text-lime-300 font-semibold">
                        Corect! {question.target.letter} = {question.target.word} [{question.target.pronunciationRo}]
                      </span>
                    ) : (
                      <span className="text-rose-300 font-semibold">
                        Răspuns corect: {question.target.letter} = {question.target.word} [{question.target.pronunciationRo}]
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => speakText(question.target.word)}
                      className="h-8 px-3 rounded-lg border border-white/[0.1] text-xs font-mono text-slate-300 hover:text-white flex items-center gap-1 cursor-pointer"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      Sunet
                    </button>
                    <button
                      type="button"
                      onClick={nextChoiceQuestion}
                      className="h-8 px-4 rounded-lg bg-lime-500 text-slate-950 font-semibold text-xs cursor-pointer hover:bg-lime-400"
                    >
                      Următoarea →
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <form onSubmit={handleCheckSpell} className="max-w-2xl mx-auto space-y-4 py-2">
              <div className="rounded-2xl bg-[#05070B] border border-white/[0.08] p-6 text-center">
                <div className="font-mono text-xs text-slate-400 uppercase tracking-wider mb-1">
                  Scrie în alfabet militar cuvântul
                </div>
                <div className="font-mono text-4xl font-bold text-amber-400 tracking-[0.2em]">
                  {spellWord}
                </div>
              </div>

              <input
                type="text"
                value={spellInput}
                onChange={(e) => setSpellInput(e.target.value)}
                placeholder="Ex: Alpha Lima Echo X-ray"
                className="w-full h-12 px-4 rounded-xl bg-[#05070B] border border-white/[0.12] font-mono text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-amber-500/60"
              />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="submit"
                  className="h-10 px-5 rounded-xl bg-amber-500 text-slate-950 font-semibold text-xs cursor-pointer hover:bg-amber-400"
                >
                  Verifică răspunsul
                </button>
                <button
                  type="button"
                  onClick={nextSpellWord}
                  className="h-10 px-4 rounded-xl border border-white/[0.12] text-xs font-mono text-slate-300 hover:text-white cursor-pointer"
                >
                  Alt cuvânt
                </button>
              </div>

              {spellFeedback && (
                <div
                  className={`rounded-xl border p-4 text-xs space-y-1 ${
                    spellFeedback.ok
                      ? 'bg-lime-500/12 border-lime-500/40 text-lime-200'
                      : 'bg-rose-500/12 border-rose-500/40 text-rose-200'
                  }`}
                >
                  <div className="font-semibold">
                    {spellFeedback.ok ? 'Exact! Ai scris codul corect.' : 'Nu s-a potrivit exact.'}
                  </div>
                  <div className="font-mono text-slate-200">Corect: {spellFeedback.expected}</div>
                </div>
              )}
            </form>
          )}
        </section>
      )}

      {/* ==================== MODE 3: /secret ENCODER & DECODER ==================== */}
      {mode === 'secret' && (
        <section className="bg-[#0B0E14] border border-white/[0.08] rounded-2xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-semibold text-white">
                Scrie și citește mesaje cu <code className="text-amber-300 font-mono">/secret</code>
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Transformă textul normal în cod militar A–Z (sau decodifică invers). Cuvintele sunt despărțite cu <code className="font-mono text-slate-200">/</code>.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                const nextDir = secretDirection === 'encode' ? 'decode' : 'encode';
                setSecretDirection(nextDir);
                setSecretInput(secretOutput || '');
              }}
              className="h-9 px-3 rounded-xl bg-[#05070B] border border-white/[0.12] text-xs font-mono text-slate-200 hover:border-amber-400/50 flex items-center gap-2 cursor-pointer"
            >
              <ArrowLeftRight className="w-3.5 h-3.5 text-amber-400" />
              {secretDirection === 'encode' ? 'Mod: Codare (/secret)' : 'Mod: Decodare (/secret dec)'}
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label htmlFor="secret-input" className="text-xs font-mono text-slate-400 flex items-center gap-1.5">
                {secretDirection === 'encode' ? (
                  <>
                    <Lock className="w-3.5 h-3.5 text-amber-400" />
                    Text normal sau /secret mesaj
                  </>
                ) : (
                  <>
                    <Unlock className="w-3.5 h-3.5 text-lime-400" />
                    Cod militar de decodat
                  </>
                )}
              </label>
              <textarea
                id="secret-input"
                rows={6}
                value={secretInput}
                onChange={(e) => setSecretInput(e.target.value)}
                placeholder={
                  secretDirection === 'encode'
                    ? 'Scrie ex: /secret Ne vedem la ora 9'
                    : 'Ex: Sierra Alpha Lima Uniform Tango / Alpha Lima Echo X-ray'
                }
                className="w-full p-4 rounded-xl bg-[#05070B] border border-white/[0.1] font-mono text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-amber-500/60 resize-none"
              />
            </div>

            <div className="space-y-2">
              <div className="text-xs font-mono text-slate-400 flex items-center justify-between">
                <span>
                  {secretDirection === 'encode' ? 'Rezultat cod militar' : 'Rezultat text normal'}
                </span>
                {secretOutput && (
                  <button
                    type="button"
                    onClick={() => speakText(secretOutput.replace(/\s*\/\s*/g, ', '))}
                    className="text-lime-300 hover:text-lime-200 flex items-center gap-1 cursor-pointer"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    Ascultă
                  </button>
                )}
              </div>
              <div className="min-h-[156px] p-4 rounded-xl bg-[#05070B] border border-lime-500/25 font-mono text-sm text-lime-200 break-words whitespace-pre-wrap">
                {secretOutput || <span className="text-slate-600">Scrie ceva în stânga ca să vezi rezultatul instant…</span>}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={!secretOutput}
              onClick={() => handleCopy(secretOutput, 'out', 'Rezultatul')}
              className="h-9 px-4 rounded-xl bg-lime-500 text-slate-950 font-semibold text-xs flex items-center gap-1.5 cursor-pointer hover:bg-lime-400 disabled:opacity-40"
            >
              {copiedKey === 'out' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              Copiază rezultatul
            </button>
            <button
              type="button"
              disabled={!cleanedSecretPayload}
              onClick={() =>
                handleCopy(
                  secretDirection === 'encode'
                    ? `/secret ${cleanedSecretPayload}`
                    : `/secret dec ${cleanedSecretPayload}`,
                  'cmd',
                  'Comanda /secret'
                )
              }
              className="h-9 px-4 rounded-xl border border-amber-500/40 bg-amber-500/12 text-amber-300 text-xs font-mono flex items-center gap-1.5 cursor-pointer hover:bg-amber-500/20 disabled:opacity-40"
            >
              {copiedKey === 'cmd' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              Copiază comanda /secret
            </button>
          </div>

          <div className="rounded-xl bg-[#05070B] border border-white/[0.07] p-4 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs text-slate-400">
            <div>
              <div className="font-mono text-amber-300 font-semibold mb-1">Pe Telegram (doar proprietar):</div>
              <p>
                Scrie <code className="text-slate-200 font-mono">/secret mesajul tău</code> ca să primești varianta militară, sau{' '}
                <code className="text-slate-200 font-mono">/secret dec Sierra Alpha ...</code> ca să decodifici (nu consumă cotă AI).
              </p>
            </div>
            <div>
              <div className="font-mono text-lime-300 font-semibold mb-1">Pe WhatsApp:</div>
              <p>
                Scrie <code className="text-slate-200 font-mono">/secret mesajul tău</code> (în grup cu <code className="text-slate-200 font-mono">@Alexandru</code> ziua, sau de la VIP noaptea). Nu consumă cotă AI.
              </p>
            </div>
          </div>
        </section>
      )}

      {/* Fullscreen poster zoom */}
      {posterZoomOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4"
          onClick={() => setPosterZoomOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Planșa L'Alphabet Militaire"
        >
          <div className="relative max-w-2xl w-full" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setPosterZoomOpen(false)}
              className="absolute -top-10 right-0 h-8 px-3 rounded-lg bg-white/10 text-white text-xs font-mono flex items-center gap-1 hover:bg-white/20 cursor-pointer"
            >
              <X className="w-4 h-4" />
              Închide
            </button>
            <img
              src={MILITARY_POSTER_URL}
              alt="L'Alphabet Militaire — planșa completă"
              className="w-full max-h-[85vh] object-contain rounded-xl border border-white/15"
            />
          </div>
        </div>
      )}
    </div>
  );
};
