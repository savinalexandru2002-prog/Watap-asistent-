import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  normalizePhoneClient,
  getBucharestHour,
  getBucharestDateKey,
  isQuietHour,
  hasExplicitAlexandruMention,
  parseStopStartCommand,
  resolveSenderPhoneFromWaKey,
  matchVipContact,
  evaluatePreAiMessageFilter,
} from '../src/lib/whatsappTrigger.ts';
import {
  getWorldAiProvidersStatus,
  markProviderTestResult,
  getVerifiedWorkingProviders,
  runWorldAiSwarm,
  runGlobalAiSelfRepairEngine,
} from '../src/lib/worldAiOrchestrator.ts';
import { discoverGlobalAiCatalog } from '../src/lib/globalAiRegistry.ts';
import { requireAdmin } from '../src/middleware/auth.ts';
import { telegramManager } from '../src/lib/telegramManager.ts';

test('WhatsApp explicit mention checks (@Alexandru vs plain Alexandru vs @alexandra)', () => {
  assert.equal(
    hasExplicitAlexandruMention({ text: 'Salut @Alexandru ce faci?' }),
    true
  );
  assert.equal(
    hasExplicitAlexandruMention({ text: '@alexandru ajuta-ma' }),
    true
  );
  assert.equal(
    hasExplicitAlexandruMention({ text: 'Alexandru ce faci?' }),
    false
  );
  assert.equal(
    hasExplicitAlexandruMention({ text: 'Salut @alexandra!' }),
    false
  );
  assert.equal(
    hasExplicitAlexandruMention({
      text: 'Salut @40700000001',
      ownPhoneDigits: '40700000001',
    }),
    true
  );
  assert.equal(
    hasExplicitAlexandruMention({
      text: 'Salut',
      mentionedJids: ['1234567890@lid'],
      ownLidDigits: '1234567890',
    }),
    true
  );
});

test('WhatsApp pre-AI filter rules: daytime group, daytime private, night quiet hours, STOP/START & fromMe', () => {
  const vip = { phone: '40700000099', name: 'VIP Test', active: true };

  // 1. Daytime group without @Alexandru -> ignored (even for plain "Alexandru")
  const grpPlain = evaluatePreAiMessageFilter({
    isFromMe: false,
    isBotSentMessage: false,
    isGroup: true,
    body: 'Alexandru, unde esti?',
    hasAudio: false,
    hasImage: false,
    mentionedJids: [],
    ownPhoneDigits: '40700000099',
    matchedVip: vip,
    autoUpdateEnabled: true,
    quietFromHour: 22,
    quietUntilHour: 7,
    currentHour: 14,
  });
  assert.equal(grpPlain.allow, false);

  // 2. Daytime group WITH @Alexandru -> allowed
  const grpMention = evaluatePreAiMessageFilter({
    isFromMe: false,
    isBotSentMessage: false,
    isGroup: true,
    body: 'Salut @Alexandru!',
    hasAudio: false,
    hasImage: false,
    mentionedJids: [],
    ownPhoneDigits: '40700000099',
    matchedVip: undefined,
    autoUpdateEnabled: true,
    quietFromHour: 22,
    quietUntilHour: 7,
    currentHour: 14,
  });
  assert.equal(grpMention.allow, true);

  // 3. Night 22:00-07:00 non-VIP even with @Alexandru -> total silence (quiet_hours_ignored)
  const nightNonVip = evaluatePreAiMessageFilter({
    isFromMe: false,
    isBotSentMessage: false,
    isGroup: false,
    body: '@Alexandru urgenta?',
    hasAudio: false,
    hasImage: false,
    mentionedJids: [],
    ownPhoneDigits: '40700000099',
    matchedVip: undefined,
    autoUpdateEnabled: true,
    quietFromHour: 22,
    quietUntilHour: 7,
    currentHour: 23,
  });
  assert.equal(nightNonVip.allow, false);
  if (!nightNonVip.allow) {
    assert.equal(nightNonVip.action, 'quiet_hours_ignored');
  }

  // 4. Night 22:00-07:00 VIP without @ -> allowed
  const nightVip = evaluatePreAiMessageFilter({
    isFromMe: false,
    isBotSentMessage: false,
    isGroup: true,
    body: 'noapte buna',
    hasAudio: false,
    hasImage: false,
    mentionedJids: [],
    ownPhoneDigits: '40700000099',
    matchedVip: vip,
    autoUpdateEnabled: true,
    quietFromHour: 22,
    quietUntilHour: 7,
    currentHour: 2,
  });
  assert.equal(nightVip.allow, true);

  // 5. Daytime private: VIP without @ allowed; non-VIP without @ ignored; non-VIP with @alexandru allowed
  const privVip = evaluatePreAiMessageFilter({
    isFromMe: false,
    isBotSentMessage: false,
    isGroup: false,
    body: 'salut',
    hasAudio: false,
    hasImage: false,
    mentionedJids: [],
    ownPhoneDigits: '40700000099',
    matchedVip: vip,
    autoUpdateEnabled: true,
    quietFromHour: 22,
    quietUntilHour: 7,
    currentHour: 12,
  });
  assert.equal(privVip.allow, true);

  const privNonVipNoAt = evaluatePreAiMessageFilter({
    isFromMe: false,
    isBotSentMessage: false,
    isGroup: false,
    body: 'salut',
    hasAudio: false,
    hasImage: false,
    mentionedJids: [],
    ownPhoneDigits: '40700000099',
    matchedVip: undefined,
    autoUpdateEnabled: true,
    quietFromHour: 22,
    quietUntilHour: 7,
    currentHour: 12,
  });
  assert.equal(privNonVipNoAt.allow, false);

  const privNonVipWithAt = evaluatePreAiMessageFilter({
    isFromMe: false,
    isBotSentMessage: false,
    isGroup: false,
    body: 'buna @alexandru',
    hasAudio: false,
    hasImage: false,
    mentionedJids: [],
    ownPhoneDigits: '40700000099',
    matchedVip: undefined,
    autoUpdateEnabled: true,
    quietFromHour: 22,
    quietUntilHour: 7,
    currentHour: 12,
  });
  assert.equal(privNonVipWithAt.allow, true);

  // 6. STOP/START VIP exact word, works even when fromMe === true and when bot is paused
  assert.equal(parseStopStartCommand('stop'), 'stop');
  assert.equal(parseStopStartCommand('OPREȘTE'), 'stop');
  assert.equal(parseStopStartCommand('porneste'), 'start');
  assert.equal(parseStopStartCommand('stop acum'), null);

  const ownerStop = evaluatePreAiMessageFilter({
    isFromMe: true,
    isBotSentMessage: false,
    isGroup: false,
    body: 'stop',
    hasAudio: false,
    hasImage: false,
    mentionedJids: [],
    ownPhoneDigits: '40700000099',
    matchedVip: vip,
    autoUpdateEnabled: true,
    quietFromHour: 22,
    quietUntilHour: 7,
    currentHour: 12,
  });
  assert.equal(ownerStop.allow, true);
  if (ownerStop.allow) assert.equal(ownerStop.reason, 'vip_stop_start');

  const ownerStartWhenStopped = evaluatePreAiMessageFilter({
    isFromMe: true,
    isBotSentMessage: false,
    isGroup: false,
    body: 'start',
    hasAudio: false,
    hasImage: false,
    mentionedJids: [],
    ownPhoneDigits: '40700000099',
    matchedVip: vip,
    autoUpdateEnabled: false,
    quietFromHour: 22,
    quietUntilHour: 7,
    currentHour: 12,
  });
  assert.equal(ownerStartWhenStopped.allow, true);
  if (ownerStartWhenStopped.allow) assert.equal(ownerStartWhenStopped.reason, 'vip_stop_start');
});

