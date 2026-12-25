
test('Point 5 & 6: /bau on Pause notes in class with 0 AI calls, unknown command lists /poza, /fundal and /fiica, and inline callback in group is refused', async () => {
  const tgSent: string[] = [];
  const prevSend = telegramManager.sendTextMessage;
  telegramManager.sendTextMessage = (async (_cid: string, txt: string) => { tgSent.push(txt); return true; }) as any;

  let realAiCalls = 0;
  try {
    telegramManager.configureForTest({
      ownerChatId: '777111222',
      enabled: true,
      hooks: {
        onChatReply: async () => { realAiCalls += 1; return { text: 'ok', modelUsed: 'test', durationMs: 1 }; },
        onStopCommand: async () => 'oprit',
        onStartCommand: async () => 'pornit',
        onStatusCommand: async () => 'status',
        onTeamCommand: async () => 'echipa',
        onVerdictCommand: async () => 'verdict',
        onSummaryCommand: async () => 'rezumat',
        onApproveCycle: async () => ({ ok: true, message: 'ok' }),
        onRejectCycle: async () => ({ ok: true, message: 'ok' }),
        isBauEnabled: () => false, // Pause
        onBauInstruction: async ({ instruction }) => {
          addClassroomDiscussion({ sender: 'Alexandru', senderRole: 'Profesor', message: instruction, isOwner: true });
          return { ok: false, needsApproval: false, message: '⏸️ Bau este pe PAUZĂ — instrucțiunea a fost notată în Clasa AI fără apeluri AI. Trimite /bau_start pentru a reporni autonomia.' };
        },
      },
    });

    // 1. /bau on Pause notes in class with 0 real AI calls
    await telegramManager.handleIncomingUpdateForTest({
      message: {
        message_id: 50,
        date: Math.floor(Date.now() / 1000),
        chat: { id: 777111222, type: 'private' },
        from: { id: 777111222, first_name: 'Alexandru' },
        text: '/bau fa test pauza',
      },
    });
    assert.equal(realAiCalls, 0, 'Zero real AI calls must be made on Pause');
    assert.ok(tgSent.some((m) => m.includes('PAUZĂ')));

    // 4 & 5. Unknown command lists /poza, /fundal and /fiica
    tgSent.length = 0;
    await telegramManager.handleIncomingUpdateForTest({
      message: {
        message_id: 51,
        date: Math.floor(Date.now() / 1000),
        chat: { id: 777111222, type: 'private' },
        from: { id: 777111222, first_name: 'Alexandru' },
        text: '/necunoscut_test',
      },
    });
    const unknownReply = tgSent.join('\n');
    assert.ok(unknownReply.includes('/poza'));
    assert.ok(unknownReply.includes('/fundal'));
    assert.ok(unknownReply.includes('/fiica'));

    // 2. Inline callback query in group is refused
    const cbSent: string[] = [];
    (telegramManager as any).callTelegramApi = async (method: string, body: any) => {
      if (method === 'answerCallbackQuery') {
        cbSent.push(body.text);
      }
      return { ok: true };
    };
    await (telegramManager as any).handleUpdate({
      callback_query: {
        id: 'cb_123',
        data: 'tg_approve:1',
        from: { id: 777111222, first_name: 'Alexandru' },
        message: { chat: { id: -100444, type: 'group' } },
      },
    });
    assert.ok(cbSent.some((t) => t.includes('doar în chat privat') || t.includes('doar în chat privat') || t.includes('doar în chat privat') || t.includes('doar în chat privat') || t.includes('doar')));
  } finally {
    telegramManager.sendTextMessage = prevSend;
  }
});
