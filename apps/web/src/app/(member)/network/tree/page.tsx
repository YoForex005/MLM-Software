'use client';

import { useCallback, useEffect, useState } from 'react';
import { BinaryTreeView, PageHeader, type BinaryTreeNode } from '@/components/ui';
import { apiFetch } from '@/lib/api-client';
import { useToast } from '@/lib/toast-context';

interface TreeApiResponse {
  root: BinaryTreeNode | null;
}

export default function BinaryTreePage() {
  const { toast } = useToast();
  const [root, setRoot] = useState<BinaryTreeNode | null>(null);
  const [levels, setLevels] = useState(4);
  const [rootUserCode, setRootUserCode] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const loadTree = useCallback(
    async (targetCode: string | null, depth: number) => {
      setLoading(true);
      try {
        const qs = new URLSearchParams({ levels: String(depth) });
        if (targetCode) qs.set('userCode', targetCode);
        const res = await apiFetch<TreeApiResponse>(`/api/v1/member/network/tree?${qs.toString()}`);
        setRoot(res.root);
      } catch (err) {
        toast({
          title: 'Unable to load binary tree',
          description: err instanceof Error ? err.message : 'Target node may be outside your subtree.',
          tone: 'danger',
        });
      } finally {
        setLoading(false);
      }
    },
    [toast],
  );

  useEffect(() => {
    queueMicrotask(() => {
      void loadTree(rootUserCode, levels);
    });
  }, [levels, loadTree, rootUserCode]);

  const handleSelectNode = (userCode: string) => {
    setRootUserCode(userCode);
  };

  const handleSearch = (userCode: string) => {
    const trimmed = userCode.trim().toUpperCase();
    if (!trimmed) {
      setRootUserCode(null);
      return;
    }
    setRootUserCode(trimmed);
  };

  const handleResetRoot = () => {
    setRootUserCode(null);
  };

  return (
    <div className="mx-auto max-w-[1440px] space-y-6">
      <PageHeader
        title="Binary Placement Tree"
        subtitle="Pure binary adjacency (LEFT / RIGHT). Select any node to re-root or adjust visible depth (2–6 levels)."
        onRefresh={() => loadTree(rootUserCode, levels)}
        refreshing={loading}
      />

      <BinaryTreeView
        root={root}
        levels={levels}
        onLevelsChange={(n) => setLevels(Math.min(6, Math.max(2, n)))}
        onSelectNode={handleSelectNode}
        onSearch={handleSearch}
        onResetRoot={handleResetRoot}
        loading={loading}
      />
    </div>
  );
}
