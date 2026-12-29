import { withDbRetry } from './index.ts';
import { waMessages } from './schema.ts';
import { desc, sql } from 'drizzle-orm';
import { redactSecretsBeforeAi, redactJournalText, maskContactPhone, maskSenderDisplayName } from '../lib/secretRedactor.ts';

export async function saveWaMessage(data: {
  msgId: string;
  sender: string;
  senderName?: string;
  text: string;
  aiReply?: string;
  modelUsed?: string;
  isFromMe?: boolean;
}) {
  try {
    const safeSender = maskContactPhone(data.sender) || 'contact';
    const safeSenderName = maskSenderDisplayName(data.senderName, data.sender);
    const safeText = redactJournalText(String(data.text || ''));
    const safeReply = data.aiReply ? redactJournalText(String(data.aiReply)) : null;
    const result = await withDbRetry(
      (db) =>
        db
          .insert(waMessages)
          .values({
            msgId: data.msgId,
            sender: safeSender,
            senderName: safeSenderName,
            text: safeText,
            aiReply: safeReply,
            modelUsed: data.modelUsed || null,
            isFromMe: data.isFromMe || false,
          })
          .onConflictDoNothing()
          .returning(),
      'saveWaMessage'
    );
    return result[0] ?? null;
  } catch (error) {
    console.error('Database error saving message:', redactSecretsBeforeAi(error instanceof Error ? error.message : String(error)));
    // Non-fatal, do not crash message handler
    return null;
  }
}

export function maskWaMessageRowForDisplay<T extends { sender?: string | null; senderName?: string | null; text?: string | null; aiReply?: string | null }>(row: T): T {
  const rawSender = String(row.sender || '');
  return {
    ...row,
    sender: maskContactPhone(rawSender) || 'contact',
    senderName: maskSenderDisplayName(row.senderName, rawSender),
    text: redactJournalText(String(row.text || '')),
    aiReply: row.aiReply ? redactJournalText(String(row.aiReply)) : row.aiReply,
  };
}

export async function getRecentWaMessages(limit: number = 50) {
  try {
    const rows = await withDbRetry(
      (db) =>
        db
          .select()
          .from(waMessages)
          .orderBy(desc(waMessages.createdAt))
          .limit(limit),
      'getRecentWaMessages'
    );
    return rows.map((r) => maskWaMessageRowForDisplay(r));
  } catch (error) {
    console.error('Database error fetching messages:', redactSecretsBeforeAi(error instanceof Error ? error.message : String(error)));
    return [];
  }
}

export async function countWaMessages(): Promise<number> {
  try {
    const rows = await withDbRetry(
      (db) => db.select({ count: sql<number>`count(*)::int` }).from(waMessages),
      'countWaMessages'
    );
    return Number(rows[0]?.count ?? 0);
  } catch (error) {
    console.error('Database error counting messages:', redactSecretsBeforeAi(error instanceof Error ? error.message : String(error)));
    return 0;
  }
}
