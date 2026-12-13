import { act, create, ReactTestRenderer } from "react-test-renderer";
import { ApplicationState as Phase, Songbook } from "../models";
import { nextSongbookSong } from "../services/songs";
import { usePlayback } from "./usePlayback";

vi.mock("../services/songs", () => ({ nextSongbookSong: vi.fn() }));

function snapshot(version: number, automatic = false) {
  return {
    session_key: "ABCD",
    current_song_entry: { id: version + 10 },
    playback_version: version,
    last_advance_automatic: automatic,
    is_songbook_owner: true,
    is_noodle_mode: false,
  } as Songbook;
}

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
  return null;
}

beforeEach(() => {
  vi.useFakeTimers();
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
  expect(playback.clock!.startedAt).toBe(start + 90000);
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
  tick(60000);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(7000);
  });
  expect(playback.clock).toBeNull();
  expect(playback.finished).toBe(true);
  tick(150000);
  act(() => playback.start());
  expect(playback.finished).toBe(false);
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
