import { useEffect, useState, useSyncExternalStore } from "react";

import { useCustomFeatureActive } from "../features";

const THREAD_ROW_SELECTOR = "li[data-thread-item]";
const SIDEBAR_LIST_SELECTOR = '[data-slot="sidebar-content"], [data-custom-shelf-dock="true"]';
const FREEZE_REGION_SELECTOR =
  '[data-slot="sidebar-content"], [data-custom-shelf-dock="true"], [data-slot="hover-card-content"], [role="tooltip"]';

export interface FreezableSidebarThread {
  readonly id: string;
  readonly environmentId?: string | undefined;
  readonly pinnedAt?: string | null | undefined;
  readonly pinOrderKey?: string | null | undefined;
  readonly activeOrderKey?: string | null | undefined;
  readonly settledOverride?: string | null | undefined;
  readonly snoozedAt?: string | null | undefined;
  readonly snoozedUntil?: string | null | undefined;
}

function defaultThreadKey(thread: FreezableSidebarThread): string {
  return thread.environmentId ? `${thread.environmentId}:${thread.id}` : thread.id;
}

export interface FreezableSidebarPartition<T extends FreezableSidebarThread> {
  readonly pinnedThreads: readonly T[];
  readonly activeThreads: readonly T[];
  readonly workingThreads: readonly T[];
  readonly snoozedThreads: readonly T[];
  readonly settledThreads: readonly T[];
}

type PartitionSectionKey = "pinned" | "active" | "working" | "snoozed" | "settled";

const PARTITION_SECTIONS: readonly PartitionSectionKey[] = [
  "pinned",
  "active",
  "working",
  "snoozed",
  "settled",
];

interface FrozenPartitionSnapshot {
  readonly sections: Readonly<Record<PartitionSectionKey, readonly string[]>>;
  readonly userActionsByKey: ReadonlyMap<string, string>;
}

let hoverFrozen = false;
const hoverFreezeListeners = new Set<() => void>();

function setHoverFrozen(next: boolean) {
  if (hoverFrozen === next) return;
  hoverFrozen = next;
  for (const listener of hoverFreezeListeners) listener();
}

function subscribeHoverFrozen(listener: () => void) {
  hoverFreezeListeners.add(listener);
  return () => {
    hoverFreezeListeners.delete(listener);
  };
}

function getHoverFrozenSnapshot() {
  return hoverFrozen;
}

function userActionSignature(thread: FreezableSidebarThread): string {
  return [
    thread.pinnedAt ?? "",
    thread.pinOrderKey ?? "",
    thread.activeOrderKey ?? "",
    thread.settledOverride ?? "",
    thread.snoozedAt ?? "",
    thread.snoozedUntil ?? "",
  ].join("\0");
}

function sectionThreadsOf<T extends FreezableSidebarThread>(
  partition: FreezableSidebarPartition<T>,
  section: PartitionSectionKey,
): readonly T[] {
  switch (section) {
    case "pinned":
      return partition.pinnedThreads;
    case "active":
      return partition.activeThreads;
    case "working":
      return partition.workingThreads;
    case "snoozed":
      return partition.snoozedThreads;
    case "settled":
      return partition.settledThreads;
  }
}

function capturePartitionSnapshot<T extends FreezableSidebarThread>(
  partition: FreezableSidebarPartition<T>,
  keyOf: (thread: T) => string,
): FrozenPartitionSnapshot {
  const userActionsByKey = new Map<string, string>();
  const capture = (threads: readonly T[]) =>
    threads.map((thread) => {
      const key = keyOf(thread);
      userActionsByKey.set(key, userActionSignature(thread));
      return key;
    });
  return {
    sections: {
      pinned: capture(partition.pinnedThreads),
      active: capture(partition.activeThreads),
      working: capture(partition.workingThreads),
      snoozed: capture(partition.snoozedThreads),
      settled: capture(partition.settledThreads),
    },
    userActionsByKey,
  };
}

/** Keeps unchanged-user-action threads in their frozen section/slot with live objects; moves user actions immediately. */
function applyHoverFrozenPartition<
  T extends FreezableSidebarThread,
  P extends FreezableSidebarPartition<T>,
