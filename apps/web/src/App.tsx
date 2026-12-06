import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { AuthScreen } from './components/auth/AuthScreen';
import { OnboardingModal } from './components/auth/OnboardingModal';
import { UnlockKeysModal } from './components/auth/UnlockKeysModal';
import { ChatViewport } from './components/chat/ChatViewport';
import { StarredMessagesModal } from './components/chat/StarredMessagesModal';
import { UsernameSearchModal } from './components/discovery/UsernameSearchModal';
import { Sidebar } from './components/layout/Sidebar';
import { SettingsCenterModal } from './components/settings/SettingsCenterModal';
import { ThemeStudioModal } from './components/themes/ThemeStudioModal';
import { decryptMessageText } from './lib/crypto';
import { localDb } from './lib/db';
import { getChatSocket } from './lib/socket';
import { supabase } from './lib/supabase';
import { useAuthStore } from './stores/auth.store';
import { useChatStore } from './stores/chat.store';

const queryClient = new QueryClient();

export function App() {
  const {
    initialized,
    authUserId,
    onboarded,
    needsKeyUnlock,
    initialize,
    refreshAccount,
    signOut,
  } = useAuthStore();

  const {
    conversations,
    activeConversationId,
    loadConversations,
    loadThemes,
    setSocketConnected,
    flushOutbox,
    handleIncomingMessage,
    handleTypingUpdate,
    handlePresenceUpdate,
    handleReceiptUpdate,
    applyThemeLocally,
  } = useChatStore();

  const [newChatOpen, setNewChatOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [themeStudioOpen, setThemeStudioOpen] = useState(false);
  const [starredOpen, setStarredOpen] = useState(false);

  useEffect(() => {
    initialize();

    if (!supabase) return;
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_IN') {
        refreshAccount();
      } else if (event === 'SIGNED_OUT') {
        useAuthStore.setState({ authUserId: null, onboarded: false, profile: null });
      }
    });
    return () => data.subscription.unsubscribe();
  }, [initialize, refreshAccount]);

  // Load conversations & wire Socket.IO listeners once onboarded
  useEffect(() => {
    if (!authUserId || !onboarded) return;
    loadThemes().catch(() => {});
    loadConversations().catch(() => {});

    const socket = getChatSocket();
    if (!socket) return;

    const onConnect = () => {
      setSocketConnected(true);
      flushOutbox().catch(() => {});
    };
    const onDisconnect = () => setSocketConnected(false);

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('message:new', (msg) => {
      handleIncomingMessage(msg);
    });
    socket.on('message:edited', async ({ conversationId, messageId, ciphertext, iv, editedAt }) => {
      const existing = await localDb.messages.get(messageId);
      if (!existing) return;
      const rk = await localDb.roomKeys.get(`${conversationId}:${existing.keyVersion}`);
      if (rk) {
        const plaintext = await decryptMessageText(ciphertext, iv, rk.roomKeyBase64);
        await localDb.messages.update(messageId, {
          plaintext,
          ciphertext,
          iv,
          isEdited: true,
          editedAt,
        });
      }
    });
    socket.on('message:deleted', async ({ messageId, deletedForEveryoneAt }) => {
      await localDb.messages.update(messageId, {
        deletedForEveryoneAt,
        plaintext: 'This message was deleted',
      });
    });
    socket.on('message:reaction', async ({ messageId, userId, emoji, action }) => {
      const existing = await localDb.messages.get(messageId);
      if (!existing) return;
      const filtered = existing.reactions.filter(
        (r) => !(r.userId === userId && r.emoji === emoji),
      );
      if (action === 'add') {
        filtered.push({ userId, emoji, createdAt: new Date().toISOString() });
      }
      await localDb.messages.update(messageId, { reactions: filtered });
    });
    socket.on('receipt:delivered', ({ conversationId, upToSeq }) => {
      handleReceiptUpdate(conversationId, 'delivered', upToSeq);
    });
    socket.on('receipt:read', ({ conversationId, upToSeq }) => {
      handleReceiptUpdate(conversationId, 'read', upToSeq);
    });
    socket.on('typing:update', ({ conversationId, userId, isTyping }) => {
      handleTypingUpdate(conversationId, userId, isTyping);
    });
    socket.on('presence:update', ({ userId, isOnline, lastSeenAt }) => {
      handlePresenceUpdate(userId, isOnline, lastSeenAt);
    });
    socket.on('theme:updated', ({ conversationId, theme }) => {
      applyThemeLocally(conversationId, theme);
    });
    socket.on('session:revoked', () => {
      signOut();
    });

    if (socket.connected) {
      onConnect();
    }

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('message:new');
      socket.off('message:edited');
      socket.off('message:deleted');
      socket.off('message:reaction');
      socket.off('receipt:delivered');
      socket.off('receipt:read');
      socket.off('typing:update');
      socket.off('presence:update');
      socket.off('theme:updated');
      socket.off('session:revoked');
    };
  }, [
    authUserId,
    onboarded,
    loadConversations,
    loadThemes,
    setSocketConnected,
    flushOutbox,
    handleIncomingMessage,
    handleReceiptUpdate,
    handleTypingUpdate,
    handlePresenceUpdate,
    applyThemeLocally,
    signOut,
  ]);

  if (!initialized) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg-app)]">
        <Loader2 className="w-7 h-7 animate-spin text-emerald-500" />
      </div>
    );
  }

  if (!authUserId) {
    return <AuthScreen />;
  }

  if (!onboarded) {
    return <OnboardingModal />;
  }

  const activeConv = conversations.find((c) => c.id === activeConversationId) ?? null;

  return (
    <QueryClientProvider client={queryClient}>
      <div className="h-screen w-screen overflow-hidden flex bg-[var(--bg-app)] text-[var(--text-primary)]">
        <Sidebar
          onOpenNewChat={() => setNewChatOpen(true)}
          onOpenSettings={() => setSettingsOpen(true)}
          onOpenStarred={() => setStarredOpen(true)}
        />
        <ChatViewport onOpenThemeStudio={() => setThemeStudioOpen(true)} />

        {needsKeyUnlock && <UnlockKeysModal />}

        <UsernameSearchModal open={newChatOpen} onClose={() => setNewChatOpen(false)} />

        <SettingsCenterModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />

        <ThemeStudioModal
          open={themeStudioOpen}
          onClose={() => setThemeStudioOpen(false)}
          conversationId={activeConversationId}
          currentChatTheme={activeConv?.customTheme ?? null}
        />

        <StarredMessagesModal open={starredOpen} onClose={() => setStarredOpen(false)} />
      </div>
    </QueryClientProvider>
  );
}

export default App;
