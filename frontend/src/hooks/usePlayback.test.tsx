import { act, create, ReactTestRenderer } from "react-test-renderer";
import { ApplicationState as Phase, Songbook } from "../models";
import { nextSongbookSong } from "../services/songs";
import { useRequesterCountdown } from "./useRequesterCountdown";
import { sessionTotals, usePlayback } from "./usePlayback";

vi.mock("../services/songs", () => ({ nextSongbookSong: vi.fn() }));

function snapshot(version: number, automatic = false) {
  return {
    session_key: "ABCD",
    current_song_entry: { id: version + 10, position: 1 },
    song_catalog: [{ id: 20, position: 3, requested_by_id: 2 }],
    membership_set: [{ user: { id: 2, first_name: "Jamie" } }],
    playback_version: version,
    last_advance_automatic: automatic,
    is_songbook_owner: true,
    is_noodle_mode: false,
  } as Songbook;
}

const sendCue = vi.fn();
let countdown: ReturnType<typeof useRequesterCountdown>;
let playback: ReturnType<typeof usePlayback>;
let root: ReactTestRenderer;
const reload = vi.fn(async () => ({ data: snapshot(1, true) }));
function Host({
  book,
  suspended = false,
}: {
  book: Songbook;
  suspended?: boolean;
}) {
  playback = usePlayback(book, suspended, reload);
  countdown = useRequesterCountdown(
    book,
    suspended ? null : playback.clock,
    undefined,
    () => {},
    sendCue
  );
  return null;
}

beforeEach(() => {
  vi.useFakeTimers();
  const storage = new Map<string, string>();
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("sessionStorage", {
    getItem: storage.get.bind(storage),
    setItem: storage.set.bind(storage),
    removeItem: storage.delete.bind(storage),
  });
  vi.stubGlobal("performance", {
    getEntriesByType: () => [{ type: "reload" }],
  });
  vi.stubGlobal("document", { body: { style: { overflow: "" } } });
  vi.mocked(nextSongbookSong).mockResolvedValue("advanced");
  act(() => {
    root = create(<Host book={snapshot(0)} />);
  });
  act(() => playback.start());
});
afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function tick(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

it("adds the next requester during DANCE and clears it for all eight seconds of prep", async () => {
  tick(60000);
  tick(1999);
  expect(sendCue).not.toHaveBeenCalled();
  for (const seconds of [5, 4, 3, 2, 1]) {
    tick(seconds === 5 ? 1 : 1000);
    expect(playback.phase).toBe(Phase.ActionPrompt);
    expect(countdown?.requester.first_name).toBe("Jamie");
    expect(countdown?.seconds).toBe(seconds);
    expect(sendCue).toHaveBeenLastCalledWith(10, 0, seconds);
  }
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1000);
  });
  act(() => root.update(<Host book={snapshot(1, true)} />));
  expect(countdown).toBeUndefined();
  tick(7999);
  expect(playback.phase).toBe(Phase.PrepForSong);
  expect(countdown).toBeUndefined();
  expect(sendCue).toHaveBeenCalledTimes(5);
  tick(1);
  expect(playback.phase).toBe(Phase.ShowSong);
});

it("advances once after 60 + 7 seconds and waits for confirmation before prep", async () => {
  tick(60000);
  expect(playback.phase).toBe(Phase.ActionPrompt);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(7000);
  });
  expect(nextSongbookSong).toHaveBeenCalledWith("ABCD", 10, 0);
  expect(reload).toHaveBeenCalledOnce();
  tick(8000);
  expect(playback.phase).toBe(Phase.ActionPrompt);
  act(() => root.update(<Host book={snapshot(1, true)} />));
  expect(playback.phase).toBe(Phase.PrepForSong);
  tick(8000);
  expect(playback.phase).toBe(Phase.ShowSong);
  expect(nextSongbookSong).toHaveBeenCalledOnce();
});

it("cancels an imminent advance during preview and grants a full song on manual navigation", () => {
  tick(60000);
  tick(6900);
  act(() => root.update(<Host book={snapshot(0)} suspended />));
  tick(500);
  act(() => root.update(<Host book={snapshot(1)} />));
  tick(59000);
  expect(playback.phase).toBe(Phase.ShowSong);
  expect(nextSongbookSong).not.toHaveBeenCalled();
  tick(1000);
  expect(playback.phase).toBe(Phase.ActionPrompt);
});

