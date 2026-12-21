import type { PoolClient } from './db.js';
import { AppError, isPgErrorCode } from './errors.js';

export type BinaryLeg = 'left' | 'right';

export async function generateNextVntMemberCode(client: PoolClient): Promise<string> {
  const res = await client.query<{ code: string }>(
    `SELECT 'VNT' || nextval('public.vnt_member_seq')::text AS code`,
  );
  const code = res.rows[0]?.code;
  if (!code) {
    throw new AppError(500, 'MEMBER_CODE_GEN_FAILED', 'Unable to allocate member code.');
  }
  return code;
}

/**
 * Finds the outermost available leaf along `preferredLeg` ('left' | 'right')
 * starting from `rootSponsorId` using pure binary adjacency (no ltree placement_path).
 */
export async function findOutermostLeafSlot(
  client: PoolClient,
  rootSponsorId: string,
  preferredLeg: BinaryLeg,
): Promise<string> {
  const res = await client.query<{ leaf_id: string }>(
    `WITH RECURSIVE walk AS (
       SELECT n.user_id, 0 AS depth
       FROM public.network_nodes n
       WHERE n.user_id = $1
       UNION ALL
       SELECT child.user_id, w.depth + 1
       FROM walk w
       JOIN public.network_nodes child
         ON child.placement_id = w.user_id
        AND child.position_leg = $2
       WHERE w.depth < 10000
     )
     SELECT user_id AS leaf_id
     FROM walk
     ORDER BY depth DESC
     LIMIT 1`,
    [rootSponsorId, preferredLeg],
  );
  const leafId = res.rows[0]?.leaf_id;
  if (!leafId) {
    throw new AppError(404, 'SPONSOR_NOT_FOUND', 'Sponsor node not found in network tree.');
  }
  return leafId;
}

/**
 * Inserts a new member node into `network_nodes` with bounded `23505` spillover
 * retry (max 8 attempts), escalating to an advisory lock on the sponsor root
 * on the final attempt. Also populates bounded `sponsor_closure` (depth 0..20)
 * and increments sponsor's `direct_count`.
 */
export async function insertMemberNetworkNode(
  client: PoolClient,
  input: {
    userId: string;
    sponsorId: string;
    positionLeg: BinaryLeg;
  },
): Promise<{ placementId: string; positionLeg: BinaryLeg }> {
  const sponsorNodeRes = await client.query<{
    user_id: string;
    sponsor_depth: number;
    sponsor_path: string | null;
  }>(
    `SELECT user_id, sponsor_depth, sponsor_path::text AS sponsor_path
     FROM public.network_nodes
     WHERE user_id = $1`,
    [input.sponsorId],
  );
  const sponsorNode = sponsorNodeRes.rows[0];
  if (!sponsorNode) {
    throw new AppError(400, 'SPONSOR_NOT_FOUND', 'Valid sponsor code is required.');
  }

  let placementId: string | null = null;
  const maxAttempts = 8;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    if (attempt === maxAttempts) {
      await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [
        `placement:${input.sponsorId}`,
      ]);
    }
    const candidatePlacementId = await findOutermostLeafSlot(
      client,
      input.sponsorId,
      input.positionLeg,
    );

    await client.query('SAVEPOINT sp_place_node');
    try {
      await client.query(
        `INSERT INTO public.network_nodes (
          user_id, sponsor_id, placement_id, position_leg, is_active, sponsor_depth, direct_count
        ) VALUES ($1, $2, $3, $4, false, $5, 0)`,
        [
          input.userId,
          input.sponsorId,
          candidatePlacementId,
          input.positionLeg,
          sponsorNode.sponsor_depth + 1,
        ],
      );
      await client.query('RELEASE SAVEPOINT sp_place_node');
      placementId = candidatePlacementId;
      break;
    } catch (err) {
      await client.query('ROLLBACK TO SAVEPOINT sp_place_node');
      await client.query('RELEASE SAVEPOINT sp_place_node');
      if (isPgErrorCode(err, '23505') && attempt < maxAttempts) {
        continue;
      }
      throw err;
    }
  }

  if (!placementId) {
    throw new AppError(409, 'PLACEMENT_CONFLICT', 'Could not place node due to concurrent signups; retry.');
  }

  // Assign path_label & sponsor_path (nlevel <= 400) if node_seq is assigned
  await client.query(
    `UPDATE public.network_nodes child
     SET path_label = 'n' || to_hex(child.node_seq),
         sponsor_path = CASE
           WHEN parent.sponsor_path IS NOT NULL AND nlevel(parent.sponsor_path) < 400
             THEN parent.sponsor_path || ('n' || to_hex(child.node_seq))::ltree
           ELSE NULL
         END
     FROM public.network_nodes parent
     WHERE child.user_id = $1 AND parent.user_id = $2`,
    [input.userId, input.sponsorId],
  );

  // Increment sponsor direct_count
  await client.query(
    `UPDATE public.network_nodes SET direct_count = direct_count + 1, updated_at = now() WHERE user_id = $1`,
    [input.sponsorId],
  );

  // Populate bounded sponsor_closure (depth 0..20)
  await client.query(
    `INSERT INTO public.sponsor_closure (ancestor_id, descendant_id, depth)
     VALUES ($1, $1, 0)
     ON CONFLICT (ancestor_id, descendant_id) DO NOTHING`,
    [input.userId],
  );
  await client.query(
    `INSERT INTO public.sponsor_closure (ancestor_id, descendant_id, depth)
     SELECT sc.ancestor_id, $1, sc.depth + 1
     FROM public.sponsor_closure sc
     WHERE sc.descendant_id = $2 AND sc.depth < 20
     ON CONFLICT (ancestor_id, descendant_id) DO NOTHING`,
    [input.userId, input.sponsorId],
  );

  return { placementId, positionLeg: input.positionLeg };
}

/**
 * Checks whether `targetUserId` sits inside `rootUserId`'s binary subtree using
 * a pure adjacency upward recursive CTE (zero cross-tree member leakage!).
 */
export async function isNodeInBinarySubtree(
  client: PoolClient,
  rootUserId: string,
  targetUserId: string,
): Promise<boolean> {
  if (rootUserId === targetUserId) return true;
  const res = await client.query<{ found: number }>(
    `WITH RECURSIVE up AS (
       SELECT user_id, placement_id, 0 AS depth
       FROM public.network_nodes
       WHERE user_id = $1
       UNION ALL
       SELECT n.user_id, n.placement_id, u.depth + 1
       FROM up u
       JOIN public.network_nodes n ON n.user_id = u.placement_id
       WHERE u.placement_id IS NOT NULL AND u.depth < 10000
     )
     SELECT 1 AS found FROM up WHERE user_id = $2 LIMIT 1`,
    [targetUserId, rootUserId],
  );
  return (res.rowCount ?? 0) > 0;
}
