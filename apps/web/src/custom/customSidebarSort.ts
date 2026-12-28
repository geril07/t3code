import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { threadWokeAt } from "@t3tools/client-runtime/state/thread-settled";
import { sortPinnedThreadsByOrderKey } from "@t3tools/client-runtime/state/thread-sort";
import {
  hasUnseenCompletion,
  resolveThreadListRowStatus,
} from "@t3tools/client-runtime/state/thread-status";

import { resolveThreadLastVisitedAt } from "../components/Sidebar.logic";
import { useUiStateStore } from "../uiStateStore";

function parseMs(value: string | null | undefined): number {
  if (!value) return 0;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function resolveActivityMs(thread: EnvironmentThreadShell): number {
  return Math.max(
    parseMs(thread.latestRun?.completedAt),
    parseMs(thread.latestRun?.startedAt),
    parseMs(thread.latestRun?.requestedAt),
    parseMs(thread.latestUserMessageAt),
    parseMs(thread.latestUserAuthoredMessageAt),
    parseMs(thread.updatedAt),
    parseMs(thread.createdAt),
  );
}

/**
 * Priority rank for #10 when the Working shelf is disabled:
 *   0 — Done / Needs attention (approval, input, action, request, failed, limited, unread Done, woke)
 *   1 — Working (preparing, working, waiting, connecting, reconnecting)
 *   2 — Idle (read/ready, offline)
 */
function resolvePriorityRank(
  thread: EnvironmentThreadShell,
  localLastVisitedAtById: Readonly<Record<string, string>>,
  nowIso: string,
): 0 | 1 | 2 {
  const localLastVisitedAt =
    localLastVisitedAtById[`${thread.environmentId}:${thread.id}`] ??
    localLastVisitedAtById[thread.id];
  const lastVisitedAt = resolveThreadLastVisitedAt(thread.lastVisitedAt, localLastVisitedAt);
  const status = resolveThreadListRowStatus({ ...thread, lastVisitedAt });

  if (
    status === "approval" ||
    status === "input" ||
    status === "action" ||
    status === "request" ||
    status === "failed" ||
    status === "limited"
  ) {
    return 0;
  }

  if (
    status === "preparing" ||
    status === "working" ||
    status === "waiting" ||
    status === "connecting" ||
    status === "reconnecting"
  ) {
    return 1;
  }

  if (hasUnseenCompletion({ ...thread, lastVisitedAt })) {
    return 0;
  }

  const wokeAt = threadWokeAt(thread, { now: nowIso });
  if (wokeAt !== null) {
    const wokeAtMs = parseMs(wokeAt);
    const lastVisitedMs = parseMs(lastVisitedAt);
    if (wokeAtMs > 0 && lastVisitedMs < wokeAtMs && thread.settledOverride !== "settled") {
      return 0;
    }
  }

  return 2;
}

function sortCustomActiveThreads(
  threads: readonly EnvironmentThreadShell[],
): EnvironmentThreadShell[] {
  const localLastVisitedAtById = useUiStateStore.getState().threadLastVisitedAtById;
  const nowIso = new Date().toISOString();
  return [...threads].toSorted((a, b) => {
    const rankDiff =
      resolvePriorityRank(a, localLastVisitedAtById, nowIso) -
      resolvePriorityRank(b, localLastVisitedAtById, nowIso);
    if (rankDiff !== 0) return rankDiff;

    const activityDiff = resolveActivityMs(b) - resolveActivityMs(a);
    if (activityDiff !== 0) return activityDiff;

    if (a.environmentId !== b.environmentId) {
      return a.environmentId.localeCompare(b.environmentId);
    }
    return a.id.localeCompare(b.id);
  });
}

export const CUSTOM_ACTIVE_SECTION_SORTERS = {
  pinned: (threads: readonly EnvironmentThreadShell[]) => sortPinnedThreadsByOrderKey(threads),
  active: (threads: readonly EnvironmentThreadShell[]) => sortCustomActiveThreads(threads),
};
