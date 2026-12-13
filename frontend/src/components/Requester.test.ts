import { revealSeconds } from "../hooks/useRequesterCountdown";
import { nameOf, photoOf } from "../helpers/identity";
import { ApplicationState, PublicUser } from "../models";

const now = Date.parse("2026-01-01T00:00:00Z");
const guest: PublicUser = {
  id: 1,
  first_name: "Andrew",
  last_initial: "S",
  social_auth: [{ picture: "original" }],
};
const clock = {
  phase: ApplicationState.ActionPrompt,
  deadline: now + 7000,
  remaining: 7000,
  startedAt: now,
  pausedAt: null,
  pausedMs: 0,
};

it("adds the requester only for the final five seconds of the seven-second action", () => {
  expect(
    [0, 1999, 2000, 3000, 4000, 5000, 6000, 6999, 7000].map((ms) =>
      revealSeconds(clock, now + ms)
    )
  ).toEqual([0, 0, 5, 4, 3, 2, 1, 1, 0]);
});
it("freezes while paused and leaves all of preparation and playback clear", () => {
  expect(
    revealSeconds({ ...clock, deadline: null, remaining: 2350 }, now + 9000)
  ).toBe(3);
  for (const phase of [
    ApplicationState.PrepForSong,
    ApplicationState.ShowSong,
  ]) {
    expect(revealSeconds({ ...clock, phase }, now + 3000)).toBe(0);
  }
  expect(revealSeconds(null, now)).toBe(0);
});
it("uses profile overrides with social identity as a fallback", () => {
  expect(nameOf(guest)).toBe("Andrew S.");
  expect(photoOf(guest)).toBe("original");
  const custom = { ...guest, display_name: "Drew", avatar_url: "custom" };
  expect(nameOf(custom)).toBe("Drew");
  expect(photoOf(custom)).toBe("custom");
});
