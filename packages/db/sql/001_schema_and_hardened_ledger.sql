-- ============================================================================
-- Vantora Asset Management — v3.0 Complete Schema & Hardened Ledger DDL
-- PostgreSQL 16/17 Compatible · Fully Idempotent (Safe to Re-Run)
-- Primary Keys: App-generated UUIDv7 ONLY (NO DEFAULT gen_random_uuid()!)
-- ============================================================================

-- 0. Extensions & Schema Lockdown
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'citext') THEN
    CREATE EXTENSION citext;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'ltree') THEN
    CREATE EXTENSION ltree;
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vantora_app')
     AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vantora_recon') THEN
    BEGIN
      REVOKE CREATE ON SCHEMA public FROM PUBLIC, vantora_app, vantora_recon;
    EXCEPTION WHEN insufficient_privilege THEN
      RAISE NOTICE 'Skipping REVOKE CREATE ON SCHEMA public (already locked by superuser in 00-roles.sh).';
    END;
  END IF;
END $$;

-- New member sequence: VNT1000001+
CREATE SEQUENCE IF NOT EXISTS public.vnt_member_seq
  AS BIGINT
  START WITH 1000001
  INCREMENT BY 1
  NO CYCLE;

-- ============================================================================
-- 1. Identity, RBAC, Sessions, OTP & Impersonation
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.roles (
  id          UUID PRIMARY KEY,
  code        TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  description TEXT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.roles_permissions (
  role_id    UUID NOT NULL REFERENCES public.roles(id) ON DELETE CASCADE,
  permission TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT pk_roles_permissions PRIMARY KEY (role_id, permission)
);

CREATE TABLE IF NOT EXISTS public.users (
  id                                   UUID PRIMARY KEY,
  member_code                          TEXT NOT NULL UNIQUE,
  legacy_user_code                     TEXT NULL,
  full_name                            TEXT NOT NULL,
  -- NO global UNIQUE(email) — migrated legacy data contains duplicate unverified emails
  email                                CITEXT NULL,
  is_email_verified                    BOOLEAN NOT NULL DEFAULT false,
  contact_issue_flag                   BOOLEAN NOT NULL DEFAULT false,
  phone                                TEXT NULL,
  password_hash                        TEXT NULL,
  must_reset_password                  BOOLEAN NOT NULL DEFAULT false,
  transaction_password_hash            TEXT NULL,
  transaction_password_failed_attempts SMALLINT NOT NULL DEFAULT 0,
  transaction_password_locked_until    TIMESTAMPTZ NULL,
  revoked_before                       TIMESTAMPTZ NULL,
  totp_secret_enc                      TEXT NULL,
  key_version                          SMALLINT NULL,
  last_used_totp_step                  INTEGER NULL,
  status                               TEXT NOT NULL DEFAULT 'pending_setup',
  rank_name                            TEXT NOT NULL DEFAULT 'New Member',
  kyc_tier                             TEXT NOT NULL DEFAULT 'none',
  withdrawal_cooldown_until            TIMESTAMPTZ NULL,
  profile_json                         JSONB NOT NULL DEFAULT '{}'::jsonb,
  activated_at                         TIMESTAMPTZ NULL,
  created_at                           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at                           TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT ck_users_email_non_blank CHECK (
    email IS NULL OR (btrim(email::text) <> '' AND position(' ' IN email::text) = 0)
  ),
  CONSTRAINT ck_users_must_reset_null_pwd CHECK (
    must_reset_password = false OR password_hash IS NULL
  ),
  CONSTRAINT ck_users_status CHECK (
    status IN ('pending_setup', 'active', 'frozen_withdrawals', 'suspended', 'closed')
  ),
  CONSTRAINT ck_users_txn_pwd_attempts CHECK (
    transaction_password_failed_attempts BETWEEN 0 AND 100
  ),
  CONSTRAINT ck_users_kyc_tier CHECK (
    kyc_tier IN ('none', 'legacy_pending', 'verified', 'rejected')
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_users_legacy_user_code
  ON public.users (legacy_user_code) WHERE legacy_user_code IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_users_verified_email
  ON public.users (email) WHERE email IS NOT NULL AND is_email_verified = true;
CREATE INDEX IF NOT EXISTS idx_users_email ON public.users (email);
CREATE INDEX IF NOT EXISTS idx_users_phone ON public.users (phone) WHERE phone IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_users_status_created ON public.users (status, created_at);

CREATE TABLE IF NOT EXISTS public.admin_users (
  id                  UUID PRIMARY KEY,
  role_id             UUID NULL REFERENCES public.roles(id),
  role                TEXT NOT NULL,
  email               CITEXT NOT NULL UNIQUE,
  full_name           TEXT NOT NULL,
  password_hash       TEXT NOT NULL,
  totp_secret_enc     TEXT NOT NULL,
  key_version         SMALLINT NOT NULL DEFAULT 1,
  last_used_totp_step INTEGER NULL,
  revoked_before      TIMESTAMPTZ NULL,
  status              TEXT NOT NULL DEFAULT 'active',
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT ck_admin_users_role CHECK (
    role IN ('super_admin', 'finance_ops', 'compliance_kyc', 'support_readonly')
  ),
  CONSTRAINT ck_admin_users_status CHECK (
    status IN ('active', 'suspended', 'disabled')
  ),
  CONSTRAINT ck_admin_users_email_non_blank CHECK (
    btrim(email::text) <> '' AND position(' ' IN email::text) = 0
  )
);

CREATE TABLE IF NOT EXISTS public.admin_recovery_codes (
  id         UUID PRIMARY KEY,
  admin_id   UUID NOT NULL REFERENCES public.admin_users(id) ON DELETE CASCADE,
  code_hash  TEXT NOT NULL,
  used_at    TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_admin_recovery_code
  ON public.admin_recovery_codes (admin_id, code_hash);
CREATE INDEX IF NOT EXISTS idx_admin_recovery_unused
  ON public.admin_recovery_codes (admin_id) WHERE used_at IS NULL;

CREATE TABLE IF NOT EXISTS public.member_sessions (
  id                 UUID PRIMARY KEY,
  user_id            UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  token_family_id    UUID NOT NULL,
  refresh_hash       TEXT NOT NULL UNIQUE,
  device_cookie_hash TEXT NULL,
  ip_addr            INET NULL,
  ua_hash            TEXT NULL,
  replaced_by_id     UUID NULL,
  rotated_at         TIMESTAMPTZ NULL,
  expires_at         TIMESTAMPTZ NOT NULL,
  revoked_at         TIMESTAMPTZ NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT fk_member_sessions_replaced_by
    FOREIGN KEY (replaced_by_id) REFERENCES public.member_sessions(id)
);

CREATE INDEX IF NOT EXISTS idx_member_sessions_family ON public.member_sessions (token_family_id);
CREATE INDEX IF NOT EXISTS idx_member_sessions_active
  ON public.member_sessions (user_id, expires_at) WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS public.admin_sessions (
  id              UUID PRIMARY KEY,
  admin_id        UUID NOT NULL REFERENCES public.admin_users(id) ON DELETE CASCADE,
  token_family_id UUID NOT NULL,
  refresh_hash    TEXT NOT NULL UNIQUE,
  ip_addr         INET NOT NULL,
  ua_hash         TEXT NOT NULL,
  replaced_by_id  UUID NULL,
  rotated_at      TIMESTAMPTZ NULL,
  expires_at      TIMESTAMPTZ NOT NULL,
  revoked_at      TIMESTAMPTZ NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT fk_admin_sessions_replaced_by
    FOREIGN KEY (replaced_by_id) REFERENCES public.admin_sessions(id)
);

CREATE INDEX IF NOT EXISTS idx_admin_sessions_family ON public.admin_sessions (token_family_id);
CREATE INDEX IF NOT EXISTS idx_admin_sessions_active
  ON public.admin_sessions (admin_id, expires_at) WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS public.admin_impersonation_sessions (
  id                 UUID PRIMARY KEY,
  admin_id           UUID NOT NULL REFERENCES public.admin_users(id),
  target_user_id     UUID NOT NULL REFERENCES public.users(id),
  reason             TEXT NOT NULL,
  ticket_ref         TEXT NULL,
  handoff_hash       TEXT NOT NULL UNIQUE,
  handoff_expires_at TIMESTAMPTZ NOT NULL,
  handoff_used_at    TIMESTAMPTZ NULL,
  started_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at         TIMESTAMPTZ NOT NULL,
  ended_at           TIMESTAMPTZ NULL,
  CONSTRAINT ck_impersonation_handoff_ttl CHECK (
    handoff_expires_at > started_at AND handoff_expires_at <= started_at + interval '30 seconds'
  ),
  CONSTRAINT ck_impersonation_session_ttl CHECK (
    expires_at > started_at AND expires_at <= started_at + interval '15 minutes'
  )
);

CREATE INDEX IF NOT EXISTS idx_impersonation_active
  ON public.admin_impersonation_sessions (admin_id, target_user_id) WHERE ended_at IS NULL;

CREATE TABLE IF NOT EXISTS public.activation_codes (
  id                 UUID PRIMARY KEY,
  user_id            UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  code_hash          TEXT NOT NULL UNIQUE, -- HMAC-SHA256 peppered digest
  attempts           SMALLINT NOT NULL DEFAULT 0,
  issued_by_admin_id UUID NULL REFERENCES public.admin_users(id),
  reason             TEXT NOT NULL,
  ticket_ref         TEXT NULL,
  expires_at         TIMESTAMPTZ NOT NULL,
  used_at            TIMESTAMPTZ NULL,
  revoked_at         TIMESTAMPTZ NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT ck_activation_codes_attempts CHECK (attempts BETWEEN 0 AND 5),
  CONSTRAINT ck_activation_codes_ttl CHECK (
    expires_at > created_at AND expires_at <= created_at + interval '24 hours'
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_activation_codes_active_user
  ON public.activation_codes (user_id) WHERE used_at IS NULL AND revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS public.otp_challenges (
  id               UUID PRIMARY KEY,
  user_id          UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  purpose          TEXT NOT NULL,
  destination_hash TEXT NOT NULL,
  payload_hash     TEXT NOT NULL,
  code_hash        TEXT NOT NULL, -- HMAC-SHA256 peppered digest
  attempts         SMALLINT NOT NULL DEFAULT 0,
  expires_at       TIMESTAMPTZ NOT NULL,
  used_at          TIMESTAMPTZ NULL,
  revoked_at       TIMESTAMPTZ NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT ck_otp_challenges_attempts CHECK (attempts BETWEEN 0 AND 5),
  CONSTRAINT ck_otp_challenges_purpose CHECK (
    purpose IN (
      'migration_reset', 'income_transfer', 'payout_address_bind',
      'transaction_password_reset', 'email_verify', 'login_2fa'
    )
  ),
  CONSTRAINT ck_otp_challenges_ttl CHECK (expires_at > created_at)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_otp_challenges_active_purpose
  ON public.otp_challenges (user_id, purpose) WHERE used_at IS NULL AND revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_otp_challenges_lookup
  ON public.otp_challenges (user_id, purpose, created_at);

CREATE TABLE IF NOT EXISTS public.password_setup_tokens (
  id               UUID PRIMARY KEY,
  user_id          UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  channel          TEXT NOT NULL,
  otp_challenge_id UUID NULL REFERENCES public.otp_challenges(id),
  token_hash       TEXT NOT NULL UNIQUE,
  expires_at       TIMESTAMPTZ NOT NULL,
  used_at          TIMESTAMPTZ NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT ck_pwd_setup_channel CHECK (channel IN ('email_otp', 'activation_code')),
  CONSTRAINT ck_pwd_setup_ttl CHECK (
    expires_at > created_at AND expires_at <= created_at + interval '15 minutes'
  )
);

-- ============================================================================
-- 2. Approval Requests (Generic Dual-Control Maker-Checker)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.approval_requests (
  id                  UUID PRIMARY KEY,
  action_type         TEXT NOT NULL,
  target_type         TEXT NOT NULL,
  target_id           TEXT NOT NULL,
  payload_hash        TEXT NOT NULL,
  payload_json        JSONB NOT NULL,
  maker_admin_id      UUID NOT NULL REFERENCES public.admin_users(id),
  checker_admin_id    UUID NULL REFERENCES public.admin_users(id),
  checker_totp_digest TEXT NULL,
  reason              TEXT NULL,
  rejection_reason    TEXT NULL,
  status              TEXT NOT NULL DEFAULT 'pending',
  expires_at          TIMESTAMPTZ NOT NULL,
  decided_at          TIMESTAMPTZ NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT ck_approval_payload_hash CHECK (payload_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT ck_approval_maker_ne_checker CHECK (
    checker_admin_id IS NULL OR checker_admin_id <> maker_admin_id
  ),
  CONSTRAINT ck_approval_status CHECK (
    status IN ('pending', 'approved', 'rejected', 'expired', 'cancelled')
  )
);

CREATE INDEX IF NOT EXISTS idx_approval_requests_status
  ON public.approval_requests (status, created_at);
CREATE INDEX IF NOT EXISTS idx_approval_requests_target
  ON public.approval_requests (target_type, target_id);

-- ============================================================================
-- 3. Network Genealogy (Pure Binary Adjacency + Bounded Sponsor Closure)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.network_nodes (
  user_id       UUID PRIMARY KEY REFERENCES public.users(id) ON DELETE RESTRICT,
  node_seq      BIGSERIAL NOT NULL UNIQUE,
  path_label    TEXT NULL,
  sponsor_id    UUID NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  placement_id  UUID NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  position_leg  TEXT NOT NULL DEFAULT 'none',
  -- Optional sponsor_path ltree (NO placement_path ltree — avoids 8,191-byte GiST limit!)
  sponsor_path  LTREE NULL,
  is_active     BOOLEAN NOT NULL DEFAULT false,
  activated_at  TIMESTAMPTZ NULL,
  sponsor_depth INTEGER NOT NULL DEFAULT 0,
  direct_count  INTEGER NOT NULL DEFAULT 0,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT ck_network_sponsor_not_self CHECK (sponsor_id IS NULL OR sponsor_id <> user_id),
  CONSTRAINT ck_network_placement_not_self CHECK (placement_id IS NULL OR placement_id <> user_id),
  CONSTRAINT ck_network_position_leg CHECK (position_leg IN ('left', 'right', 'none')),
  CONSTRAINT ck_network_placement_leg_pair CHECK (
    (placement_id IS NULL AND position_leg = 'none') OR
    (placement_id IS NOT NULL AND position_leg IN ('left', 'right'))
  ),
  CONSTRAINT ck_network_sponsor_path_depth CHECK (
    sponsor_path IS NULL OR nlevel(sponsor_path) <= 400
  ),
  CONSTRAINT ck_network_sponsor_depth CHECK (sponsor_depth >= 0),
  CONSTRAINT ck_network_direct_count CHECK (direct_count >= 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_network_placement_leg
  ON public.network_nodes (placement_id, position_leg)
  WHERE placement_id IS NOT NULL AND position_leg IN ('left', 'right');
CREATE INDEX IF NOT EXISTS idx_network_placement_covering
  ON public.network_nodes (placement_id, position_leg) INCLUDE (user_id, is_active);
CREATE INDEX IF NOT EXISTS idx_network_sponsor_path_gist
  ON public.network_nodes USING GIST (sponsor_path gist_ltree_ops (siglen = 64));
CREATE INDEX IF NOT EXISTS idx_network_sponsor ON public.network_nodes (sponsor_id);

CREATE TABLE IF NOT EXISTS public.sponsor_closure (
  ancestor_id   UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  descendant_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  depth         SMALLINT NOT NULL,
  CONSTRAINT pk_sponsor_closure PRIMARY KEY (ancestor_id, descendant_id),
  CONSTRAINT ck_sponsor_closure_depth CHECK (depth BETWEEN 0 AND 20),
  CONSTRAINT ck_sponsor_closure_self_depth CHECK (
    (depth = 0 AND ancestor_id = descendant_id) OR
    (depth > 0 AND ancestor_id <> descendant_id)
  )
);

CREATE INDEX IF NOT EXISTS idx_sponsor_closure_ancestor_depth
  ON public.sponsor_closure (ancestor_id, depth);
CREATE INDEX IF NOT EXISTS idx_sponsor_closure_descendant
  ON public.sponsor_closure (descendant_id);

CREATE TABLE IF NOT EXISTS public.member_leg_volume_monthly (
  user_id            UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  period_month       DATE NOT NULL, -- 1st of UTC month
  left_business      NUMERIC(20,6) NOT NULL DEFAULT 0,
  right_business     NUMERIC(20,6) NOT NULL DEFAULT 0,
  left_active_count  INTEGER NOT NULL DEFAULT 0,
  right_active_count INTEGER NOT NULL DEFAULT 0,
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT pk_member_leg_volume_monthly PRIMARY KEY (user_id, period_month),
  CONSTRAINT ck_leg_vol_non_negative CHECK (left_business >= 0 AND right_business >= 0),
  CONSTRAINT ck_leg_active_non_negative CHECK (left_active_count >= 0 AND right_active_count >= 0)
);

CREATE INDEX IF NOT EXISTS idx_leg_vol_period ON public.member_leg_volume_monthly (period_month);

-- ============================================================================
-- 4. Hardened Double-Entry Ledger Core (Append-Only + 32-Shard System Accounts)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.ledger_accounts (
  id              UUID PRIMARY KEY,
  owner_type      TEXT NOT NULL,
  user_id         UUID NULL REFERENCES public.users(id),
  account_type    TEXT NOT NULL,
  account_class   TEXT NOT NULL,
  normal_balance  TEXT NOT NULL,
  shard_key       SMALLINT NOT NULL DEFAULT 0,
  currency        TEXT NOT NULL,
  allow_overdraft BOOLEAN NOT NULL DEFAULT false,
  cached_balance  NUMERIC(20,6) NOT NULL DEFAULT 0,
  last_entry_seq  BIGINT NOT NULL DEFAULT 0,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_ledger_accounts_id_ccy UNIQUE (id, currency),
  CONSTRAINT ck_ledger_owner_type CHECK (owner_type IN ('member', 'system')),
  CONSTRAINT ck_ledger_account_class CHECK (
    account_class IN ('asset', 'liability', 'equity', 'revenue', 'expense')
  ),
  CONSTRAINT ck_ledger_normal_balance CHECK (normal_balance IN ('debit', 'credit')),
  CONSTRAINT ck_ledger_shard_key CHECK (shard_key BETWEEN 0 AND 31),
  CONSTRAINT ck_owner_user CHECK (
    (owner_type = 'member' AND user_id IS NOT NULL AND shard_key = 0 AND allow_overdraft = false) OR
    (owner_type = 'system' AND user_id IS NULL AND allow_overdraft = true)
  ),
  CONSTRAINT ck_no_overdraft CHECK (allow_overdraft OR cached_balance >= 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_member_wallet
  ON public.ledger_accounts (user_id, account_type, currency)
  WHERE owner_type = 'member';
CREATE UNIQUE INDEX IF NOT EXISTS uq_system_shard
  ON public.ledger_accounts (account_type, currency, shard_key)
  WHERE owner_type = 'system';

CREATE TABLE IF NOT EXISTS public.ledger_transactions (
  id                  UUID PRIMARY KEY,
  idempotency_key     TEXT NOT NULL UNIQUE,
  request_hash        TEXT NOT NULL,
  tx_xid              xid8 NOT NULL DEFAULT pg_current_xact_id(),
  tx_type             TEXT NOT NULL,
  currency            TEXT NOT NULL,
  reference_type      TEXT NOT NULL,
  reference_id        TEXT NOT NULL,
  commission_run_id   UUID NULL,
  reverses_tx_id      UUID NULL,
  adjustment_of_tx_id UUID NULL,
  actor_type          TEXT NOT NULL,
  actor_id            UUID NULL,
  metadata            JSONB NOT NULL DEFAULT '{}'::jsonb,
  posted_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_ledger_tx_id_ccy UNIQUE (id, currency),
  CONSTRAINT fk_reverses_tx_ccy
    FOREIGN KEY (reverses_tx_id, currency) REFERENCES public.ledger_transactions(id, currency),
  CONSTRAINT fk_adjustment_tx_ccy
    FOREIGN KEY (adjustment_of_tx_id, currency) REFERENCES public.ledger_transactions(id, currency),
  CONSTRAINT ck_ledger_tx_request_hash CHECK (request_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT ck_rev_not_self CHECK (reverses_tx_id IS NULL OR reverses_tx_id <> id),
  CONSTRAINT ck_adj_not_self CHECK (adjustment_of_tx_id IS NULL OR adjustment_of_tx_id <> id),
  CONSTRAINT ck_not_both_rev_adj CHECK (
    NOT (reverses_tx_id IS NOT NULL AND adjustment_of_tx_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_ledger_reverses_once
  ON public.ledger_transactions (reverses_tx_id) WHERE reverses_tx_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ledger_adjustment_of
  ON public.ledger_transactions (adjustment_of_tx_id) WHERE adjustment_of_tx_id IS NOT NULL;
-- Watermark snapshot index replacing posted_at - 5 min heuristic
CREATE INDEX IF NOT EXISTS idx_ledger_tx_ccy_xid
  ON public.ledger_transactions (currency, tx_xid);
CREATE INDEX IF NOT EXISTS idx_ledger_tx_type_posted
  ON public.ledger_transactions (tx_type, posted_at);

CREATE TABLE IF NOT EXISTS public.ledger_entries (
  id             UUID PRIMARY KEY,
  transaction_id UUID NOT NULL,
  account_id     UUID NOT NULL,
  currency       TEXT NOT NULL,
  direction      TEXT NOT NULL,
  amount         NUMERIC(20,6) NOT NULL,
  account_seq    BIGINT NULL, -- Monotonic per member_* account; NULL on sharded sys_*
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT fk_entry_tx_ccy
    FOREIGN KEY (transaction_id, currency) REFERENCES public.ledger_transactions(id, currency),
  CONSTRAINT fk_entry_acct_ccy
    FOREIGN KEY (account_id, currency) REFERENCES public.ledger_accounts(id, currency),
  CONSTRAINT ck_ledger_entry_direction CHECK (direction IN ('debit', 'credit')),
  CONSTRAINT ck_ledger_entry_amount_pos CHECK (amount > 0)
);

-- Covers ascending & descending (backward scan) per-account statement pagination
CREATE UNIQUE INDEX IF NOT EXISTS uq_ledger_account_seq
  ON public.ledger_entries (account_id, account_seq) WHERE account_seq IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ledger_entries_tx
  ON public.ledger_entries (transaction_id);

CREATE TABLE IF NOT EXISTS public.gl_account_snapshots (
  id            UUID PRIMARY KEY,
  currency      TEXT NOT NULL,
  account_type  TEXT NOT NULL,
  watermark_xid xid8 NOT NULL,
  debit_total   NUMERIC(24,6) NOT NULL DEFAULT 0,
  credit_total  NUMERIC(24,6) NOT NULL DEFAULT 0,
  net_balance   NUMERIC(24,6) NOT NULL DEFAULT 0,
  snapshot_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_gl_snapshot_ccy_type_xid
  ON public.gl_account_snapshots (currency, account_type, watermark_xid);
CREATE INDEX IF NOT EXISTS idx_gl_snapshot_at ON public.gl_account_snapshots (snapshot_at);

CREATE TABLE IF NOT EXISTS public.ledger_account_watermarks (
  account_id       UUID PRIMARY KEY REFERENCES public.ledger_accounts(id),
  currency         TEXT NOT NULL,
  watermark_xid    xid8 NOT NULL,
  computed_balance NUMERIC(24,6) NOT NULL DEFAULT 0,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================================
-- 5. Plans, Rules, Topups, Subscriptions, Commissions & BSC Payments
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.plans (
  id                    UUID PRIMARY KEY,
  code                  TEXT NOT NULL,
  name                  TEXT NOT NULL,
  version               INTEGER NOT NULL DEFAULT 1,
  plan_type             TEXT NOT NULL DEFAULT 'investment',
  currency              TEXT NOT NULL DEFAULT 'USDT',
  min_amount            NUMERIC(20,6) NOT NULL DEFAULT 100,
  max_amount            NUMERIC(20,6) NULL,
  step_amount           NUMERIC(20,6) NOT NULL DEFAULT 100,
  tenure_days           INTEGER NULL,
  yield_rate_bps        NUMERIC(12,6) NOT NULL DEFAULT 700,
  closing_day           SMALLINT NOT NULL DEFAULT 11,
  capping_multiplier    NUMERIC(8,4) NULL DEFAULT 3,
  activation_fee_amount NUMERIC(20,6) NOT NULL DEFAULT 0,
  rules_json            JSONB NOT NULL DEFAULT '{}'::jsonb,
  approval_request_id   UUID NULL REFERENCES public.approval_requests(id),
  status                TEXT NOT NULL DEFAULT 'active',
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_plans_code_version UNIQUE (code, version),
  CONSTRAINT ck_plans_type CHECK (plan_type IN ('investment', 'zero')),
  CONSTRAINT ck_plans_status CHECK (status IN ('draft', 'active', 'retired')),
  CONSTRAINT ck_plans_amounts CHECK (min_amount >= 0 AND step_amount >= 0),
  CONSTRAINT ck_plans_yield_non_neg CHECK (yield_rate_bps >= 0),
  CONSTRAINT ck_plans_closing_day CHECK (closing_day BETWEEN 1 AND 28),
  CONSTRAINT ck_plans_activation_fee CHECK (activation_fee_amount >= 0)
);

CREATE TABLE IF NOT EXISTS public.level_income_rules (
  id                  UUID PRIMARY KEY,
  plan_id             UUID NOT NULL REFERENCES public.plans(id),
  level_depth         SMALLINT NOT NULL,
  rate_pct            NUMERIC(8,4) NOT NULL,
  min_direct_required SMALLINT NOT NULL DEFAULT 0,
  is_active           BOOLEAN NOT NULL DEFAULT true,
  approval_request_id UUID NULL REFERENCES public.approval_requests(id),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_level_rule_plan_depth UNIQUE (plan_id, level_depth),
  CONSTRAINT ck_level_rule_depth CHECK (level_depth BETWEEN 1 AND 20),
  CONSTRAINT ck_level_rule_rate CHECK (rate_pct >= 0 AND rate_pct <= 100),
  CONSTRAINT ck_level_rule_min_direct CHECK (min_direct_required >= 0)
);

CREATE TABLE IF NOT EXISTS public.salary_slabs (
  id                    UUID PRIMARY KEY,
  slab_code             TEXT NOT NULL UNIQUE,
  target_business       NUMERIC(20,6) NOT NULL,
  power_cap_pct         NUMERIC(5,2) NOT NULL DEFAULT 70,
  weaker_min_pct        NUMERIC(5,2) NOT NULL DEFAULT 30,
  monthly_reward_pct    NUMERIC(6,4) NOT NULL DEFAULT 2,
  monthly_reward_amount NUMERIC(20,6) NOT NULL,
  is_active             BOOLEAN NOT NULL DEFAULT true,
  approval_request_id   UUID NULL REFERENCES public.approval_requests(id),
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT ck_salary_slab_target CHECK (target_business > 0),
  CONSTRAINT ck_salary_slab_ratio CHECK (power_cap_pct + weaker_min_pct = 100),
  CONSTRAINT ck_salary_slab_reward CHECK (monthly_reward_amount > 0 AND monthly_reward_pct >= 0)
);

CREATE TABLE IF NOT EXISTS public.commission_runs (
  id                    UUID PRIMARY KEY,
  run_key               TEXT NOT NULL UNIQUE,
  run_type              TEXT NOT NULL,
  period_month          DATE NOT NULL,
  cutoff_at             TIMESTAMPTZ NOT NULL,
  is_dry_run            BOOLEAN NOT NULL DEFAULT false,
  cursor_last_id        UUID NULL,
  processed_count       INTEGER NOT NULL DEFAULT 0,
  credited_count        INTEGER NOT NULL DEFAULT 0,
  lapsed_count          INTEGER NOT NULL DEFAULT 0,
  total_credited_amount NUMERIC(20,6) NOT NULL DEFAULT 0,
  status                TEXT NOT NULL DEFAULT 'running',
  error_message         TEXT NULL,
  triggered_by_admin_id UUID NULL REFERENCES public.admin_users(id),
  started_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at          TIMESTAMPTZ NULL,
  CONSTRAINT ck_commission_run_type CHECK (
    run_type IN ('roi_income', 'level_income', 'salary_income')
  ),
  CONSTRAINT ck_commission_run_status CHECK (
    status IN ('running', 'completed', 'failed', 'cancelled')
  )
);

CREATE INDEX IF NOT EXISTS idx_commission_runs_type_period
  ON public.commission_runs (run_type, period_month);

CREATE TABLE IF NOT EXISTS public.topups (
  id                UUID PRIMARY KEY,
  idempotency_key   TEXT NULL UNIQUE,
  funded_by_user_id UUID NULL REFERENCES public.users(id),
  target_user_id    UUID NOT NULL REFERENCES public.users(id),
  plan_id           UUID NOT NULL REFERENCES public.plans(id),
  topup_type        TEXT NOT NULL,
  amount            NUMERIC(20,6) NOT NULL,
  activation_fee    NUMERIC(20,6) NOT NULL DEFAULT 0,
  currency          TEXT NOT NULL DEFAULT 'USDT',
  payment_type      TEXT NOT NULL DEFAULT 'fund_wallet',
  status            TEXT NOT NULL DEFAULT 'completed',
  remark            TEXT NULL,
  by_admin_id       UUID NULL REFERENCES public.admin_users(id),
  funding_tx_id     UUID NULL REFERENCES public.ledger_transactions(id),
  subscription_id   UUID NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT ck_topups_type CHECK (topup_type IN ('investment', 'zero')),
  CONSTRAINT ck_topups_status CHECK (status IN ('pending', 'completed', 'rejected', 'cancelled')),
  CONSTRAINT ck_topups_amount_rule CHECK (
    (topup_type = 'zero' AND amount >= 0) OR
    (topup_type = 'investment' AND amount >= 100 AND MOD(amount, 100) = 0)
  ),
  CONSTRAINT ck_topups_activation_fee CHECK (activation_fee >= 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_topups_pending_target
  ON public.topups (target_user_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_topups_target_created ON public.topups (target_user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_topups_funded_by ON public.topups (funded_by_user_id);

CREATE TABLE IF NOT EXISTS public.leg_volume_events (
  id                  UUID PRIMARY KEY,
  topup_id            UUID NOT NULL REFERENCES public.topups(id),
  beneficiary_user_id UUID NOT NULL REFERENCES public.users(id),
  event_type          TEXT NOT NULL,
  period_month        DATE NOT NULL, -- 1st of UTC month
  amount              NUMERIC(20,6) NOT NULL,
  processed_at        TIMESTAMPTZ NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_leg_event_topup_type UNIQUE (topup_id, event_type),
  CONSTRAINT ck_leg_event_type CHECK (event_type IN ('volume', 'first_activation')),
  CONSTRAINT ck_leg_event_amount_non_neg CHECK (amount >= 0)
);

CREATE INDEX IF NOT EXISTS idx_leg_events_unprocessed
  ON public.leg_volume_events (id) WHERE processed_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_leg_events_period_unprocessed
  ON public.leg_volume_events (period_month, id) WHERE processed_at IS NULL;

CREATE TABLE IF NOT EXISTS public.subscriptions (
  id                UUID PRIMARY KEY,
  user_id           UUID NOT NULL REFERENCES public.users(id),
  topup_id          UUID NOT NULL UNIQUE REFERENCES public.topups(id),
  plan_id           UUID NOT NULL REFERENCES public.plans(id),
  currency          TEXT NOT NULL DEFAULT 'USDT',
  principal_amount  NUMERIC(20,6) NOT NULL,
  total_earned      NUMERIC(20,6) NOT NULL DEFAULT 0,
  max_earning_cap   NUMERIC(20,6) NULL,
  accrual_remainder NUMERIC(28,18) NOT NULL DEFAULT 0,
  next_accrual_on   DATE NOT NULL,
  plan_snapshot     JSONB NOT NULL,
  funding_tx_id     UUID NULL UNIQUE REFERENCES public.ledger_transactions(id),
  status            TEXT NOT NULL DEFAULT 'active',
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT ck_subscriptions_principal CHECK (principal_amount >= 0),
  CONSTRAINT ck_subscriptions_cap CHECK (
    total_earned >= 0 AND (max_earning_cap IS NULL OR total_earned <= max_earning_cap)
  ),
  CONSTRAINT ck_subscriptions_remainder CHECK (accrual_remainder >= 0),
  CONSTRAINT ck_subscriptions_status CHECK (
    status IN ('active', 'capped', 'matured', 'cancelled')
  )
);

CREATE INDEX IF NOT EXISTS idx_subscriptions_accrual_due
  ON public.subscriptions (status, next_accrual_on) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_subscriptions_user ON public.subscriptions (user_id);

CREATE TABLE IF NOT EXISTS public.income_records (
  id                UUID PRIMARY KEY,
  idempotency_key   TEXT NULL UNIQUE,
  income_type       TEXT NOT NULL,
  user_id           UUID NOT NULL REFERENCES public.users(id),
  from_user_id      UUID NULL REFERENCES public.users(id),
  subscription_id   UUID NULL REFERENCES public.subscriptions(id),
  commission_run_id UUID NULL REFERENCES public.commission_runs(id),
  level             SMALLINT NULL,
  amount            NUMERIC(20,6) NOT NULL,
  status            TEXT NOT NULL DEFAULT 'completed',
  period_month      DATE NOT NULL,
  remark            TEXT NULL,
  ledger_tx_id      UUID NULL REFERENCES public.ledger_transactions(id),
  credited_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT ck_income_type CHECK (
    income_type IN ('roi_income', 'level_income', 'salary_income')
  ),
  CONSTRAINT ck_income_status CHECK (status IN ('completed', 'laps')),
  CONSTRAINT ck_income_amount_non_neg CHECK (amount >= 0),
  CONSTRAINT ck_income_level CHECK (level IS NULL OR level BETWEEN 1 AND 20)
);

CREATE INDEX IF NOT EXISTS idx_income_user_type_credited
  ON public.income_records (user_id, income_type, credited_at);
CREATE INDEX IF NOT EXISTS idx_income_period_type
  ON public.income_records (period_month, income_type);

CREATE TABLE IF NOT EXISTS public.roi_compounding_requests (
  id                    UUID PRIMARY KEY,
  idempotency_key       TEXT NOT NULL UNIQUE,
  user_id               UUID NOT NULL REFERENCES public.users(id),
  income_record_id      UUID NOT NULL UNIQUE REFERENCES public.income_records(id),
  period_month          DATE NOT NULL,
  period_end            DATE NOT NULL,
  original_topup_amount NUMERIC(20,6) NOT NULL,
  roi_available_amount  NUMERIC(20,6) NOT NULL,
  compounded_amount     NUMERIC(20,6) NOT NULL,
  status                TEXT NOT NULL DEFAULT 'completed',
  remark                TEXT NULL,
  ledger_tx_id          UUID NULL REFERENCES public.ledger_transactions(id),
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT ck_compounding_status CHECK (status IN ('completed', 'rejected', 'cancelled')),
  CONSTRAINT ck_compounding_amounts CHECK (
    compounded_amount > 0 AND compounded_amount <= roi_available_amount
  )
);

CREATE INDEX IF NOT EXISTS idx_compounding_user_period
  ON public.roi_compounding_requests (user_id, period_month);

CREATE TABLE IF NOT EXISTS public.deposit_addresses (
  id               UUID PRIMARY KEY,
  user_id          UUID NOT NULL REFERENCES public.users(id),
  chain_id         INTEGER NOT NULL DEFAULT 56,
  derivation_index BIGINT NOT NULL,
  address_lower    TEXT NOT NULL,
  address_eip55    TEXT NOT NULL,
  xpub_fingerprint TEXT NOT NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_deposit_addr_user_chain UNIQUE (user_id, chain_id),
  CONSTRAINT uq_deposit_addr_chain_index UNIQUE (chain_id, derivation_index),
  CONSTRAINT uq_deposit_addr_chain_lower UNIQUE (chain_id, address_lower),
  CONSTRAINT ck_deposit_addr_lower CHECK (address_lower ~ '^0x[0-9a-f]{40}$'),
  CONSTRAINT ck_deposit_addr_eip55 CHECK (address_eip55 ~ '^0x[0-9a-fA-F]{40}$'),
  CONSTRAINT ck_deposit_addr_index_non_neg CHECK (derivation_index >= 0)
);

CREATE TABLE IF NOT EXISTS public.admin_receiver_addresses (
  id                  UUID PRIMARY KEY,
  chain_id            INTEGER NOT NULL DEFAULT 56,
  token               TEXT NOT NULL DEFAULT 'USDT',
  address_lower       TEXT NOT NULL,
  address_eip55       TEXT NOT NULL,
  label               TEXT NULL,
  attestation_sig     TEXT NULL,
  is_active           BOOLEAN NOT NULL DEFAULT true,
  approval_request_id UUID NULL REFERENCES public.approval_requests(id),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_admin_receiver_chain_token_addr UNIQUE (chain_id, token, address_lower),
  CONSTRAINT ck_admin_receiver_addr_lower CHECK (address_lower ~ '^0x[0-9a-f]{40}$')
);

CREATE TABLE IF NOT EXISTS public.onchain_transfer_events (
  id             UUID PRIMARY KEY,
  chain_id       INTEGER NOT NULL DEFAULT 56,
  block_number   BIGINT NOT NULL,
  block_hash     TEXT NOT NULL,
  tx_hash        TEXT NOT NULL,
  log_index      INTEGER NOT NULL,
  token_contract TEXT NOT NULL,
  from_addr      TEXT NOT NULL,
  to_addr        TEXT NOT NULL,
  amount_raw     NUMERIC(78,0) NOT NULL,
  matched_kind   TEXT NULL,
  matched_id     UUID NULL,
  finalized_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_onchain_event_chain_tx_log UNIQUE (chain_id, tx_hash, log_index),
  CONSTRAINT ck_onchain_tx_hash CHECK (tx_hash ~ '^0x[0-9a-f]{64}$'),
  CONSTRAINT ck_onchain_token_lower CHECK (token_contract ~ '^0x[0-9a-f]{40}$'),
  CONSTRAINT ck_onchain_from_lower CHECK (from_addr ~ '^0x[0-9a-f]{40}$'),
  CONSTRAINT ck_onchain_to_lower CHECK (to_addr ~ '^0x[0-9a-f]{40}$'),
  CONSTRAINT ck_onchain_amount_raw_pos CHECK (amount_raw > 0),
  CONSTRAINT ck_onchain_log_index_non_neg CHECK (log_index >= 0)
);

CREATE INDEX IF NOT EXISTS idx_onchain_to_addr
  ON public.onchain_transfer_events (chain_id, to_addr, block_number);
CREATE INDEX IF NOT EXISTS idx_onchain_unmatched
  ON public.onchain_transfer_events (chain_id, id) WHERE matched_kind IS NULL;

CREATE TABLE IF NOT EXISTS public.bsc_scanner_cursors (
  chain_id             INTEGER NOT NULL,
  provider_name        TEXT NOT NULL,
  last_finalized_block BIGINT NOT NULL DEFAULT 0,
  last_block_hash      TEXT NULL,
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT pk_bsc_scanner_cursors PRIMARY KEY (chain_id, provider_name)
);

CREATE TABLE IF NOT EXISTS public.usdt_deposit_intents (
  id                  UUID PRIMARY KEY,
  user_id             UUID NOT NULL REFERENCES public.users(id),
  deposit_address_id  UUID NOT NULL REFERENCES public.deposit_addresses(id),
  chain_id            INTEGER NOT NULL DEFAULT 56,
  expected_amount     NUMERIC(20,6) NOT NULL,
  expected_amount_raw NUMERIC(78,0) NOT NULL,
  received_amount_raw NUMERIC(78,0) NULL,
  onchain_event_id    UUID NULL REFERENCES public.onchain_transfer_events(id),
  tx_hash             TEXT NULL,
  wallet_provider     TEXT NULL,
  token_hint          TEXT NULL DEFAULT 'USDT-BEP20',
  status              TEXT NOT NULL DEFAULT 'created',
  mismatch_detail     TEXT NULL,
  confirming_since    TIMESTAMPTZ NULL,
  ledger_tx_id        UUID NULL REFERENCES public.ledger_transactions(id),
  legacy_ref          TEXT NULL,
  expires_at          TIMESTAMPTZ NOT NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT ck_deposit_intent_status CHECK (
    status IN (
      'created', 'opened', 'tx_submitted', 'confirmed',
      'credited', 'failed', 'expired', 'rejected'
    )
  ),
  CONSTRAINT ck_deposit_intent_expiry CHECK (expires_at > created_at),
  CONSTRAINT ck_deposit_intent_amount CHECK (expected_amount >= 10 AND MOD(expected_amount, 10) = 0),
  CONSTRAINT ck_deposit_intent_raw_pos CHECK (expected_amount_raw > 0),
  CONSTRAINT ck_deposit_intent_tx_hash CHECK (tx_hash IS NULL OR tx_hash ~ '^0x[0-9a-f]{64}$')
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_deposit_intent_onchain_event
  ON public.usdt_deposit_intents (onchain_event_id) WHERE onchain_event_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_deposit_intent_chain_tx_hash
  ON public.usdt_deposit_intents (chain_id, tx_hash) WHERE tx_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_deposit_intents_user_created
  ON public.usdt_deposit_intents (user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_deposit_intents_status_expires
  ON public.usdt_deposit_intents (status, expires_at);

CREATE TABLE IF NOT EXISTS public.manual_fund_requests (
  id                UUID PRIMARY KEY,
  user_id           UUID NOT NULL REFERENCES public.users(id),
  idempotency_key   TEXT NOT NULL UNIQUE,
  rail              TEXT NOT NULL DEFAULT 'manual_bep20',
  amount            NUMERIC(20,6) NOT NULL,
  reference_tx_hash TEXT NULL,
  slip_object_key   TEXT NULL,
  slip_key_version  SMALLINT NULL,
  status            TEXT NOT NULL DEFAULT 'pending',
  remark            TEXT NULL,
  maker_admin_id    UUID NULL REFERENCES public.admin_users(id),
  checker_admin_id  UUID NULL REFERENCES public.admin_users(id),
  ledger_tx_id      UUID NULL REFERENCES public.ledger_transactions(id),
  action_at         TIMESTAMPTZ NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT ck_manual_fund_amount CHECK (amount >= 100 AND MOD(amount, 10) = 0),
  CONSTRAINT ck_manual_fund_status CHECK (status IN ('pending', 'approved', 'rejected')),
  CONSTRAINT ck_manual_fund_maker_ne_checker CHECK (
    checker_admin_id IS NULL OR maker_admin_id IS NULL OR checker_admin_id <> maker_admin_id
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_manual_fund_rail_tx_hash
  ON public.manual_fund_requests (rail, reference_tx_hash) WHERE reference_tx_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_manual_fund_status_created
  ON public.manual_fund_requests (status, created_at);

CREATE TABLE IF NOT EXISTS public.fund_transfers (
  id              UUID PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  sender_id       UUID NOT NULL REFERENCES public.users(id),
  recipient_id    UUID NOT NULL REFERENCES public.users(id),
  gross_amount    NUMERIC(20,6) NOT NULL,
  fee_amount      NUMERIC(20,6) NOT NULL DEFAULT 0,
  net_amount      NUMERIC(20,6) NOT NULL,
  currency        TEXT NOT NULL DEFAULT 'USDT',
  status          TEXT NOT NULL DEFAULT 'completed',
  remark          TEXT NULL,
  ledger_tx_id    UUID NULL REFERENCES public.ledger_transactions(id),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT ck_fund_transfers_invariant CHECK (
    sender_id <> recipient_id AND net_amount > 0 AND fee_amount >= 0
    AND gross_amount = net_amount + fee_amount
  )
);

CREATE INDEX IF NOT EXISTS idx_fund_transfers_sender
  ON public.fund_transfers (sender_id, created_at);
CREATE INDEX IF NOT EXISTS idx_fund_transfers_recipient
  ON public.fund_transfers (recipient_id, created_at);

CREATE TABLE IF NOT EXISTS public.income_transfers (
  id                   UUID PRIMARY KEY,
  idempotency_key      TEXT NOT NULL UNIQUE,
  sender_id            UUID NOT NULL REFERENCES public.users(id),
  recipient_id         UUID NOT NULL REFERENCES public.users(id),
  to_account_type      TEXT NOT NULL DEFAULT 'member_working',
  gross_amount         NUMERIC(20,6) NOT NULL,
  fee_amount           NUMERIC(20,6) NOT NULL DEFAULT 0,
  net_amount           NUMERIC(20,6) NOT NULL,
  currency             TEXT NOT NULL DEFAULT 'USDT',
  balance_after_sender NUMERIC(20,6) NULL,
  otp_challenge_id     UUID NULL REFERENCES public.otp_challenges(id),
  status               TEXT NOT NULL DEFAULT 'completed',
  remark               TEXT NULL,
  ledger_tx_id         UUID NULL REFERENCES public.ledger_transactions(id),
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT ck_income_transfers_to_acct CHECK (
    to_account_type IN ('member_fund', 'member_working')
  ),
  CONSTRAINT ck_income_transfers_invariant CHECK (
    sender_id <> recipient_id AND net_amount > 0 AND fee_amount >= 0
    AND gross_amount = net_amount + fee_amount
  )
);

CREATE INDEX IF NOT EXISTS idx_income_transfers_cooldown
  ON public.income_transfers (sender_id, recipient_id, created_at);
CREATE INDEX IF NOT EXISTS idx_income_transfers_recipient
  ON public.income_transfers (recipient_id, created_at);

CREATE TABLE IF NOT EXISTS public.member_payout_addresses (
  id              UUID PRIMARY KEY,
  user_id         UUID NOT NULL REFERENCES public.users(id),
  chain_id        INTEGER NOT NULL DEFAULT 56,
  token           TEXT NOT NULL DEFAULT 'USDT',
  address_lower   TEXT NOT NULL,
  address_eip55   TEXT NOT NULL,
  is_active       BOOLEAN NOT NULL DEFAULT true,
  verified_otp_id UUID NULL REFERENCES public.otp_challenges(id),
  cooldown_until  TIMESTAMPTZ NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT ck_member_payout_addr_lower CHECK (address_lower ~ '^0x[0-9a-f]{40}$'),
  CONSTRAINT ck_member_payout_no_burn_or_usdt CHECK (
    address_lower NOT IN (
      '0x0000000000000000000000000000000000000000',
      '0x000000000000000000000000000000000000dead',
      '0x55d398326f99059ff775485246999027b3197955'
    )
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_member_payout_active
  ON public.member_payout_addresses (user_id, chain_id, token) WHERE is_active = true;

CREATE TABLE IF NOT EXISTS public.withdrawal_requests (
  id                  UUID PRIMARY KEY,
  user_id             UUID NOT NULL REFERENCES public.users(id),
  idempotency_key     TEXT NOT NULL UNIQUE,
  chain_id            INTEGER NOT NULL DEFAULT 56,
  currency            TEXT NOT NULL DEFAULT 'USDT',
  gross_amount        NUMERIC(20,6) NOT NULL,
  fee_amount          NUMERIC(20,6) NOT NULL DEFAULT 0,
  net_amount          NUMERIC(20,6) NOT NULL,
  net_amount_raw      NUMERIC(78,0) NOT NULL,
  destination_masked  TEXT NOT NULL,
  destination_enc     TEXT NOT NULL,
  destination_hash    TEXT NOT NULL,
  key_version         SMALLINT NOT NULL DEFAULT 1,
  approval_request_id UUID NULL REFERENCES public.approval_requests(id),
  status              TEXT NOT NULL DEFAULT 'requested',
  maker_admin_id      UUID NULL REFERENCES public.admin_users(id),
  checker_admin_id    UUID NULL REFERENCES public.admin_users(id),
  checker_totp_digest TEXT NULL,
  payout_tx_hash      TEXT NULL,
  payout_log_index    INTEGER NULL,
  onchain_event_id    UUID NULL REFERENCES public.onchain_transfer_events(id),
  hold_ledger_tx_id   UUID NULL REFERENCES public.ledger_transactions(id),
  settle_ledger_tx_id UUID NULL REFERENCES public.ledger_transactions(id),
  remark              TEXT NULL,
  period_month        DATE NOT NULL,
  settled_at          TIMESTAMPTZ NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT ck_withdrawal_status CHECK (
    status IN (
      'requested', 'maker_approved', 'final_approved', 'dispatching',
      'settled', 'manual_reconciliation', 'rejected', 'cancelled'
    )
  ),
  CONSTRAINT ck_withdrawal_amounts CHECK (
    gross_amount > 0 AND fee_amount >= 0 AND net_amount > 0
    AND gross_amount = net_amount + fee_amount
  ),
  CONSTRAINT ck_withdrawal_net_raw_pos CHECK (net_amount_raw > 0),
  CONSTRAINT ck_withdrawal_dest_hash CHECK (destination_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT ck_withdrawal_maker_ne_checker CHECK (
    checker_admin_id IS NULL OR maker_admin_id IS NULL OR checker_admin_id <> maker_admin_id
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_withdrawal_chain_tx_log
  ON public.withdrawal_requests (chain_id, payout_tx_hash, payout_log_index)
  WHERE payout_tx_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_withdrawal_user_period
  ON public.withdrawal_requests (user_id, period_month);
CREATE INDEX IF NOT EXISTS idx_withdrawal_status_created
  ON public.withdrawal_requests (status, created_at);

-- ============================================================================
-- 6. Operations, Admin-Only KYC, Comms, Exports, Audit & Outbox
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.kyc_submissions (
  id                   UUID PRIMARY KEY,
  user_id              UUID NOT NULL REFERENCES public.users(id),
  doc_type             TEXT NOT NULL,
  object_key           TEXT NOT NULL,
  key_version          SMALLINT NOT NULL DEFAULT 1,
  status               TEXT NOT NULL DEFAULT 'pending',
  reviewed_by_admin_id UUID NULL REFERENCES public.admin_users(id),
  review_note          TEXT NULL,
  reviewed_at          TIMESTAMPTZ NULL,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT ck_kyc_doc_type CHECK (doc_type IN ('pan', 'aadhar_front', 'aadhar_back')),
  CONSTRAINT ck_kyc_status CHECK (status IN ('pending', 'approved', 'rejected', 'resubmit_required'))
);

CREATE INDEX IF NOT EXISTS idx_kyc_user_doc ON public.kyc_submissions (user_id, doc_type);
CREATE INDEX IF NOT EXISTS idx_kyc_status ON public.kyc_submissions (status, created_at);

CREATE TABLE IF NOT EXISTS public.support_messages (
  id                     UUID PRIMARY KEY,
  user_id                UUID NOT NULL REFERENCES public.users(id),
  sender_type            TEXT NOT NULL,
  sender_admin_id        UUID NULL REFERENCES public.admin_users(id),
  body                   TEXT NOT NULL,
  attachment_object_key  TEXT NULL,
  attachment_key_version SMALLINT NULL,
  is_internal_note       BOOLEAN NOT NULL DEFAULT false,
  read_at                TIMESTAMPTZ NULL,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT ck_support_sender_type CHECK (sender_type IN ('member', 'admin')),
  CONSTRAINT ck_support_body_len CHECK (char_length(body) BETWEEN 1 AND 2000)
);

CREATE INDEX IF NOT EXISTS idx_support_messages_thread
  ON public.support_messages (user_id, created_at);

CREATE TABLE IF NOT EXISTS public.admin_broadcasts (
  id                  UUID PRIMARY KEY,
  title               TEXT NULL,
  message             TEXT NOT NULL,
  target_audience     TEXT NOT NULL DEFAULT 'all',
  target_filter_json  JSONB NULL DEFAULT '{}'::jsonb,
  is_active           BOOLEAN NOT NULL DEFAULT true,
  created_by_admin_id UUID NULL REFERENCES public.admin_users(id),
  published_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at          TIMESTAMPTZ NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT ck_broadcast_audience CHECK (
    target_audience IN ('all', 'by_status', 'active_investors', 'by_rank')
  ),
  CONSTRAINT ck_broadcast_message_len CHECK (char_length(message) BETWEEN 1 AND 4000)
);

CREATE INDEX IF NOT EXISTS idx_broadcasts_active ON public.admin_broadcasts (is_active, published_at);

CREATE TABLE IF NOT EXISTS public.dashboard_popups (
  id                  UUID PRIMARY KEY,
  title               TEXT NULL,
  image_object_key    TEXT NOT NULL,
  image_key_version   SMALLINT NOT NULL DEFAULT 1,
  mime_type           TEXT NOT NULL,
  byte_size           INTEGER NOT NULL,
  width_px            SMALLINT NOT NULL DEFAULT 600,
  height_px           SMALLINT NOT NULL DEFAULT 450,
  is_visible          BOOLEAN NOT NULL DEFAULT false,
  created_by_admin_id UUID NULL REFERENCES public.admin_users(id),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT ck_popup_mime CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
  CONSTRAINT ck_popup_size CHECK (byte_size > 0 AND byte_size <= 2097152),
  CONSTRAINT ck_popup_dims CHECK (width_px = 600 AND height_px = 450)
);

CREATE TABLE IF NOT EXISTS public.export_jobs (
  id                UUID PRIMARY KEY,
  requested_by_type TEXT NOT NULL,
  requested_by_id   UUID NOT NULL,
  report_type       TEXT NOT NULL,
  format            TEXT NOT NULL,
  filters_json      JSONB NOT NULL DEFAULT '{}'::jsonb,
  status            TEXT NOT NULL DEFAULT 'queued',
  object_key        TEXT NULL,
  key_version       SMALLINT NULL,
  row_count         INTEGER NULL,
  error_message     TEXT NULL,
  expires_at        TIMESTAMPTZ NULL,
  completed_at      TIMESTAMPTZ NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT ck_export_requester_type CHECK (requested_by_type IN ('member', 'admin')),
  CONSTRAINT ck_export_format CHECK (format IN ('csv', 'xlsx', 'pdf')),
  CONSTRAINT ck_export_status CHECK (
    status IN ('queued', 'processing', 'completed', 'failed', 'expired')
  )
);

CREATE INDEX IF NOT EXISTS idx_export_jobs_owner
  ON public.export_jobs (requested_by_type, requested_by_id, created_at);

CREATE TABLE IF NOT EXISTS public.system_settings (
  key                 TEXT PRIMARY KEY,
  value_json          JSONB NOT NULL,
  description         TEXT NULL,
  approval_request_id UUID NULL REFERENCES public.approval_requests(id),
  updated_by_admin_id UUID NULL REFERENCES public.admin_users(id),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Append-only audit logs (enforced by trigger + minimal INSERT/SELECT grants)
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id          UUID PRIMARY KEY,
  actor_type  TEXT NOT NULL,
  actor_id    UUID NULL,
  action      TEXT NOT NULL,
  target_type TEXT NULL,
  target_id   TEXT NULL,
  ip_addr     INET NULL,
  user_agent  TEXT NULL,
  reason      TEXT NULL,
  ticket_ref  TEXT NULL,
  metadata    JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT ck_audit_actor_type CHECK (
    actor_type IN ('member', 'admin', 'system', 'anonymous')
  )
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON public.audit_logs (created_at, id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON public.audit_logs (actor_type, actor_id, created_at);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON public.audit_logs (action, created_at);

CREATE TABLE IF NOT EXISTS public.audit_checkpoints (
  id                  UUID PRIMARY KEY,
  range_start_id      UUID NOT NULL,
  range_end_id        UUID NOT NULL,
  range_start_at      TIMESTAMPTZ NOT NULL,
  range_end_at        TIMESTAMPTZ NOT NULL,
  entry_count         INTEGER NOT NULL,
  merkle_root         TEXT NOT NULL,
  external_anchor_ref TEXT NULL,
  sealed_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT ck_audit_checkpoint_merkle CHECK (merkle_root ~ '^[0-9a-f]{64}$'),
  CONSTRAINT ck_audit_checkpoint_count CHECK (entry_count >= 0)
);

CREATE INDEX IF NOT EXISTS idx_audit_checkpoints_sealed ON public.audit_checkpoints (sealed_at);

CREATE TABLE IF NOT EXISTS public.outbox_events (
  id           UUID PRIMARY KEY,
  queue_name   TEXT NOT NULL,
  job_name     TEXT NOT NULL,
  payload_json JSONB NOT NULL,
  attempts     INTEGER NOT NULL DEFAULT 0,
  last_error   TEXT NULL,
  available_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_at TIMESTAMPTZ NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT ck_outbox_queue CHECK (
    queue_name IN ('ledger-batch', 'payouts-and-webhooks', 'background-io')
  ),
  CONSTRAINT ck_outbox_attempts CHECK (attempts >= 0)
);

CREATE INDEX IF NOT EXISTS idx_outbox_unpublished
  ON public.outbox_events (available_at, id) WHERE published_at IS NULL;

CREATE TABLE IF NOT EXISTS public.reconciliation_runs (
  id           UUID PRIMARY KEY,
  run_type     TEXT NOT NULL,
  status       TEXT NOT NULL,
  drift_count  INTEGER NOT NULL DEFAULT 0,
  summary_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  started_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ NULL,
  CONSTRAINT ck_recon_status CHECK (status IN ('running', 'passed', 'drift_detected', 'failed')),
  CONSTRAINT ck_recon_drift_non_neg CHECK (drift_count >= 0)
);

CREATE INDEX IF NOT EXISTS idx_recon_runs_started ON public.reconciliation_runs (started_at);

-- ============================================================================
-- 7. Hardened PostgreSQL 16/17 Triggers & SECURITY DEFINER Functions
-- ============================================================================

-- 7.1 Append-only mutation blocker (ledger_transactions, ledger_entries, audit_logs)
CREATE OR REPLACE FUNCTION public.forbid_ledger_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'Append-only table %.% forbids % operations.', TG_TABLE_SCHEMA, TG_TABLE_NAME, TG_OP
    USING ERRCODE = '42501';
END;
$$;

DROP TRIGGER IF EXISTS trg_ledger_tx_no_mut ON public.ledger_transactions;
CREATE TRIGGER trg_ledger_tx_no_mut
  BEFORE UPDATE OR DELETE ON public.ledger_transactions
  FOR EACH ROW EXECUTE FUNCTION public.forbid_ledger_mutation();

DROP TRIGGER IF EXISTS trg_ledger_tx_no_trunc ON public.ledger_transactions;
CREATE TRIGGER trg_ledger_tx_no_trunc
  BEFORE TRUNCATE ON public.ledger_transactions
  FOR EACH STATEMENT EXECUTE FUNCTION public.forbid_ledger_mutation();

DROP TRIGGER IF EXISTS trg_ledger_entries_no_mut ON public.ledger_entries;
CREATE TRIGGER trg_ledger_entries_no_mut
  BEFORE UPDATE OR DELETE ON public.ledger_entries
  FOR EACH ROW EXECUTE FUNCTION public.forbid_ledger_mutation();

DROP TRIGGER IF EXISTS trg_ledger_entries_no_trunc ON public.ledger_entries;
CREATE TRIGGER trg_ledger_entries_no_trunc
  BEFORE TRUNCATE ON public.ledger_entries
  FOR EACH STATEMENT EXECUTE FUNCTION public.forbid_ledger_mutation();

DROP TRIGGER IF EXISTS trg_audit_logs_no_mut ON public.audit_logs;
CREATE TRIGGER trg_audit_logs_no_mut
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.forbid_ledger_mutation();

DROP TRIGGER IF EXISTS trg_audit_logs_no_trunc ON public.audit_logs;
CREATE TRIGGER trg_audit_logs_no_trunc
  BEFORE TRUNCATE ON public.audit_logs
  FOR EACH STATEMENT EXECUTE FUNCTION public.forbid_ledger_mutation();

-- 7.2 Force tx_xid = pg_current_xact_id() on header INSERT (blocks spoofed historical xid8)
CREATE OR REPLACE FUNCTION public.enforce_tx_xid_current()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  NEW.tx_xid := pg_catalog.pg_current_xact_id();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ledger_tx_force_xid ON public.ledger_transactions;
CREATE TRIGGER trg_ledger_tx_force_xid
  BEFORE INSERT ON public.ledger_transactions
  FOR EACH ROW EXECUTE FUNCTION public.enforce_tx_xid_current();

-- 7.3 Block post-commit entry injection into historical transactions
CREATE OR REPLACE FUNCTION public.assert_entry_same_xact()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_tx_xid xid8;
BEGIN
  SELECT tx_xid INTO v_tx_xid FROM public.ledger_transactions WHERE id = NEW.transaction_id;
  IF v_tx_xid IS NULL OR v_tx_xid <> pg_catalog.pg_current_xact_id() THEN
    RAISE EXCEPTION 'Cannot append entry to committed or foreign transaction %', NEW.transaction_id
      USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ledger_entries_same_xact ON public.ledger_entries;
CREATE TRIGGER trg_ledger_entries_same_xact
  BEFORE INSERT ON public.ledger_entries
  FOR EACH ROW EXECUTE FUNCTION public.assert_entry_same_xact();

-- 7.4 Deferred zero-sum & non-empty check on HEADER (eliminates 0-entry orphan bypass)
CREATE OR REPLACE FUNCTION public.assert_ledger_tx_balanced()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_count   INT;
  v_debits  NUMERIC;
  v_credits NUMERIC;
  v_ccy_cnt INT;
  v_min_ccy TEXT;
BEGIN
  SELECT
    COUNT(*),
    COALESCE(SUM(CASE WHEN direction = 'debit'  THEN amount ELSE 0 END), 0)::NUMERIC,
    COALESCE(SUM(CASE WHEN direction = 'credit' THEN amount ELSE 0 END), 0)::NUMERIC,
    COUNT(DISTINCT currency),
    MIN(currency)
  INTO v_count, v_debits, v_credits, v_ccy_cnt, v_min_ccy
  FROM public.ledger_entries
  WHERE transaction_id = NEW.id;

  IF v_count < 2 THEN
    RAISE EXCEPTION 'Transaction % must contain >= 2 entries (got %)', NEW.id, v_count
      USING ERRCODE = '22023';
  END IF;
  IF v_ccy_cnt <> 1 OR v_min_ccy <> NEW.currency THEN
    RAISE EXCEPTION 'Transaction % entry currency mismatch (header=%, distinct=%)',
      NEW.id, NEW.currency, v_ccy_cnt
      USING ERRCODE = '22023';
  END IF;
  IF v_debits <= 0 OR v_debits <> v_credits THEN
    RAISE EXCEPTION 'Transaction % unbalanced: debits=% credits=%', NEW.id, v_debits, v_credits
      USING ERRCODE = '22023';
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_ledger_tx_balanced ON public.ledger_transactions;
CREATE CONSTRAINT TRIGGER trg_ledger_tx_balanced
  AFTER INSERT ON public.ledger_transactions
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.assert_ledger_tx_balanced();

-- 7.5 Freeze core payout columns on withdrawal_requests post-insert
CREATE OR REPLACE FUNCTION public.forbid_withdrawal_core_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.net_amount IS DISTINCT FROM OLD.net_amount
     OR NEW.fee_amount IS DISTINCT FROM OLD.fee_amount
     OR NEW.gross_amount IS DISTINCT FROM OLD.gross_amount
     OR NEW.net_amount_raw IS DISTINCT FROM OLD.net_amount_raw
     OR NEW.currency IS DISTINCT FROM OLD.currency
     OR NEW.chain_id IS DISTINCT FROM OLD.chain_id
     OR NEW.destination_enc IS DISTINCT FROM OLD.destination_enc
     OR NEW.destination_hash IS DISTINCT FROM OLD.destination_hash
     OR NEW.destination_masked IS DISTINCT FROM OLD.destination_masked
     OR NEW.approval_request_id IS DISTINCT FROM OLD.approval_request_id THEN
    RAISE EXCEPTION 'Core payout fields on withdrawal_requests (%) are immutable post-insert.', OLD.id
      USING ERRCODE = 'VNT03';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_withdrawal_core_immutable ON public.withdrawal_requests;
CREATE TRIGGER trg_withdrawal_core_immutable
  BEFORE UPDATE ON public.withdrawal_requests
  FOR EACH ROW EXECUTE FUNCTION public.forbid_withdrawal_core_mutation();

-- 7.6 Strict SECURITY DEFINER allowlisted member wallet creator (no raw INSERT grant!)
CREATE OR REPLACE FUNCTION public.ensure_member_wallet(
  p_account_id   UUID,
  p_user_id      UUID,
  p_account_type TEXT,
  p_currency     TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_id UUID;
BEGIN
  IF p_account_id IS NULL OR p_user_id IS NULL OR p_currency IS NULL OR btrim(p_currency) = '' THEN
    RAISE EXCEPTION 'Missing wallet identity arguments' USING ERRCODE = '22023';
  END IF;
  IF p_account_type NOT IN ('member_fund', 'member_working', 'member_locked_escrow') THEN
    RAISE EXCEPTION 'Disallowed member wallet type: %', p_account_type USING ERRCODE = '22023';
  END IF;

  SELECT id INTO v_id
  FROM public.ledger_accounts
  WHERE owner_type = 'member'
    AND user_id = p_user_id
    AND account_type = p_account_type
    AND currency = p_currency;

  IF v_id IS NOT NULL THEN
    RETURN v_id;
  END IF;

  INSERT INTO public.ledger_accounts (
    id, owner_type, user_id, account_type, account_class,
    normal_balance, shard_key, currency, allow_overdraft
  ) VALUES (
    p_account_id, 'member', p_user_id, p_account_type, 'liability',
    'credit', 0, p_currency, false
  )
  ON CONFLICT (user_id, account_type, currency) WHERE owner_type = 'member' DO NOTHING
  RETURNING id INTO v_id;

  IF v_id IS NULL THEN
    SELECT id INTO v_id
    FROM public.ledger_accounts
    WHERE owner_type = 'member'
      AND user_id = p_user_id
      AND account_type = p_account_type
      AND currency = p_currency;
  END IF;

  RETURN v_id;
END;
$$;

-- 7.7 Hardened SECURITY DEFINER posting gateway
-- Enforces: fast-path SELECT, 6dp sync pre-check (rejects >6dp / NaN / Infinity),
-- RR/SER 40001 guard, VNT01 payload mismatch, ordered FOR UPDATE on member accounts,
-- net-delta credit-before-debit check raising VNT02 INSUFFICIENT_FUNDS.
CREATE OR REPLACE FUNCTION public.post_ledger_tx(
  p_tx_id               UUID,
  p_idempotency_key     TEXT,
  p_request_hash        TEXT,
  p_tx_type             TEXT,
  p_currency            TEXT,
  p_reference_type      TEXT,
  p_reference_id        TEXT,
  p_commission_run_id   UUID,
  p_reverses_tx_id      UUID,
  p_adjustment_of_tx_id UUID,
  p_actor_type          TEXT,
  p_actor_id            UUID,
  p_metadata            JSONB,
  p_entries             JSONB -- [{entry_id, account_id, direction, amount}]
)
RETURNS TABLE (tx_id UUID, applied BOOLEAN)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_inserted_id   UUID;
  v_existing_id   UUID;
  v_existing_hash TEXT;
  v_cnt           INT;
  v_debits        NUMERIC;
  v_credits       NUMERIC;
  v_bad_amt       INT;
  v_acct_id       UUID;
  v_acct          RECORD;
  v_net_delta     NUMERIC;
  v_entry         RECORD;
  v_delta         NUMERIC(20,6);
  v_next_seq      BIGINT;
BEGIN
  IF p_tx_id IS NULL
     OR p_idempotency_key IS NULL OR btrim(p_idempotency_key) = ''
     OR p_request_hash IS NULL OR p_request_hash !~ '^[0-9a-f]{64}$'
     OR p_tx_type IS NULL OR btrim(p_tx_type) = ''
     OR p_currency IS NULL OR btrim(p_currency) = ''
     OR p_reference_type IS NULL OR btrim(p_reference_type) = ''
     OR p_reference_id IS NULL OR btrim(p_reference_id) = ''
     OR p_actor_type IS NULL OR btrim(p_actor_type) = ''
     OR p_entries IS NULL OR jsonb_typeof(p_entries) <> 'array' THEN
    RAISE EXCEPTION 'Invalid ledger posting payload' USING ERRCODE = '22023';
  END IF;

  -- Fast-path idempotency SELECT avoids burning XIDs on replays
  SELECT lt.id, lt.request_hash INTO v_existing_id, v_existing_hash
  FROM public.ledger_transactions lt
  WHERE lt.idempotency_key = p_idempotency_key;

  IF v_existing_id IS NOT NULL THEN
    IF v_existing_hash <> p_request_hash THEN
      RAISE EXCEPTION 'IDEMPOTENCY_PAYLOAD_MISMATCH for key %', p_idempotency_key
        USING ERRCODE = 'VNT01';
    END IF;
    RETURN QUERY SELECT v_existing_id, false;
    RETURN;
  END IF;

  -- Synchronous pre-check using unbounded NUMERIC (exact 6dp, finite, >0, zero-sum)
  SELECT
    COUNT(*),
    COALESCE(SUM(CASE WHEN e.direction = 'debit'  THEN e.amount ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN e.direction = 'credit' THEN e.amount ELSE 0 END), 0),
    COUNT(*) FILTER (
      WHERE e.entry_id IS NULL OR e.account_id IS NULL
         OR e.direction NOT IN ('debit', 'credit')
         OR e.amount IS NULL
         OR e.amount IN ('NaN'::numeric, 'Infinity'::numeric, '-Infinity'::numeric)
         OR e.amount <= 0
         OR e.amount <> trunc(e.amount, 6)
    )
  INTO v_cnt, v_debits, v_credits, v_bad_amt
  FROM jsonb_to_recordset(p_entries)
    AS e(entry_id UUID, account_id UUID, direction TEXT, amount NUMERIC);

  IF v_cnt < 2 OR v_bad_amt > 0 OR v_debits <= 0 OR v_debits <> v_credits THEN
    RAISE EXCEPTION 'Ledger entries failed pre-check (cnt=%, bad=%, dr=%, cr=%)',
      v_cnt, v_bad_amt, v_debits, v_credits
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.ledger_transactions (
    id, idempotency_key, request_hash, tx_xid, tx_type, currency,
    reference_type, reference_id, commission_run_id,
    reverses_tx_id, adjustment_of_tx_id, actor_type, actor_id, metadata
  ) VALUES (
    p_tx_id, p_idempotency_key, p_request_hash, pg_catalog.pg_current_xact_id(), p_tx_type, p_currency,
    p_reference_type, p_reference_id, p_commission_run_id,
    p_reverses_tx_id, p_adjustment_of_tx_id, p_actor_type, p_actor_id,
    COALESCE(p_metadata, '{}'::jsonb)
  )
  ON CONFLICT (idempotency_key) DO NOTHING
  RETURNING id INTO v_inserted_id;

  IF v_inserted_id IS NULL THEN
    SELECT lt.id, lt.request_hash INTO v_existing_id, v_existing_hash
    FROM public.ledger_transactions lt
    WHERE lt.idempotency_key = p_idempotency_key;

    -- Snapshot guard under REPEATABLE READ / SERIALIZABLE where conflicting row may be invisible
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Concurrent idempotency conflict for key %; retry transaction', p_idempotency_key
        USING ERRCODE = '40001';
    END IF;
    IF v_existing_hash <> p_request_hash THEN
      RAISE EXCEPTION 'IDEMPOTENCY_PAYLOAD_MISMATCH for key %', p_idempotency_key
        USING ERRCODE = 'VNT01';
    END IF;
    RETURN QUERY SELECT v_existing_id, false;
    RETURN;
  END IF;

  -- Lock ONLY member_* (allow_overdraft = false) rows in ascending UUID order!
  FOR v_acct_id IN
    SELECT DISTINCT e.account_id
    FROM jsonb_to_recordset(p_entries)
      AS e(entry_id UUID, account_id UUID, direction TEXT, amount NUMERIC)
    JOIN public.ledger_accounts a ON a.id = e.account_id
    WHERE a.allow_overdraft = false
    ORDER BY e.account_id ASC
  LOOP
    PERFORM 1 FROM public.ledger_accounts WHERE id = v_acct_id FOR UPDATE;
  END LOOP;

  -- Assert multi-leg net delta >= 0 per member account (credit-before-debit safe!)
  FOR v_acct IN
    SELECT
      a.id,
      a.cached_balance,
      SUM(CASE WHEN e.direction = a.normal_balance THEN e.amount ELSE -e.amount END)::NUMERIC AS net_delta
    FROM jsonb_to_recordset(p_entries)
      AS e(entry_id UUID, account_id UUID, direction TEXT, amount NUMERIC)
    JOIN public.ledger_accounts a ON a.id = e.account_id
    WHERE a.allow_overdraft = false
    GROUP BY a.id, a.cached_balance
  LOOP
    v_net_delta := v_acct.net_delta;
    IF v_acct.cached_balance + v_net_delta < 0 THEN
      RAISE EXCEPTION 'INSUFFICIENT_FUNDS on account %', v_acct.id USING ERRCODE = 'VNT02';
    END IF;
  END LOOP;

  -- Insert entries applying credits (normal_balance) BEFORE debits for multi-leg same-account safety
  FOR v_entry IN
    SELECT
      e.entry_id,
      e.account_id,
      e.direction,
      e.amount::NUMERIC(20,6) AS amount,
      a.normal_balance,
      a.allow_overdraft,
      a.currency AS account_currency
    FROM jsonb_to_recordset(p_entries)
      AS e(entry_id UUID, account_id UUID, direction TEXT, amount NUMERIC)
    LEFT JOIN public.ledger_accounts a ON a.id = e.account_id
    ORDER BY e.account_id ASC,
             CASE WHEN e.direction = a.normal_balance THEN 0 ELSE 1 END ASC,
             e.entry_id ASC
  LOOP
    IF v_entry.normal_balance IS NULL THEN
      RAISE EXCEPTION 'Ledger account % not found', v_entry.account_id USING ERRCODE = '22023';
    END IF;
    IF v_entry.account_currency <> p_currency THEN
      RAISE EXCEPTION 'Ledger account % currency mismatch (account=%, tx=%)',
        v_entry.account_id, v_entry.account_currency, p_currency
        USING ERRCODE = '22023';
    END IF;

    v_next_seq := NULL;
    IF NOT v_entry.allow_overdraft THEN
      v_delta := CASE WHEN v_entry.direction = v_entry.normal_balance
                      THEN v_entry.amount ELSE -v_entry.amount END;
      UPDATE public.ledger_accounts
      SET cached_balance = cached_balance + v_delta,
          last_entry_seq = last_entry_seq + 1
      WHERE id = v_entry.account_id
      RETURNING last_entry_seq INTO v_next_seq;
    END IF;

    INSERT INTO public.ledger_entries (
      id, transaction_id, account_id, direction, amount, currency, account_seq
    ) VALUES (
      v_entry.entry_id, v_inserted_id, v_entry.account_id,
      v_entry.direction, v_entry.amount, p_currency, v_next_seq
    );
  END LOOP;

  RETURN QUERY SELECT v_inserted_id, true;
END;
$$;

-- ============================================================================
-- 8. Least-Privilege Role Grants (Strict Ledger & Audit Isolation)
-- ============================================================================

REVOKE ALL ON FUNCTION public.ensure_member_wallet(UUID,UUID,TEXT,TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.post_ledger_tx(UUID,TEXT,TEXT,TEXT,TEXT,TEXT,TEXT,UUID,UUID,UUID,TEXT,UUID,JSONB,JSONB) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vantora_app') THEN
    -- Immutable ledger & accounts: SELECT ONLY + SECURITY DEFINER functions
    REVOKE ALL ON public.ledger_transactions, public.ledger_entries, public.ledger_accounts
      FROM PUBLIC, vantora_app;
    GRANT SELECT ON public.ledger_transactions, public.ledger_entries, public.ledger_accounts
      TO vantora_app;

    GRANT EXECUTE ON FUNCTION public.ensure_member_wallet(UUID,UUID,TEXT,TEXT) TO vantora_app;
    GRANT EXECUTE ON FUNCTION public.post_ledger_tx(UUID,TEXT,TEXT,TEXT,TEXT,TEXT,TEXT,UUID,UUID,UUID,TEXT,UUID,JSONB,JSONB) TO vantora_app;

    -- Append-only audit logs: SELECT + INSERT only
    REVOKE ALL ON public.audit_logs FROM PUBLIC, vantora_app;
    GRANT SELECT, INSERT ON public.audit_logs TO vantora_app;

    -- Sequences required by app inserts
    GRANT USAGE, SELECT ON SEQUENCE public.vnt_member_seq TO vantora_app;
    GRANT USAGE, SELECT ON SEQUENCE public.network_nodes_node_seq_seq TO vantora_app;

    -- Operational mutable tables (SELECT, INSERT, UPDATE, DELETE where needed)
    GRANT SELECT, INSERT, UPDATE, DELETE ON
      public.roles,
      public.roles_permissions,
      public.admin_recovery_codes,
      public.member_sessions,
      public.admin_sessions,
      public.otp_challenges,
      public.password_setup_tokens,
      public.activation_codes,
      public.sponsor_closure,
      public.member_leg_volume_monthly,
      public.bsc_scanner_cursors,
      public.outbox_events,
      public.dashboard_popups,
      public.admin_broadcasts,
      public.gl_account_snapshots,
      public.ledger_account_watermarks
    TO vantora_app;

    -- Financial & identity tables: SELECT, INSERT, UPDATE (no DELETE)
    GRANT SELECT, INSERT, UPDATE ON
      public.users,
      public.admin_users,
      public.admin_impersonation_sessions,
      public.approval_requests,
      public.network_nodes,
      public.plans,
      public.level_income_rules,
      public.salary_slabs,
      public.commission_runs,
      public.topups,
      public.leg_volume_events,
      public.subscriptions,
      public.income_records,
      public.roi_compounding_requests,
      public.deposit_addresses,
      public.admin_receiver_addresses,
      public.onchain_transfer_events,
      public.usdt_deposit_intents,
      public.manual_fund_requests,
      public.fund_transfers,
      public.income_transfers,
      public.member_payout_addresses,
      public.withdrawal_requests,
      public.kyc_submissions,
      public.support_messages,
      public.export_jobs,
      public.system_settings,
      public.reconciliation_runs
    TO vantora_app;

    -- Append-only checkpoint seals: SELECT + INSERT only
    GRANT SELECT, INSERT ON public.audit_checkpoints TO vantora_app;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vantora_recon') THEN
    GRANT SELECT ON ALL TABLES IN SCHEMA public TO vantora_recon;
    REVOKE ALL ON FUNCTION public.ensure_member_wallet(UUID,UUID,TEXT,TEXT) FROM vantora_recon;
    REVOKE ALL ON FUNCTION public.post_ledger_tx(UUID,TEXT,TEXT,TEXT,TEXT,TEXT,TEXT,UUID,UUID,UUID,TEXT,UUID,JSONB,JSONB) FROM vantora_recon;
  END IF;
END $$;
