import {
  ConversationActionSchema,
  DeleteMessageSchema,
  EditMessageSchema,
  JumpToDateQuerySchema,
  MessageHistoryQuerySchema,
  ReactionSchema,
  SendMessageSchema,
  StartDmSchema,
} from '@chatme/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import {
  acceptMessageRequest,
  clearChatForUser,
  deleteMessage,
  editMessage,
  getConversationMessages,
  getStarredMessages,
  jumpToDateMessages,
  listConversationsForUser,
  persistMessage,
  startOrGetDm,
  toggleReaction,
  toggleStar,
  updateConversationFlags,
} from '../services/chat.service.js';
import { getIo, getOnlineUserIds } from '../sockets/gateway.js';

export async function conversationsRoutes(app: FastifyInstance) {
  app.get('/conversations', { preHandler: requireAuth }, async (req) => {
    const conversations = await listConversationsForUser(req.authUser!.id, getOnlineUserIds());
    return { conversations };
  });

  app.post('/conversations/dm', { preHandler: requireAuth }, async (req) => {
    const input = StartDmSchema.parse(req.body);
    return startOrGetDm(req.authUser!.id, input);
  });

  app.post('/conversations/:conversationId/accept', { preHandler: requireAuth }, async (req) => {
    const { conversationId } = z.object({ conversationId: z.string().uuid() }).parse(req.params);
    return acceptMessageRequest(req.authUser!.id, conversationId);
  });

  app.patch('/conversations/:conversationId/flags', { preHandler: requireAuth }, async (req) => {
    const { conversationId } = z.object({ conversationId: z.string().uuid() }).parse(req.params);
    const flags = ConversationActionSchema.parse(req.body);
    return updateConversationFlags(req.authUser!.id, conversationId, flags);
  });

  app.post('/conversations/:conversationId/clear', { preHandler: requireAuth }, async (req) => {
    const { conversationId } = z.object({ conversationId: z.string().uuid() }).parse(req.params);
    return clearChatForUser(req.authUser!.id, conversationId);
  });

  app.get('/conversations/:conversationId/messages', { preHandler: requireAuth }, async (req) => {
    const { conversationId } = z.object({ conversationId: z.string().uuid() }).parse(req.params);
    const query = MessageHistoryQuerySchema.parse(req.query);
    return getConversationMessages({
      userId: req.authUser!.id,
      conversationId,
      beforeSeq: query.beforeSeq,
      afterSeq: query.afterSeq,
      limit: query.limit,
    });
  });

  app.get('/conversations/:conversationId/jump-to-date', { preHandler: requireAuth }, async (req) => {
    const { conversationId } = z.object({ conversationId: z.string().uuid() }).parse(req.params);
    const query = JumpToDateQuerySchema.parse(req.query);
    return jumpToDateMessages({
      userId: req.authUser!.id,
      conversationId,
      date: query.date,
      tzOffsetMinutes: query.tzOffsetMinutes,
    });
  });

  // HTTP fallback endpoint for sending messages when socket is still warming up on Render
  app.post('/conversations/:conversationId/messages', { preHandler: requireAuth }, async (req) => {
    const { conversationId } = z.object({ conversationId: z.string().uuid() }).parse(req.params);
    const body = SendMessageSchema.parse({ ...(req.body as object), conversationId });
    const { message, memberIds, deduplicated } = await persistMessage(req.authUser!.id, body);
    if (!deduplicated) {
      const io = getIo();
      for (const memberId of memberIds) {
        io?.to(`user:${memberId}`).emit('message:new', message);
      }
    }
    return { message };
  });

  app.patch('/messages/:messageId', { preHandler: requireAuth }, async (req) => {
    const { messageId } = z.object({ messageId: z.string().uuid() }).parse(req.params);
    const body = EditMessageSchema.parse(req.body);
    const updated = await editMessage(req.authUser!.id, messageId, body.ciphertext, body.iv);
    getIo()?.to(`conv:${updated.conversationId}`).emit('message:edited', {
      conversationId: updated.conversationId,
      messageId: updated.id,
      ciphertext: updated.ciphertext,
      iv: updated.iv,
      editedAt: updated.editedAt!.toISOString(),
    });
    return { ok: true, editedAt: updated.editedAt!.toISOString() };
  });

  app.delete('/messages/:messageId', { preHandler: requireAuth }, async (req) => {
    const { messageId } = z.object({ messageId: z.string().uuid() }).parse(req.params);
    const body = DeleteMessageSchema.parse(req.body);
    const res = await deleteMessage(req.authUser!.id, messageId, body.scope);
    if (res.scope === 'for_everyone') {
      getIo()?.to(`conv:${res.conversationId}`).emit('message:deleted', {
        conversationId: res.conversationId,
        messageId,
        deletedForEveryoneAt: res.deletedAt,
      });
    }
    return res;
  });

  app.post('/messages/:messageId/reactions', { preHandler: requireAuth }, async (req) => {
    const { messageId } = z.object({ messageId: z.string().uuid() }).parse(req.params);
    const body = ReactionSchema.parse(req.body);
    const res = await toggleReaction(req.authUser!.id, messageId, body.emoji);
    getIo()?.to(`conv:${res.conversationId}`).emit('message:reaction', {
      conversationId: res.conversationId,
      messageId,
      userId: req.authUser!.id,
      emoji: body.emoji,
      action: res.action,
    });
    return res;
  });

  app.post('/messages/:messageId/star', { preHandler: requireAuth }, async (req) => {
    const { messageId } = z.object({ messageId: z.string().uuid() }).parse(req.params);
    return toggleStar(req.authUser!.id, messageId);
  });

  app.get('/messages/starred', { preHandler: requireAuth }, async (req) => {
    const messages = await getStarredMessages(req.authUser!.id);
    return { messages };
  });
}
