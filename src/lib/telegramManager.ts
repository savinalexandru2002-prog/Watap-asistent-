      const isPrivateChat = cq.message?.chat?.type === 'private' || !cq.message?.chat;
      if (!isPrivateChat) {
        await this.callTelegramApi('answerCallbackQuery', {
          callback_query_id: cqId,
          text: 'Butoanele inline funcționează doar în chat privat.',
          show_alert: true,
        });
        this.addLog({
          timestamp: new Date().toISOString(),
          chatId: maskChatId(chatId) || 'group',
          senderName,
          username,
          isOwner,
          direction: 'callback',
          action: 'command_denied',
          incomingText: data,
          reason: 'Buton inline apăsat într-un grup (permis doar în privat).',
        });
        return;
      }