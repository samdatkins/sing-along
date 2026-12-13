import { useEffect, useState } from "react";
import { ApplicationState, PublicUser, Songbook } from "../models";
import type { Clock } from "./usePlayback";

export type Countdown = { seconds: number; requester: PublicUser };
export type RequesterCue = Countdown & {
  session_key: string;
  playback_version: number;
  current_id: number;
  next_id: number;
};

export function revealSeconds(clock: Clock | null, now: number) {
  if (clock?.phase !== ApplicationState.ActionPrompt) return 0;
  const ms = clock.deadline === null ? clock.remaining : clock.deadline - now;
  return ms > 0 && ms <= 5000 ? Math.ceil(ms / 1000) : 0;
}

export function useRequesterCountdown(
  book: Songbook | undefined,
  clock: Clock | null,
  cue: RequesterCue | undefined,
  setCue: (cue: RequesterCue | undefined) => void,
  send: (entry: number, version: number, seconds: number) => void
): Countdown | undefined {
  const [, tick] = useState(0);
  const current = book?.current_song_entry;
  const version = book?.playback_version;
  const entry = current?.id;
  const seconds = revealSeconds(clock, Date.now());

  // Publish from the playback deadline so a pause or a delayed tick never
  // advances the reveal independently of the host's timer.
  useEffect(() => {
    if (
      clock?.phase !== ApplicationState.ActionPrompt ||
      !entry ||
      version === undefined
    )
      return;
    let timer: ReturnType<typeof setTimeout>;
    const update = () => {
      const now = Date.now();
      const left = revealSeconds(clock, now);
      tick((n) => n + 1);
      if (left) send(entry, version, left);
      if (clock.deadline !== null) {
        const ms = clock.deadline - now;
        if (ms > 0)
          timer = setTimeout(
            update,
            ms > 5000 ? ms - 5000 : ms - (left - 1) * 1000
          );
      } else if (left) {
        timer = setTimeout(update, 1000);
      }
    };
    // Let a navigation reset the previous clock before sending a new cue.
    timer = setTimeout(update, 0);
    return () => clearTimeout(timer);
  }, [clock, entry, version, send]);

  // Drop stale cues if the host disconnects or cancels the countdown.
  useEffect(() => {
    if (!cue) return;
    const timer = setTimeout(() => setCue(undefined), 1250);
    return () => clearTimeout(timer);
  }, [cue, setCue]);

  if (!book || book.is_noodle_mode || !current || (!seconds && !cue)) return;
  const next = book.song_catalog
    .filter((item) => item.position > current.position)
    .sort((a, b) => a.position - b.position)[0];
  if (!next) return;
  if (clock) {
    if (!seconds) return;
    const requester = book.membership_set.find(
      (m) => m.user.id === next.requested_by_id
    )?.user;
    if (requester) return { seconds, requester };
  }
  if (
    cue &&
    cue.session_key === book.session_key &&
    cue.playback_version === version &&
    cue.current_id === entry &&
    cue.next_id === next.id
  )
    return cue;
  return undefined;
}
