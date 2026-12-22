'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { AlertCircle, ShieldCheck } from 'lucide-react';
import { BrandEmblem, BrandLockup, Button, Input, ThemeToggle } from '@/components/ui';
import { apiFetch } from '@/lib/api-client';
import { useToast } from '@/lib/toast-context';

export default function AdminConsoleLoginPage() {
  const router = useRouter();
  const { toast } = useToast();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(undefined);
    if (!username.trim() || !password) {
      setError('Operator email and password are required.');
      return;
    }
    if (!/^\d{6}$/.test(totpCode.trim())) {
      setError('Enter the 6-digit TOTP authenticator code.');
      return;
    }
    setLoading(true);
    try {
      await apiFetch('/api/v1/admin/auth/login', {
        method: 'POST',
        skipAuthRefresh: true,
        json: {
          email: username.trim(),
          password,
          totp_code: totpCode.trim(),
        },
      });
      toast({
        title: 'Authenticated',
        description: 'Welcome to Vantora Operations Console.',
        tone: 'success',
      });
      router.replace('/console');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Invalid credentials or TOTP code.';
      setError(msg);
      toast({ title: 'Sign-in failed', description: msg, tone: 'danger' });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="vantora-auth-backdrop flex min-h-screen flex-col">
      <header className="sticky top-0 z-(--z-chrome) flex h-14 shrink-0 items-center justify-between border-b border-border-subtle bg-surface-1 px-4 md:px-6">
        <div className="flex min-w-0 items-center gap-2.5">
          <BrandEmblem size={34} />
          <span className="truncate text-[14px] font-semibold tracking-tight text-foreground">
            Vantora Ops Console
          </span>
        </div>
        <ThemeToggle compact borderless />
      </header>

      <main className="flex flex-1 flex-col items-center justify-center px-4 py-10 md:py-12">
        <div className="mb-7 flex flex-col items-center space-y-3 text-center">
          <BrandLockup variant="auth" showTagline />
          <div className="inline-flex items-center gap-1.5 rounded-full border border-border-accent bg-badge-brand px-3 py-1 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-brand">
            <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
            <span>Isolated Ops Console</span>
          </div>
          <p className="max-w-[380px] text-[12.5px] leading-[1.5] text-foreground-tertiary">
            Restricted operator gateway. Mandatory TOTP 2FA and IP allowlist enforced.
          </p>
        </div>

        <div className="w-full max-w-[440px] rounded-2xl border border-border-default bg-surface-1 p-7 shadow-card">
          <form onSubmit={handleSubmit} className="space-y-4">
            {error ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-status-danger-border bg-status-danger-bg px-3.5 py-2.5 text-[12.5px] leading-[1.45] text-status-danger-text"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                <span>{error}</span>
              </div>
            ) : null}

            <Input
              label="Operator Email"
              name="username"
              autoComplete="username"
              placeholder="admin@vantora-asset.com"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              disabled={loading}
              required
            />
            <Input
              label="Password"
              name="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={loading}
              required
            />
            <Input
              label="6-Digit TOTP Code"
              name="totpCode"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              placeholder="000000"
              value={totpCode}
              onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              className="font-mono tabular-nums tracking-[0.2em]"
              disabled={loading}
              required
            />
            <Button type="submit" variant="primary" loading={loading} className="mt-1 w-full">
              Sign In to Console
            </Button>
          </form>
        </div>

        <p className="mt-6 max-w-[420px] text-center text-[11.5px] leading-[1.45] text-foreground-tertiary">
          All operator sessions, approvals, and impersonation handoffs are immutably audited.
        </p>
      </main>
    </div>
  );
}