it("preserves pause time, ignores unrelated updates and resets without navigation", () => {
  const start = playback.clock!.startedAt;
  tick(55000);
  act(() => playback.playPauseToggle());
  expect(playback.clock!.pausedAt).toBe(start + 55000);
  tick(90000);
  act(() => playback.playPauseToggle());
  expect(playback.clock!.startedAt).toBe(start);
  expect(playback.clock!.pausedMs).toBe(90000);
  expect(playback.clock!.pausedAt).toBeNull();
  tick(4000);
  act(() => root.update(<Host book={snapshot(0)} />));
  tick(1000);
  expect(playback.phase).toBe(Phase.ActionPrompt);
  act(() => playback.refresh());
  tick(7000);
  expect(playback.phase).toBe(Phase.ShowSong);
  expect(nextSongbookSong).not.toHaveBeenCalled();
});

it("stops at the end instead of repeatedly advancing", async () => {
  vi.mocked(nextSongbookSong).mockResolvedValueOnce("end");
  reload.mockResolvedValueOnce({ data: snapshot(0) });
  act(() => playback.playPauseToggle());
  tick(3000);
  act(() => playback.playPauseToggle());
  tick(60000);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(7000);
  });
  expect(playback.clock).toBeNull();
  expect(playback.finished).toBe(true);
  expect(playback.finalTotals).toEqual({ pausedMs: 3000, runtimeMs: 67000 });
  tick(150000);
  act(() => playback.start());
  expect(playback.finished).toBe(false);
  expect(playback.clock!.pausedMs).toBe(0);
  expect(nextSongbookSong).toHaveBeenCalledOnce();
});

it("does not retry an expired timer while a request is pending or interrupt a newer song", async () => {
  let finish!: () => void;
  vi.mocked(nextSongbookSong).mockImplementationOnce(
    () =>
      new Promise<"stale">((resolve) => {
        finish = () => resolve("stale");
      })
  );
  tick(60000);
  tick(7000);
  act(() => root.update(<Host book={snapshot(0)} suspended />));
  act(() => root.update(<Host book={snapshot(0)} />));
  tick(1000);
  expect(nextSongbookSong).toHaveBeenCalledOnce();
  act(() => root.update(<Host book={snapshot(1)} />));
  tick(10000);
  await act(async () => {
    finish();
  });
  expect(reload).toHaveBeenCalledOnce();
  tick(50000);
  expect(playback.phase).toBe(Phase.ActionPrompt);
});

function reloadTab(version = 0) {
  window.dispatchEvent(new Event("pagehide"));
  act(() => root.unmount());
  act(() => {
    root = create(<Host book={snapshot(version)} />);
  });
}

it("restores a running countdown and accumulates pauses across reloads", () => {
  tick(10000);
  const deadline = playback.clock!.deadline;
  reloadTab();
  expect(playback.clock!.deadline).toBe(deadline);
  act(() => playback.playPauseToggle());
  tick(12000);
  act(() => playback.playPauseToggle());
  tick(5000);
  act(() => playback.playPauseToggle());
  tick(23000);
  reloadTab();
  tick(1000);
  expect(playback.clock!.deadline).toBeNull();
  expect(playback.clock!.remaining).toBe(45000);
  expect(sessionTotals(playback.clock!, Date.now())).toEqual({
    pausedMs: 36000,
    runtimeMs: 15000,
  });
  act(() => playback.playPauseToggle());
  tick(45000);
  expect(playback.phase).toBe(Phase.ActionPrompt);
  expect(playback.clock!.pausedMs).toBe(36000);
});

it("does not resume a different playback version", () => {
  reloadTab(1);
  expect(playback.clock).toBeNull();
});

it("never resumes a timer on ordinary navigation", () => {
  vi.stubGlobal("performance", {
    getEntriesByType: () => [{ type: "navigate" }],
  });
  reloadTab();
  expect(playback.clock).toBeNull();
});
