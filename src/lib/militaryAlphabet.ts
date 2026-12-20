export interface MilitaryLetterEntry {
  letter: string;
  word: string;
  pronunciationRo: string;
  column: 1 | 2 | 3;
}

/**
 * Exact mapping matching the user's attached "L'ALPHABET MILITAIRE" chart.
 */
export const MILITARY_ALPHABET: readonly MilitaryLetterEntry[] = [
  { letter: 'A', word: 'Alpha', pronunciationRo: 'al-fa', column: 1 },
  { letter: 'B', word: 'Bravo', pronunciationRo: 'bra-vo', column: 1 },
  { letter: 'C', word: 'Charlie', pronunciationRo: 'ciar-li', column: 1 },
  { letter: 'D', word: 'Delta', pronunciationRo: 'del-ta', column: 1 },
  { letter: 'E', word: 'Echo', pronunciationRo: 'e-co', column: 1 },
  { letter: 'F', word: 'Foxtrot', pronunciationRo: 'fox-trot', column: 1 },
  { letter: 'G', word: 'Golf', pronunciationRo: 'golf', column: 1 },
  { letter: 'H', word: 'Hotel', pronunciationRo: 'ho-tel', column: 1 },
  { letter: 'I', word: 'India', pronunciationRo: 'in-di-a', column: 1 },
  { letter: 'J', word: 'Juliett', pronunciationRo: 'giu-li-et', column: 2 },
  { letter: 'K', word: 'Kilo', pronunciationRo: 'chi-lo', column: 2 },
  { letter: 'L', word: 'Lima', pronunciationRo: 'li-ma', column: 2 },
  { letter: 'M', word: 'Mike', pronunciationRo: 'maic', column: 2 },
  { letter: 'N', word: 'November', pronunciationRo: 'no-vem-băr', column: 2 },
  { letter: 'O', word: 'Oscar', pronunciationRo: 'os-car', column: 2 },
  { letter: 'P', word: 'Papa', pronunciationRo: 'pa-pa', column: 2 },
  { letter: 'Q', word: 'Quebec', pronunciationRo: 'che-bec', column: 2 },
  { letter: 'R', word: 'Romeo', pronunciationRo: 'ro-me-o', column: 2 },
  { letter: 'S', word: 'Sierra', pronunciationRo: 'si-e-ra', column: 3 },
  { letter: 'T', word: 'Tango', pronunciationRo: 'tan-go', column: 3 },
  { letter: 'U', word: 'Uniform', pronunciationRo: 'iu-ni-form', column: 3 },
  { letter: 'V', word: 'Victor', pronunciationRo: 'vic-tor', column: 3 },
  { letter: 'W', word: 'Whiskey', pronunciationRo: 'uis-chi', column: 3 },
  { letter: 'X', word: 'X-ray', pronunciationRo: 'ecs-rei', column: 3 },
  { letter: 'Y', word: 'Yankee', pronunciationRo: 'ien-chi', column: 3 },
  { letter: 'Z', word: 'Zulu', pronunciationRo: 'zu-lu', column: 3 },
] as const;

export const MILITARY_POSTER_URL = '/assets/aistudio/43f40361ca869d4c3c3c08c19791c59a_b2d6f017.jpg';

const DIGIT_WORDS: Record<string, string> = {
  '0': 'Zero',
  '1': 'One',
  '2': 'Two',
  '3': 'Three',
  '4': 'Four',
  '5': 'Five',
  '6': 'Six',
  '7': 'Seven',
  '8': 'Eight',
  '9': 'Nine',
};

const LETTER_TO_WORD: Record<string, string> = Object.fromEntries(
  MILITARY_ALPHABET.map((entry) => [entry.letter, entry.word])
);

const WORD_TO_CHAR: Record<string, string> = {};
for (const entry of MILITARY_ALPHABET) {
  WORD_TO_CHAR[entry.word.toLowerCase()] = entry.letter;
  WORD_TO_CHAR[entry.word.toLowerCase().replace(/[^a-z]/g, '')] = entry.letter;
}
// Common alternate spellings accepted when decoding
WORD_TO_CHAR.alfa = 'A';
WORD_TO_CHAR.juliet = 'J';
WORD_TO_CHAR.xray = 'X';
for (const [digit, word] of Object.entries(DIGIT_WORDS)) {
  WORD_TO_CHAR[word.toLowerCase()] = digit;
}
WORD_TO_CHAR.wun = '1';
WORD_TO_CHAR.fower = '4';
WORD_TO_CHAR.fife = '5';
WORD_TO_CHAR.niner = '9';

export function normalizeForMilitaryAlphabet(input: string): string {
  return String(input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[șş]/gi, 'S')
    .replace(/[țţ]/gi, 'T')
    .replace(/[ăâ]/gi, 'A')
    .replace(/î/gi, 'I')
    .toUpperCase();
}

