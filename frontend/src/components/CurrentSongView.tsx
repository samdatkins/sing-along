import { MyStats } from "./PowerHour";
import {
  RequesterCue,
  useRequesterCountdown,
} from "../hooks/useRequesterCountdown";
import { useAttendance } from "../hooks/useAttendance";
import { Button, Flex, Text, useMediaQuery } from "@chakra-ui/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { UseAsyncReturn, useAsync } from "react-async-hook";
import {
  DEFAULT_FONT_SCALE,
  MAX_FONT_ONE_COLUMN,
  Songbook,
  SongCatalogEntry,
  User,
} from "../models";
import { usePlayback } from "../hooks/usePlayback";
import NavBar from "./NavBar";
import TabContainer from "./TabContainer";

import { AxiosResponse } from "axios";
import { useParams } from "react-router-dom";
import SongbookContext from "../contexts/SongbookContext";
import { useSongbookWebSocket } from "../hooks/useSongbookWebSocket";
import { getCurrentSong, setSongbookSong } from "../services/songs";
import Snowfall from "react-snowfall";

const PREVIEW_DEBOUNCE_MS = 200;

interface CurrentSongViewProps {
  asyncUser: UseAsyncReturn<false | AxiosResponse<User, any>, never[]>;
}

function CurrentSongView({ asyncUser }: CurrentSongViewProps) {
  const user = asyncUser.result && asyncUser.result.data;
  const [fontScale, setFontScale] = useState(DEFAULT_FONT_SCALE);
  const [firstColDispIndex, setFirstColDispIndex] = useState(0);
  const columnsOnScreenUserSetting = user
    ? user.userprofile.columns_to_display
    : 1;
  const columnsOnScreen =
    fontScale > MAX_FONT_ONE_COLUMN ? 1 : columnsOnScreenUserSetting;

  const [bump, setBump] = useState<{
    direction: "left" | "right";
    key: number;
  } | null>(null);
  const bumpCounterRef = useRef(0);
  const handleBoundaryBump = useCallback((direction: "left" | "right") => {
    bumpCounterRef.current += 1;
    setBump({ direction, key: bumpCounterRef.current });
  }, []);
  const clearBump = useCallback(() => setBump(null), []);

  // null = showing server's current song; number = 1-based preview position
  const [previewPosition, setPreviewPosition] = useState<number | null>(null);
  const [isCommitting, setIsCommitting] = useState(false);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Latest known 1-based song index from the server or a completed commit — used when preview is null so rapid navigatePreview calls do not use stale songbook.current_song_position. */
  const liveSongPositionRef = useRef(1);
  /** After PATCH + execute, we wait until songbook.current_song_position matches before clearing preview (avoids flash of stale song data). */
  const committedPositionRef = useRef<number | null>(null);

  const { sessionKey } = useParams();

  // A slow HTTP reload can finish after a newer WebSocket update.
  const latest = useRef<AxiosResponse<Songbook>>();
  const acceptSnapshot = (response: AxiosResponse<Songbook>) => {
    const previous = latest.current;
    if (
      previous &&
      previous.data.session_key === response.data.session_key &&
      previous.data.playback_version > response.data.playback_version
    ) {
      return previous;
    }
    latest.current = response;
    return response;
  };

  const asyncSongbook = useAsync(
    async () => acceptSnapshot(await getCurrentSong(sessionKey)),
    [],
    { setLoading: (state) => ({ ...state, loading: true }) }
  );

  const songbook = asyncSongbook?.result?.data;
  useAttendance(songbook?.session_key);
  const [cue, setCue] = useState<RequesterCue>();
  const catalog = songbook?.song_catalog ?? [];

  const effectivePosition =
    previewPosition ?? songbook?.current_song_position ?? 0;
  const isPreviewing = previewPosition !== null;

  const [isMobileDevice] = useMediaQuery("(max-width: 900px)");
  const playback = usePlayback(
    songbook,
    isPreviewing || isCommitting || isMobileDevice,
    asyncSongbook.execute
  );

  const previewCatalogEntry: SongCatalogEntry | undefined =
    isPreviewing && catalog.length > 0
      ? catalog.find((e) => e.position === previewPosition)
      : undefined;

  const commitPreview = useCallback(
    async (position: number) => {
      const entry = catalog.find((e) => e.position === position);
      if (!entry || !sessionKey) return;
      setIsCommitting(true);
      try {
        const success = await setSongbookSong(sessionKey, entry.position);
        const refreshed = await asyncSongbook.execute();
        if (!success || refreshed.data.current_song_position !== position) {
          setPreviewPosition(null);
          setIsCommitting(false);
          return;
        }
        liveSongPositionRef.current = position;
        committedPositionRef.current = position;
      } catch {
        setPreviewPosition(null);
        committedPositionRef.current = null;
        setIsCommitting(false);
      }
    },
    [catalog, sessionKey, asyncSongbook]
  );

  const sortedPositions = catalog.map((e) => e.position).sort((a, b) => a - b);

  const navigatePreview = useCallback(
    (delta: number) => {
      if (sortedPositions.length === 0) return;

      setPreviewPosition((prev) => {
        const current = prev ?? liveSongPositionRef.current;
        let idx = sortedPositions.indexOf(current);
        if (idx === -1) {
          // Current position not in catalog; find the nearest entry
          idx = sortedPositions.findIndex((p) => p >= current);
          if (idx === -1) idx = sortedPositions.length - 1;
        }
        const newIdx = Math.max(
          0,
          Math.min(sortedPositions.length - 1, idx + delta)
        );
        return sortedPositions[newIdx];
      });
    },
    [sortedPositions]
  );

  // Clear preview/committing only once server songbook reflects the committed position (avoids stale asyncSongbook.result flash).
  useEffect(() => {
    const committed = committedPositionRef.current;
    if (committed === null) return;
    const serverPos = songbook?.current_song_position;
    if (serverPos === committed) {
      committedPositionRef.current = null;
      setIsCommitting(false);
      // Only clear preview if the user hasn't navigated to a new position during the commit
      if (previewPosition === null || previewPosition === committed) {
        setPreviewPosition(null);
        setFirstColDispIndex(0);
      }
    }
  }, [songbook?.current_song_position, asyncSongbook.result, previewPosition]);

  // Debounce: commit preview after PREVIEW_DEBOUNCE_MS of inactivity
  useEffect(() => {
    if (previewPosition === null || isCommitting) return;

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = setTimeout(() => {
      commitPreview(previewPosition);
    }, PREVIEW_DEBOUNCE_MS);

    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, [previewPosition, isCommitting, commitPreview]);

  const currentSongEntryId = songbook?.current_song_entry?.id;
  useEffect(() => {
    setFirstColDispIndex(0);
  }, [currentSongEntryId]);

  useEffect(() => {
    if (previewPosition !== null) return;
    const pos = songbook?.current_song_position;
    if (pos != null && pos >= 1) {
      liveSongPositionRef.current = pos;
    }
  }, [songbook?.current_song_position, previewPosition]);

  const { sendCountdown } = useSongbookWebSocket<Songbook>({
    onCountdown: setCue,
    sessionKey,
    onMessage: (data) => {
      if (!isPreviewing && !isCommitting) {
        asyncSongbook.merge({
          result: acceptSnapshot({ data } as AxiosResponse<Songbook>),
        });
      }
    },
  });

  const countdown = useRequesterCountdown(
    songbook,
    isMobileDevice || isPreviewing || isCommitting ? null : playback.clock,
    cue,
    setCue,
    sendCountdown
  );
  const reveal = !isPreviewing && !isCommitting ? countdown : undefined;

  if (asyncSongbook.error && !songbook)
    return (
      <Flex align="center" direction="column" p={8} gap={4}>
        <Text>
          Couldn’t join this sing-along. Check your code or try again.
        </Text>
        <Button as="a" href="/live/">
          Back to home
        </Button>
      </Flex>
    );

  return (
    <>
      {asyncSongbook?.result?.data?.theme?.toLowerCase() === "christmas" && (
        <Snowfall
          style={{
            position: "fixed",
            width: "100vw",
            height: "100vh",
            opacity: ".3",
          }}
          radius={[0.5, 1.5]}
          speed={[0.5, 1.5]}
        />
      )}
      <SongbookContext.Provider value={asyncSongbook?.result?.data}>
        <Flex
          padding="1rem"
          paddingTop=".5rem"
          flexDir="column"
          height="100%"
          maxH={reveal ? "100dvh" : undefined}
        >
          <NavBar
            playback={playback}
            isMobileDevice={isMobileDevice}
            asyncSongbook={asyncSongbook}
            firstColDispIndex={firstColDispIndex}
            setFirstColDispIndex={setFirstColDispIndex}
            columnsToDisplay={columnsOnScreen}
            asyncUser={asyncUser}
            setFontScale={setFontScale}
            fontScale={fontScale}
            navigatePreview={navigatePreview}
            isPreviewing={isPreviewing}
            previewCatalogEntry={previewCatalogEntry}
            effectivePosition={effectivePosition}
            onBoundaryBump={handleBoundaryBump}
          />
          {songbook &&
            !songbook.is_noodle_mode &&
            (isMobileDevice || !songbook.is_songbook_owner) && (
              <MyStats book={songbook} />
            )}
          {songbook?.total_songs !== 0 && (
            <TabContainer
              countdown={reveal}
              asyncSongbook={asyncSongbook}
              asyncUser={asyncUser}
              applicationState={playback.phase}
              firstColDispIndex={firstColDispIndex}
              columnsOnScreen={columnsOnScreen}
              fontScale={fontScale}
              isPreviewing={isPreviewing || isCommitting}
              bumpDirection={bump?.direction ?? null}
              bumpKey={bump?.key ?? 0}
              clearBump={clearBump}
            />
          )}
        </Flex>
      </SongbookContext.Provider>
    </>
  );
}

export default CurrentSongView;
