import { revealSeconds } from "./Requester";
import { nameOf, photoOf } from "../helpers/identity";
import { Songbook, PublicUser } from "../models";

const now = Date.parse("2026-01-01T00:00:00Z");
const guest: PublicUser = {
  id: 1,
  first_name: "Andrew",
  last_initial: "S",
  social_auth: [{ picture: "original" }],
};
const book = {
  last_advance_automatic: true,
  last_nav_action_taken_at: new Date(now).toISOString(),
  current_song_entry: { requester: guest },
  is_noodle_mode: false,
} as Songbook;

it("counts down only the opening three seconds even after a resync", () => {
  expect(
    [0, 1000, 2000, 3000, 30000].map((ms) =>
      revealSeconds({ ...book }, now + ms)
    )
  ).toEqual([3, 2, 1, 0, 0]);
});
it("skips the reveal on manual advances, noodle mode and anonymous entries", () => {
  expect(revealSeconds({ ...book, last_advance_automatic: false }, now)).toBe(
    0
  );
  expect(revealSeconds({ ...book, is_noodle_mode: true }, now)).toBe(0);
  expect(
    revealSeconds(
      {
        ...book,
        current_song_entry: {
          ...book.current_song_entry,
          requester: undefined,
        },
      },
      now
    )
  ).toBe(0);
});
it("uses profile overrides with social identity as a fallback", () => {
  expect(nameOf(guest)).toBe("Andrew S.");
  expect(photoOf(guest)).toBe("original");
  const custom = { ...guest, display_name: "Drew", avatar_url: "custom" };
  expect(nameOf(custom)).toBe("Drew");
  expect(photoOf(custom)).toBe("custom");
});
