'use client';

import { Suspense, useCallback, useEffect, useState, type FormEvent } from 'react';
import { useSearchParams } from 'next/navigation';
import { Megaphone, Send } from 'lucide-react';
import {
  Button,
  EmptyState,
  Input,
  PageHeader,
  SectionHeader,
  SettingsGroup,
  Skeleton,
} from '@/components/ui';
import { apiFetch } from '@/lib/api-client';
import { formatDateTime } from '@/lib/format';
import { useToast } from '@/lib/toast-context';

interface InboxThread {
  userCode: string;
  fullName: string;
  lastMessage: string;
  lastAt: string;
  unreadCount: number;
}

interface ChatMessage {
  id: string;
  senderRole: 'member' | 'admin';
  body: string;
  createdAt: string;
}

function AdminSupportInboxContent() {
  const searchParams = useSearchParams();
  const { toast } = useToast();
  const [query, setQuery] = useState('');
  const [threads, setThreads] = useState<InboxThread[]>([]);
  const [loadingInbox, setLoadingInbox] = useState(true);

  const [selectedUser, setSelectedUser] = useState<string>(searchParams.get('user') || '');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingChat, setLoadingChat] = useState(false);
  const [replyBody, setReplyBody] = useState('');
  const [sendingReply, setSendingReply] = useState(false);

  const [broadcastTitle, setBroadcastTitle] = useState('');
  const [broadcastMessage, setBroadcastMessage] = useState('');
  const [sendingBroadcast, setSendingBroadcast] = useState(false);

  const loadInbox = useCallback(async () => {
    setLoadingInbox(true);
    try {
      const qs = query.trim() ? `?q=${encodeURIComponent(query.trim())}` : '';
      const res = await apiFetch<{ items: InboxThread[] }>(`/api/v1/admin/support/inbox${qs}`);
      setThreads(res.items);
    } catch (err) {
      toast({
        title: 'Failed to load inbox',
        description: err instanceof Error ? err.message : 'Please try again.',
        tone: 'danger',
      });
    } finally {
      setLoadingInbox(false);
    }
  }, [query, toast]);

  const loadChat = useCallback(
    async (userCode: string) => {
      if (!userCode) return;
      setLoadingChat(true);
      try {
        const res = await apiFetch<{ items: ChatMessage[] }>(
          `/api/v1/admin/support/chat/${encodeURIComponent(userCode)}`,
        );
        setMessages(res.items);
      } catch (err) {
        toast({
          title: 'Failed to load conversation',
          description: err instanceof Error ? err.message : 'Please try again.',
          tone: 'danger',
        });
      } finally {
        setLoadingChat(false);
      }
    },
    [toast],
  );

  useEffect(() => {
    queueMicrotask(() => {
      void loadInbox();
    });
  }, [loadInbox]);

  useEffect(() => {
    if (selectedUser) {
      queueMicrotask(() => {
        void loadChat(selectedUser);
      });
    }
  }, [loadChat, selectedUser]);

  const handleReply = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedUser || !replyBody.trim()) return;
    setSendingReply(true);
    try {
      await apiFetch(`/api/v1/admin/support/chat/${encodeURIComponent(selectedUser)}`, {
        method: 'POST',
        json: { body: replyBody.trim() },
      });
      setReplyBody('');
      await loadChat(selectedUser);
      await loadInbox();
    } catch (err) {
      toast({
        title: 'Reply failed',
        description: err instanceof Error ? err.message : 'Unable to send reply.',
        tone: 'danger',
      });
    } finally {
      setSendingReply(false);
    }
  };

  const handleBroadcast = async (e: FormEvent) => {
    e.preventDefault();
    if (!broadcastMessage.trim()) return;
    setSendingBroadcast(true);
    try {
      await apiFetch('/api/v1/admin/support/broadcast', {
        method: 'POST',
        json: {
          title: broadcastTitle.trim() || undefined,
          message: broadcastMessage.trim(),
        },
      });
      toast({ title: 'Broadcast sent to all members', tone: 'success' });
      setBroadcastTitle('');
      setBroadcastMessage('');
    } catch (err) {
      toast({
        title: 'Broadcast failed',
        description: err instanceof Error ? err.message : 'Unable to publish broadcast.',
        tone: 'danger',
      });
    } finally {
      setSendingBroadcast(false);
    }
  };

  return (
    <div className="mx-auto max-w-[1440px] space-y-6">
      <PageHeader
        title="Support Inbox & Broadcasts"
        subtitle="1-to-1 escaped plain-text member conversations and global announcements."
        onRefresh={() => {
          void loadInbox();
          if (selectedUser) void loadChat(selectedUser);
        }}
        refreshing={loadingInbox || loadingChat}
      />

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Thread List */}
        <div className="space-y-2 lg:col-span-4">
          <SectionHeader title="Member Threads" />
          <SettingsGroup>
            <div className="border-b border-border-subtle p-3">
              <Input
                aria-label="Search support inbox"
                placeholder="Search member ID or name"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <div className="max-h-[420px] overflow-y-auto">
              {loadingInbox && threads.length === 0 ? (
                <div className="space-y-2 p-3">
                  <Skeleton className="h-14 w-full" />
                  <Skeleton className="h-14 w-full" />
                  <Skeleton className="h-14 w-full" />
                </div>
              ) : threads.length === 0 ? (
                <div className="p-6">
                  <EmptyState title="No threads found" description="Try clearing the search query." />
                </div>
              ) : (
                threads.map((t) => {
                  const active = t.userCode === selectedUser;
                  return (
                    <button
                      key={t.userCode}
                      type="button"
                      onClick={() => setSelectedUser(t.userCode)}
                      className={`flex w-full flex-col gap-1 border-b border-border-subtle px-4 py-3 text-left transition-colors last:border-b-0 ${
                        active ? 'bg-card-selected' : 'hover:bg-hover'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-semibold text-foreground">
                          {t.userCode}
                        </span>
                        {t.unreadCount > 0 ? (
                          <span className="rounded-full bg-brand-primary px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-on-brand">
                            {t.unreadCount}
                          </span>
                        ) : null}
                      </div>
                      <span className="text-xs font-medium text-foreground-secondary">{t.fullName}</span>
                      <p className="truncate text-[11px] text-foreground-tertiary">{t.lastMessage}</p>
                    </button>
                  );
                })
              )}
            </div>
          </SettingsGroup>
        </div>

        {/* 1-to-1 Chat Panel */}
        <div className="space-y-2 lg:col-span-8">
          <SectionHeader
            title={selectedUser ? `Chat with ${selectedUser}` : 'Select a Conversation'}
            description="Plain-text escaped messages (max 2,000 characters)."
          />
          <SettingsGroup className="flex min-h-[460px] flex-col">
            <div className="flex-1 space-y-3 overflow-y-auto p-4">
              {!selectedUser ? (
                <EmptyState
                  title="No member selected"
                  description="Pick a conversation on the left or open this page via a member CRM profile."
                />
              ) : loadingChat ? (
                <div className="space-y-3">
                  <Skeleton className="h-12 w-2/3" />
                  <Skeleton className="ml-auto h-12 w-2/3" />
                </div>
              ) : messages.length === 0 ? (
                <EmptyState title="No messages yet" description="Start the conversation below." />
              ) : (
                messages.map((m) => {
                  const isAdmin = m.senderRole === 'admin';
                  return (
                    <div key={m.id} className={`flex flex-col ${isAdmin ? 'items-end' : 'items-start'}`}>
                      <div
                        className={`max-w-[85%] rounded-md border px-3 py-2 text-[13px] whitespace-pre-wrap break-words ${
                          isAdmin
                            ? 'border-border-accent bg-card-selected text-foreground'
                            : 'border-border-default bg-surface-2 text-foreground'
                        }`}
                      >
                        {m.body}
                      </div>
                      <span className="mt-1 text-[11px] tabular-nums text-foreground-tertiary">
                        {isAdmin ? 'Operator' : selectedUser} · {formatDateTime(m.createdAt)}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
            <form onSubmit={handleReply} className="border-t border-border-subtle bg-surface-2 p-3">
              <textarea
                rows={3}
                maxLength={2000}
                aria-label="Reply message to member"
                placeholder={selectedUser ? `Reply to ${selectedUser}...` : 'Select a member first'}
                value={replyBody}
                onChange={(e) => setReplyBody(e.target.value)}
                disabled={!selectedUser || sendingReply}
                className="w-full resize-none rounded-sm border border-border-default bg-input px-3 py-2 text-[13px] text-foreground placeholder:text-foreground-tertiary focus:border-border-accent-strong focus:outline-none disabled:opacity-50"
              />
              <div className="mt-2 flex items-center justify-between">
                <span className="text-[11px] tabular-nums text-foreground-tertiary">
                  {replyBody.length} / 2000
                </span>
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  loading={sendingReply}
                  disabled={!selectedUser || !replyBody.trim()}
                >
                  <Send className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                  Send Reply
                </Button>
              </div>
            </form>
          </SettingsGroup>
        </div>
      </div>

      {/* Broadcast to All Users */}
      <form onSubmit={handleBroadcast} className="max-w-[720px] space-y-2">
        <SectionHeader
          title="Broadcast to All Users"
          description="Publishes a read-only announcement to every member's Support & Broadcasts feed."
        />
        <SettingsGroup>
          <div className="space-y-4 p-4">
            <Input
              label="Broadcast Title (optional)"
              placeholder="Scheduled Maintenance / Closing Reminder"
              value={broadcastTitle}
              onChange={(e) => setBroadcastTitle(e.target.value)}
            />
            <div className="space-y-1">
              <label htmlFor="broadcast-message" className="block text-xs font-medium text-foreground-secondary">
                Broadcast Message
              </label>
              <textarea
                id="broadcast-message"
                rows={4}
                maxLength={2000}
                required
                placeholder="Write plain-text announcement..."
                value={broadcastMessage}
                onChange={(e) => setBroadcastMessage(e.target.value)}
                className="w-full resize-none rounded-sm border border-border-default bg-input px-3 py-2 text-[13px] text-foreground placeholder:text-foreground-tertiary focus:border-border-accent-strong focus:outline-none"
              />
            </div>
            <div className="flex justify-end">
              <Button type="submit" variant="primary" loading={sendingBroadcast} disabled={!broadcastMessage.trim()}>
                <Megaphone className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                Publish Broadcast
              </Button>
            </div>
          </div>
        </SettingsGroup>
      </form>
    </div>
  );
}

export default function AdminSupportInboxPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full" />}>
      <AdminSupportInboxContent />
    </Suspense>
  );
}