export function encodeMilitarySecret(input: string): string {
  const normalized = normalizeForMilitaryAlphabet(input).trim();
  if (!normalized) return '';

  const words = normalized.split(/\s+/);
  const encodedWords: string[] = [];

  for (const word of words) {
    const tokens: string[] = [];
    for (const ch of word) {
      if (LETTER_TO_WORD[ch]) {
        tokens.push(LETTER_TO_WORD[ch]);
      } else if (DIGIT_WORDS[ch]) {
        tokens.push(DIGIT_WORDS[ch]);
      } else {
        tokens.push(ch);
      }
    }
    if (tokens.length > 0) {
      encodedWords.push(tokens.join(' '));
    }
  }

  return encodedWords.join(' / ');
}

export function decodeMilitarySecret(encoded: string): string {
  const cleaned = String(encoded || '').trim();
  if (!cleaned) return '';

  const segments = cleaned.split(/\s*(?:\/|\||\r?\n)\s*/);
  const decodedWords: string[] = [];

  for (const segment of segments) {
    const trimmed = segment.trim();
    if (!trimmed) continue;
    const tokens = trimmed.split(/\s+/);
    let out = '';
    for (const tok of tokens) {
      const stripped = tok.toLowerCase().replace(/^[,.;:!?]+|[,.;:!?]+$/g, '');
      const compact = stripped.replace(/[^a-z]/g, '');
      if (WORD_TO_CHAR[stripped]) {
        out += WORD_TO_CHAR[stripped];
      } else if (compact && WORD_TO_CHAR[compact]) {
        out += WORD_TO_CHAR[compact];
      } else if (/^[a-z0-9]$/i.test(tok)) {
        out += tok.toUpperCase();
      } else {
        out += tok;
      }
    }
    if (out) decodedWords.push(out);
  }

  return decodedWords.join(' ');
}

export interface SecretCommandParsed {
  mode: 'encode' | 'decode' | 'help';
  payload: string;
}

export function parseSecretCommand(rawText: string): SecretCommandParsed | null {
  const text = String(rawText || '').trim();
  if (!text) return null;

  // Strip optional leading @Alexandru mention before /secret for WhatsApp groups
  const cleaned = text.replace(/^(?:@\s*alex(?:andru)?\s*)+/i, '').trim();
  const match = cleaned.match(/^\/secret(?:@[A-Za-z0-9_]+)?(?:\s+([\s\S]*))?$/i);
  if (!match) return null;

  const rest = (match[1] || '').trim();
  if (!rest) {
    return { mode: 'help', payload: '' };
  }

  const decMatch = rest.match(/^(?:dec|decode|decod|decodifica|decodifică|-d)\s+([\s\S]+)$/i);
  if (decMatch) {
    return { mode: 'decode', payload: decMatch[1].trim() };
  }

  return { mode: 'encode', payload: rest };
}

export function formatSecretCommandReply(rawText: string): string | null {
  const parsed = parseSecretCommand(rawText);
  if (!parsed) return null;

  if (parsed.mode === 'help') {
    return [
      '🔤 Cod Militar (/secret) — L\'Alphabet Militaire',
      '⚠️ Atenție: alfabetul militar este codare publică, NU criptare — oricine îl poate decoda. Nu trimite parole, chei sau secrete reale prin /secret.',
      '• Codare: /secret Salut Alex',
      '  → Sierra Alpha Lima Uniform Tango / Alpha Lima Echo X-ray',
      '• Decodare: /secret dec Sierra Alpha Lima Uniform Tango',
      '  → SALUT',
      'Deschide tabul „Alfabet Militar (/secret)” din aplicație (după S.C.P.) pentru învățare și quiz.',
    ].join('\n');
  }

  if (parsed.mode === 'decode') {
    const decoded = decodeMilitarySecret(parsed.payload);
    return `🔓 Decodat:\n${decoded || '(nimic de decodat)'}`;
  }

  const encoded = encodeMilitarySecret(parsed.payload);
  return `🔐 /secret (${parsed.payload.length} car.):\n${encoded || '(nimic de codat)'}`;
}

export function isSecretCommand(rawText: string): boolean {
  return parseSecretCommand(rawText) !== null;
}

export function formatSecretLogLabel(rawText: string): string {
  const len = String(rawText || '').length;
  return `[Comandă /secret — ${len} caractere]`;
}

export function redactSecretForLog(rawText: string, maxLen?: number): string {
  const text = String(rawText || '');
  if (isSecretCommand(text)) {
    return formatSecretLogLabel(text);
  }
  return typeof maxLen === 'number' ? text.slice(0, maxLen) : text;
}

export function buildSafeIncomingLogText(rawText: string, mediaFallback?: string): string {
  const text = String(rawText || '').trim();
  if (!text) return mediaFallback ? `[${mediaFallback}]` : '';
  return redactSecretForLog(text);
}

export const PRACTICE_SECRET_WORDS: readonly string[] = [
  'ALEX',
  'BAU',
  'REMY',
  'SCP',
  'COD',
  'ZULU',
  'ECHO',
  'SALUT',
  'SIGNAL',
  'RADAR',
  'SECRET',
  'MISSION',
];