>(fresh: P, snapshot: FrozenPartitionSnapshot, keyOf: (thread: T) => string): P {
  const freshByKey = new Map<string, T>();
  for (const section of PARTITION_SECTIONS) {
    for (const thread of sectionThreadsOf(fresh, section)) {
      freshByKey.set(keyOf(thread), thread);
    }
  }

  const output: Record<PartitionSectionKey, T[]> = {
    pinned: [],
    active: [],
    working: [],
    snoozed: [],
    settled: [],
  };
  const placed = new Set<string>();

  for (const section of PARTITION_SECTIONS) {
    for (const key of snapshot.sections[section]) {
      const thread = freshByKey.get(key);
      if (!thread) continue;
      if (userActionSignature(thread) !== snapshot.userActionsByKey.get(key)) continue;
      output[section].push(thread);
      placed.add(key);
    }
  }

  for (const section of PARTITION_SECTIONS) {
    for (const thread of sectionThreadsOf(fresh, section)) {
      const key = keyOf(thread);
      if (placed.has(key)) continue;
      output[section].push(thread);
      placed.add(key);
    }
  }

  return {
    ...fresh,
    pinnedThreads: output.pinned,
    activeThreads: output.active,
    workingThreads: output.working,
    snoozedThreads: output.snoozed,
    settledThreads: output.settled,
  };
}

/**
 * Freezes sidebar section membership and row order while the pointer hovers
 * over a sidebar thread list, releasing immediately on pointer leave, window
 * blur, or optimistic drag drop.
 */
export function useHoverFrozenSidebarPartition<
  T extends FreezableSidebarThread,
  P extends FreezableSidebarPartition<T>,
>(partition: P, bypass: boolean, keyOf: (thread: T) => string = defaultThreadKey): P {
  const enabled = useCustomFeatureActive("sidebar-hover-freeze");
  const isHoverFrozen = useSyncExternalStore(
    subscribeHoverFrozen,
    getHoverFrozenSnapshot,
    getHoverFrozenSnapshot,
  );
  const active = enabled && isHoverFrozen && !bypass;
  const [snapshot, setSnapshot] = useState<FrozenPartitionSnapshot | null>(null);

  if (!active) {
    if (snapshot !== null) setSnapshot(null);
    return partition;
  }

  if (snapshot === null) {
    setSnapshot(capturePartitionSnapshot(partition, keyOf));
    return partition;
  }

  return applyHoverFrozenPartition(partition, snapshot, keyOf);
}

/** #2: Tracks mouse hover over sidebar thread lists without releasing on pointerdown so clicks land on the hovered card. */
export function SidebarHoverFreezeFeature() {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- manages document pointer listeners for the hover-freeze store
  useEffect(() => {
    const syncHoverTarget = (event: PointerEvent) => {
      if (event.pointerType !== "mouse" || event.buttons !== 0) return;
      const target = event.target instanceof Element ? event.target : null;
      if (!hoverFrozen) {
        if (target?.closest(THREAD_ROW_SELECTOR) && target.closest(SIDEBAR_LIST_SELECTOR)) {
          setHoverFrozen(true);
        }
        return;
      }
      if (!target || !target.closest(FREEZE_REGION_SELECTOR)) {
        setHoverFrozen(false);
      }
    };

    const onPointerOut = (event: PointerEvent) => {
      if (!hoverFrozen) return;
      const related = event.relatedTarget instanceof Element ? event.relatedTarget : null;
      if (related && related.closest(FREEZE_REGION_SELECTOR)) return;
      setHoverFrozen(false);
    };

    const onBlur = () => {
      setHoverFrozen(false);
    };

    document.addEventListener("pointerover", syncHoverTarget, true);
    document.addEventListener("pointermove", syncHoverTarget, true);
    document.addEventListener("pointerout", onPointerOut, true);
    window.addEventListener("blur", onBlur);

    return () => {
      document.removeEventListener("pointerover", syncHoverTarget, true);
      document.removeEventListener("pointermove", syncHoverTarget, true);
      document.removeEventListener("pointerout", onPointerOut, true);
      window.removeEventListener("blur", onBlur);
      setHoverFrozen(false);
    };
  }, []);

  return null;
}