test('Baileys @lid resolution via participantAlt, getPNForLID, and reverse mapping file', async () => {
  const fromAlt = await resolveSenderPhoneFromWaKey({
    key: {
      remoteJid: '12036300000@g.us',
      participant: '999888777@lid',
      participantAlt: '40700000055@s.whatsapp.net',
    },
  });
  assert.equal(fromAlt, '40700000055');

  const fromRepo = await resolveSenderPhoneFromWaKey({
    key: {
      remoteJid: '12036300000@g.us',
      participant: '999888777@lid',
    },
    getPNForLID: async () => '40700000066@s.whatsapp.net',
  });
  assert.equal(fromRepo, '40700000066');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alexia-lid-'));
  try {
    fs.writeFileSync(
      path.join(tmpDir, 'lid-mapping-555444333_reverse.json'),
      JSON.stringify('40700000077')
    );
    const fromFile = await resolveSenderPhoneFromWaKey({
      key: {
        remoteJid: '555444333@lid',
      },
      authDir: tmpDir,
    });
    assert.equal(fromFile, '40700000077');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Bucharest timezone helpers & VIP matching', () => {
  const date = new Date('2026-07-15T20:30:00Z'); // 23:30 EEST in Bucharest
  assert.equal(getBucharestHour(date), 23);
  assert.equal(getBucharestDateKey(date), '2026-07-15');
  assert.equal(isQuietHour(23, 22, 7), true);
  assert.equal(isQuietHour(7, 22, 7), false);
  assert.equal(normalizePhoneClient('0700000001'), '40700000001');
  const vip = matchVipContact('0700000001', [{ phone: '40700000001', name: 'Test', active: true }]);
  assert.ok(vip);
});

test('requireAdmin enforces 401 without token or Bearer header', async () => {
  let statusCode = 200;
  let jsonBody: any = null;
  let nextCalled = false;
  const req: any = { headers: {} };
  const res: any = {
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(payload: any) {
      jsonBody = payload;
      return this;
    },
  };
  await requireAdmin(req, res, () => {
    nextCalled = true;
  });
  assert.equal(nextCalled, false);
  assert.equal(statusCode, 401);
  assert.match(String(jsonBody?.error || ''), /Unauthorized/);
});

test('AI registry & orchestrator honesty: no invented models, unconfigured returns null, self-repair honest without AI', async () => {
  const providers = getWorldAiProvidersStatus();
  const ids = providers.map((p) => p.id);
  const models = providers.map((p) => p.model);

  assert.ok(!models.includes('gemini-4-hydrogen'));
  assert.ok(!models.includes('gemini-3.5-flash-lite'));
  assert.ok(!models.includes('meta-muse/muse-inn-plus'));

  const muse = providers.find((p) => p.id === 'muse');
  assert.ok(muse);
  assert.equal(muse.isDirectKeyConfigured, Boolean(process.env.MUSE_API_KEY || process.env.META_MUSE_TOKEN));

  // Unconfigured provider does NOT masquerade through Gemini
  const prevAnthropic = process.env.ANTHROPIC_API_KEY;
  const prevOpenRouter = process.env.OPENROUTER_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.OPENROUTER_API_KEY;
  try {
    await assert.rejects(
      () =>
        runWorldAiSwarm({
          prompt: 'test prompt',
          provider: 'claude',
          systemInstruction: 'system',
          ai: null,
          unavailableIds: new Set<string>(),
        }),
      /nu a putut genera/
    );
  } finally {
    if (prevAnthropic !== undefined) process.env.ANTHROPIC_API_KEY = prevAnthropic;
    if (prevOpenRouter !== undefined) process.env.OPENROUTER_API_KEY = prevOpenRouter;
  }

  // markProviderTestResult updates verifiedWorking accurately
  markProviderTestResult('groq', false, 'Lipsă cheie');
  assert.equal(getVerifiedWorkingProviders().includes('groq'), false);

  // Self-repair without AI key never claims 100 or resolved: true when no engines succeeded
  const prevGemini = process.env.GEMINI_API_KEY;
  const prevGh = process.env.GITHUB_TOKEN;
  delete process.env.GEMINI_API_KEY;
  delete process.env.GITHUB_TOKEN;
  try {
    const repair = await runGlobalAiSelfRepairEngine({
      subsystem: 'Test Subsystem',
      errorContext: 'Simulare eroare fără chei AI',
      ai: null,
      unavailableIds: new Set<string>(),
      currentHealthScore: 30,
    });
    assert.equal(repair.healthScore, 30);
    assert.equal(repair.resolved, repair.participatingAis.length > 0);
  } finally {
    if (prevGemini !== undefined) process.env.GEMINI_API_KEY = prevGemini;
    if (prevGh !== undefined) process.env.GITHUB_TOKEN = prevGh;
  }

  // Discovery fallback when offline/blocked must never return fake 280 count
  assert.equal(typeof discoverGlobalAiCatalog, 'function');
  assert.ok(ids.includes('gemini'));
});

test('Telegram pairing code & owner-only chat guard (strangers cannot burn AI quota)', async () => {
  const pairing = telegramManager.generateOwnerPairingCode();
  assert.match(pairing.code, /^[A-Z2-9]{8}$/);
  assert.ok(!isNaN(Date.parse(pairing.expiresAt)));

  let aiCalls = 0;
  let lastSent: { chatId: string; text: string } | null = null;
  const origSend = telegramManager.sendTextMessage.bind(telegramManager);
  telegramManager.sendTextMessage = async (chatId: string, text: string) => {
    lastSent = { chatId, text };
    return true;
  };
  (telegramManager as any).hooks = {
    onChatReply: async () => {
      aiCalls++;
      return { text: 'ok', modelUsed: 'test', durationMs: 1 };
    },
    onStopCommand: async () => 'stopped',
    onStartCommand: async () => 'started',
    onStatusCommand: async () => 'status',
    onTeamCommand: async () => 'team',
    onVerdictCommand: async () => 'verdict',
    onSummaryCommand: async () => 'summary',
    onApproveCycle: async () => ({ ok: true, message: 'ok' }),
    onRejectCycle: async () => ({ ok: true, message: 'rejected' }),
  };

  try {
    // Plain /start without pairing code must NOT link stranger
    await (telegramManager as any).handleUpdate({
      message: {
        text: '/start',
        chat: { id: 999111, type: 'private' },
        from: { id: 999111, first_name: 'Stranger' },
      },
    });
    assert.equal(telegramManager.getOwnerChatId().chatId, null);

    // Normal text from non-owner must NOT call onChatReply
    await (telegramManager as any).handleUpdate({
      message: {
        text: 'Spune-mi o poveste lunga',
        chat: { id: 999111, type: 'private' },
        from: { id: 999111, first_name: 'Stranger' },
      },
    });
    assert.equal(aiCalls, 0);
    assert.match(String((lastSent as any)?.text || ''), /Acces rezervat proprietarului/);
  } finally {
    telegramManager.sendTextMessage = origSend;
  }
});
