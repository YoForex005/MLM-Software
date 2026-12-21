'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Check, CheckCheck, Megaphone, Send, ShieldAlert } from 'lucide-react';
import {
  Button,
  EmptyState,
  PageHeader,
  SectionHeader,
  SettingsGroup,
  Skeleton,
} from '@/components/ui';
import { apiFetch } from '@/lib/api-client';
import { formatDateTime } from '@/lib/format';
import { useToast } from '@/lib/toast-context';

interface ChatMessage {
  id: string;
  senderRole: 'member' | 'admin';
  body: string;
  createdAt: string;
  readAt: string | null;
}

interface BroadcastItem {
  id: string;
  title: string | null;
  message: string;
  createdAt: string;
}

interface SupportResponse {
  messages: ChatMessage[];
  broadcasts: BroadcastItem[];
  impersonating?: boolean;
}

const MAX_LEN = 2000;

export default function MemberSupportPage() {
  const { toast } = useToast();
  const [data, setData] = useState<SupportResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);

  const loadSupport = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<SupportResponse>('/api/v1/member/support');
      setData(res);
    } catch (err) {
      toast({
        title: 'Unable to load support feed',
        description: err instanceof Error ? err.message : 'Please try again.',
        tone: 'danger',
      });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    queueMicrotask(() => {
      void loadSupport();
    });
  }, [loadSupport]);

  const isImpersonating = Boolean(data?.impersonating);

  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = body.trim();
    if (!trimmed) return;
    if (trimmed.length > MAX_LEN) {
      toast({ title: 'Message too long', description: `Maximum ${MAX_LEN} characters.`, tone: 'warning' });
      return;
    }
    setSending(true);
    try {
      await apiFetch('/api/v1/member/support', {
        method: 'POST',
        json: { body: trimmed },
      });
      setBody('');
      await loadSupport();
    } catch (err) {
      toast({
        title: 'Message failed',
        description: err instanceof Error ? err.message : 'Unable to send message.',
        tone: 'danger',
      });
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="mx-auto max-w-[1440px] space-y-6">
      <PageHeader
        title="Support & Broadcasts"
        subtitle="Direct 1-to-1 encrypted plain-text channel with Vantora operations and read-only platform notices."
        onRefresh={loadSupport}
        refreshing={loading}
      />

      {isImpersonating ? (
        <div className="flex items-center gap-2 rounded-md border border-status-danger-border bg-status-danger-bg px-3.5 py-2.5 text-xs text-status-danger-text">
          <ShieldAlert className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
          Sending support messages is blocked during read-only impersonation.
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* 1-to-1 Support Chat */}
        <div className="flex flex-col space-y-2 lg:col-span-7">
          <SectionHeader title="1-to-1 Support Chat" description="Plain text only (strictly escaped, max 2,000 characters)." />
          <SettingsGroup className="flex min-h-[460px] flex-col">
            <div className="flex-1 space-y-3 overflow-y-auto p-4">
              {loading && !data ? (
                <div className="space-y-3">
                  <Skeleton className="h-14 w-2/3" />
                  <Skeleton className="ml-auto h-14 w-2/3" />
                  <Skeleton className="h-14 w-1/2" />
                </div>
              ) : (data?.messages.length ?? 0) === 0 ? (
                <EmptyState
                  title="No messages yet"
                  description="Send a message below to start a private conversation with Vantora Support."
                />
              ) : (
                data!.messages.map((msg) => {
                  const mine = msg.senderRole === 'member';
                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}
                    >
                      <div
                        className={`max-w-[85%] rounded-md border px-3 py-2 text-[13px] leading-relaxed whitespace-pre-wrap break-words ${
                          mine
                            ? 'border-border-accent bg-card-selected text-foreground'
                            : 'border-border-default bg-surface-2 text-foreground'
                        }`}
                      >
                        {msg.body}
                      </div>
                      <div className="mt-1 flex items-center gap-1.5 text-[11px] tabular-nums text-foreground-tertiary">
                        <span>{mine ? 'You' : 'Support'}</span>
                        <span>·</span>
                        <span>{formatDateTime(msg.createdAt)}</span>
                        {mine ? (
                          msg.readAt ? (
                            <CheckCheck className="h-3.5 w-3.5 text-status-success-text" strokeWidth={1.5} aria-label="Read" />
                          ) : (
                            <Check className="h-3.5 w-3.5 text-foreground-tertiary" strokeWidth={1.5} aria-label="Sent" />
                          )
                        ) : null}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <form
              onSubmit={handleSend}
              className="border-t border-border-subtle bg-surface-2 p-3"
            >
              <textarea
                rows={3}
                maxLength={MAX_LEN}
                aria-label="Support message"
                placeholder="Write a plain-text message to support..."
                value={body}
                onChange={(e) => setBody(e.target.value)}
                disabled={isImpersonating || sending}
                className="w-full resize-none rounded-sm border border-border-default bg-input px-3 py-2 text-[13px] text-foreground placeholder:text-foreground-tertiary focus:border-border-accent-strong focus:outline-none disabled:opacity-50"
              />
              <div className="mt-2 flex items-center justify-between gap-2">
                <span className="text-[11px] tabular-nums text-foreground-tertiary">
                  {body.length} / {MAX_LEN}
                </span>
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  loading={sending}
                  disabled={isImpersonating || !body.trim()}
                >
                  <Send className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                  Send Message
                </Button>
              </div>
            </form>
          </SettingsGroup>
        </div>

        {/* Admin Broadcasts Feed */}
        <div className="space-y-2 lg:col-span-5">
          <SectionHeader title="Admin Broadcasts" description="Read-only announcements published to members." />
          <SettingsGroup>
            {loading && !data ? (
              <div className="space-y-3 p-4">
                <Skeleton className="h-20 w-full" />
                <Skeleton className="h-20 w-full" />
              </div>
            ) : (data?.broadcasts.length ?? 0) === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={<Megaphone className="h-5 w-5" strokeWidth={1.5} />}
                  title="No broadcasts"
                  description="Official operations announcements will appear here."
                />
              </div>
            ) : (
              <div>
                {data!.broadcasts.map((item) => (
                  <article
                    key={item.id}
                    className="border-t border-border-subtle p-4 first:border-t-0"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-[13px] font-semibold text-foreground">
                        {item.title || 'Platform Notice'}
                      </h3>
                      <span className="shrink-0 text-[11px] tabular-nums text-foreground-tertiary">
                        {formatDateTime(item.createdAt)}
                      </span>
                    </div>
                    <p className="mt-1.5 whitespace-pre-wrap break-words text-[13px] leading-relaxed text-foreground-secondary">
                      {item.message}
                    </p>
                  </article>
                ))}
              </div>
            )}
          </SettingsGroup>
        </div>
      </div>
    </div>
  );
}
