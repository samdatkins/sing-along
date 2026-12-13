import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ApplicationState as Phase,
  AppStateToTimerMap,
  Songbook,
} from "../models";
import { nextSongbookSong } from "../services/songs";

export type Clock = {
  phase: Phase;
  deadline: number | null;
  remaining: number;
  startedAt: number;
  pausedAt: number | null;
};

function startPhase(phase: Phase, previous?: Clock, now = Date.now()): Clock {
  const remaining = AppStateToTimerMap[phase] * 1000;
  const pausedAt = previous?.pausedAt ?? null;
  return {
    phase,
    remaining,
    deadline: pausedAt === null ? now + remaining : null,
    startedAt: previous?.startedAt ?? now,
    pausedAt,
  };
}

function resume(clock: Clock, now: number): Clock {
  return {
    ...clock,
    deadline: now + clock.remaining,
    startedAt: clock.startedAt + (now - (clock.pausedAt ?? now)),
    pausedAt: null,
  };
}

function togglePause(clock: Clock): Clock {
  const now = Date.now();
  return clock.deadline === null
    ? resume(clock, now)
    : {
        ...clock,
        deadline: null,
        pausedAt: now,
        remaining: Math.max(0, clock.deadline - now),
      };
}

// Each timeout belongs to exactly one phase and one server snapshot.
function schedulePhase(
  clock: Clock,
  change: (next: Clock) => void,
  advance: () => void
) {
  if (clock.deadline === null) return;
  const timeout = setTimeout(() => {
    if (clock.phase === Phase.ActionPrompt) {
      advance();
    } else {
      change(
        startPhase(
          clock.phase === Phase.ShowSong ? Phase.ActionPrompt : Phase.ShowSong,
          clock
        )
      );
    }
  }, Math.max(0, clock.deadline - Date.now()));
  return () => clearTimeout(timeout);
}

export function usePlayback(
  book: Songbook | undefined,
  suspended: boolean,
  reload: () => Promise<{ data: Songbook }>
) {
  const [clock, setClock] = useState<Clock | null>(null);
  const [finished, setFinished] = useState(false);
  const submitted = useRef<number>();
  const session = book?.session_key;
  const entry = book?.current_song_entry?.id;
  const version = book?.playback_version;
  const automatic = book?.last_advance_automatic;
  const enabled = book?.is_songbook_owner && !book.is_noodle_mode && !!entry;
  const phase = clock?.phase ?? Phase.ShowSong;

  useLayoutEffect(() => {
    submitted.current = undefined;
    setFinished(false);
    // Only a confirmed automatic advance gets the 8-second preparation phase.
    setClock((old) => {
      if (!old || !enabled) return null;
      return startPhase(automatic ? Phase.PrepForSong : Phase.ShowSong, old);
    });
  }, [session, entry, version, automatic, enabled]);

  useLayoutEffect(() => {
    if (
      !clock ||
      suspended ||
      !enabled ||
      !session ||
      !entry ||
      version === undefined
    )
      return;
    return schedulePhase(clock, setClock, async () => {
      // A reload can resolve before React renders its new version.
      if (submitted.current === version) return;
      submitted.current = version;
      const stop = () => {
        if (submitted.current !== version) return;
        submitted.current = undefined;
        setClock((old) => (old === clock ? null : old));
      };
      try {
        const result = await nextSongbookSong(session, entry, version);
        // A WebSocket update may already have installed the next clock.
        if (result === "end" && submitted.current === version) {
          stop();
          setFinished(true);
        }
        const { data } = await reload();
        // If neither the socket nor reload supplied a new version, stop safely.
        if (data.playback_version === version) stop();
      } catch (error) {
        console.error("Could not synchronize playback", error);
        stop();
      }
    });
  }, [clock, suspended, enabled, session, entry, version, reload]);

  useEffect(() => {
    if (phase !== Phase.ActionPrompt) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [phase]);

  return {
    clock,
    phase,
    finished,
    start: () => {
      setFinished(false);
      setClock(startPhase(Phase.ShowSong));
    },
    refresh: () =>
      setClock(
        (old) => old && startPhase(Phase.ShowSong, resume(old, Date.now()))
      ),
    playPauseToggle: () => setClock((old) => old && togglePause(old)),
  };
}
