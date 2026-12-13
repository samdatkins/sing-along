import { Requester } from "./Requester";
import {
  AddIcon,
  Icon,
  QuestionOutlineIcon,
  WarningTwoIcon,
} from "@chakra-ui/icons";
import {
  Box,
  Button,
  Flex,
  HStack,
  Heading,
  IconButton,
  Kbd,
  Link,
  Portal,
  Skeleton,
  Text,
  Tooltip,
  useDisclosure,
  usePrevious,
} from "@chakra-ui/react";
import { keyframes } from "@emotion/react";
import { useEffect, useMemo, useState } from "react";
import { BsSuitHeartFill } from "react-icons/bs";
import { LINES_PER_COLUMN, SongCatalogEntry, Songbook, User } from "../models";

import { AxiosResponse } from "axios";
import { UseAsyncReturn } from "react-async-hook";
import { FaFastBackward, FaFastForward } from "react-icons/fa";
import { Link as RouterLink, useOutlet } from "react-router-dom";
import { countTabColumns } from "../helpers/tab";
import { useTimeDisplay } from "../hooks/useTimeDisplay";
import type { usePlayback } from "../hooks/usePlayback";
import ColumnMap from "./ColumnMap";
import HamburgerMenu from "./HamburgerMenu";
import MemberAvatarGroup from "./MemberAvatarGroup";
import SongbookList from "./SongbookList";
import StatsModal from "./StatsModal";
import { QueueUpdates, SessionTotals } from "./PowerHour";
import Timer from "./Timer";
import HeartButton from "./LikeButton";
import KeyboardShortcutsModal from "./KeyboardShortcutsModal";
import SpotifyPlayModal from "./SpotifyPlayModal";

interface NavBarProps {
  revealing: boolean;
  playback: ReturnType<typeof usePlayback>;
  isMobileDevice: boolean;
  asyncSongbook: UseAsyncReturn<AxiosResponse<Songbook, any>, never[]>;
  firstColDispIndex: number;
  setFirstColDispIndex: React.Dispatch<React.SetStateAction<number>>;
  columnsToDisplay: number;
  asyncUser: UseAsyncReturn<false | AxiosResponse<User, any>, never[]>;
  setFontScale: React.Dispatch<React.SetStateAction<number>>;
  fontScale: number;
  navigatePreview: (delta: number) => void;
  isPreviewing: boolean;
  previewCatalogEntry?: SongCatalogEntry;
  effectivePosition: number;
  onBoundaryBump: (direction: "left" | "right") => void;
}

export default function NavBar({
  revealing,
  playback: timerControls,
  isMobileDevice,
  asyncSongbook,
  firstColDispIndex,
  setFirstColDispIndex,
  columnsToDisplay,
  asyncUser,
  setFontScale,
  fontScale,
  navigatePreview,
  isPreviewing,
  previewCatalogEntry,
  effectivePosition,
  onBoundaryBump,
}: NavBarProps) {
  // Outlet that conditionally renders the add song drawer based on URL
  const addSongModalOutlet = useOutlet();
  const [shouldAnimateHeart, setShouldAnimateHeart] = useState(false);

  const { showTotals, toggleTotals } = useTimeDisplay();
  const currentSongbook = asyncSongbook.result?.data;
  const isHost =
    !isMobileDevice &&
    currentSongbook?.is_songbook_owner &&
    !currentSongbook.is_noodle_mode;
  const progress = currentSongbook && (
    <>
      {currentSongbook.title} - (song {effectivePosition} of{" "}
      {currentSongbook.total_songs})
    </>
  );
  const likesCount =
    asyncSongbook?.result?.data?.current_song_entry?.likes_count;
  const previousLikesCount = usePrevious(
    asyncSongbook?.result?.data?.current_song_entry?.likes_count
  );

  useEffect(() => {
    if (
      previousLikesCount !== undefined &&
      likesCount !== undefined &&
      likesCount > previousLikesCount
    ) {
      setShouldAnimateHeart(true);
    }
  }, [likesCount, previousLikesCount]);

  const {
    isOpen: isStatsOpen,
    onOpen: onStatsOpen,
    onClose: onStatsClose,
  } = useDisclosure();
  const {
    isOpen: isListOpen,
    onOpen: onListOpen,
    onClose: onListClose,
  } = useDisclosure();
  const {
    isOpen: isHelpOpen,
    onOpen: onHelpOpen,
    onClose: onHelpClose,
  } = useDisclosure();

  const totalColumns = useMemo(
    () =>
      countTabColumns(
        asyncSongbook.result?.data?.current_song_entry?.song?.content,
        LINES_PER_COLUMN,
        fontScale
      ),
    [fontScale, asyncSongbook.result?.data?.current_song_entry?.song?.content]
  );

  const showStats =
    isHost && (timerControls.finished || currentSongbook.total_songs === 0);
  useEffect(() => {
    if (showStats) onStatsOpen();
  }, [showStats, onStatsOpen]);

  const addIconStyle = {
    opacity: "65%",
    margin: "0px",
    padding: "0px",
  };

  const animationKeyframes = keyframes`
0% { transform: scale(1); }
25% { transform: scale(1.5) }
50% { transform: scale(1); }
`;

  const handleNextClick = () => {
    if (asyncSongbook?.result?.data?.is_noodle_mode) navigatePreview(1);
  };

  const handlePreviousClick = () => {
    if (asyncSongbook?.result?.data?.is_noodle_mode) navigatePreview(-1);
  };

  const handleSongbookClick = () => {
    if (!currentSongbook?.is_songbook_owner) return;
    onListOpen();
  };

  return (
    <Flex flexDir="row" justifyContent="space-between">
      {/* LEFT COLUMN */}
      <Flex
        justifyContent="space-between"
        width={!isMobileDevice ? "33%" : "12%"}
      >
        <Flex paddingRight="1rem" gap="0.5rem" alignItems="center">
          <HamburgerMenu
            onToggleTotals={isHost ? toggleTotals : undefined}
            isMobileDevice={isMobileDevice}
            timerControls={timerControls}
            isLive={!!timerControls.clock?.deadline}
            addSongModalOutlet={addSongModalOutlet}
            asyncSongbook={asyncSongbook}
            firstColDispIndex={firstColDispIndex}
            setFirstColDispIndex={setFirstColDispIndex}
            totalColumns={totalColumns}
            columnsToDisplay={columnsToDisplay}
            asyncUser={asyncUser}
            setFontScale={setFontScale}
            fontScale={fontScale}
            navigatePreview={navigatePreview}
            isPreviewing={isPreviewing}
            onHelpOpen={onHelpOpen}
            effectivePosition={effectivePosition}
            onBoundaryBump={onBoundaryBump}
          />
          <IconButton
            aria-label="Keyboard shortcuts"
            icon={<QuestionOutlineIcon />}
            variant="outline"
            size="md"
            onClick={onHelpOpen}
          />
          <KeyboardShortcutsModal
            isHost={!!isHost}
            isOpen={isHelpOpen}
            onClose={onHelpClose}
            isSongbookOwner={
              asyncSongbook.result
                ? asyncSongbook.result.data.is_songbook_owner
                : false
            }
          />
        </Flex>
        <Box pt=".5rem">
          {!isMobileDevice && (
            <ColumnMap
              columnsToDisplay={columnsToDisplay}
              firstColDispIndex={firstColDispIndex}
              totalColumns={totalColumns}
              setFirstColDispIndex={setFirstColDispIndex}
            />
          )}
        </Box>

        {isHost ? (
          <Tooltip label="Open songbook stats" hasArrow>
            <Heading
              as="button"
              type="button"
              aria-label={`Open songbook stats for ${currentSongbook.session_key}`}
              fontFamily="Ubuntu Mono"
              alignSelf="flex-start"
              rounded="md"
              _hover={{ color: "teal.500" }}
              _focusVisible={{ boxShadow: "outline" }}
              onClick={onStatsOpen}
              onKeyDown={(event) => {
                // Let Space activate the button without toggling playback.
                if (event.code === "Space") event.stopPropagation();
              }}
            >
              {currentSongbook.session_key.split("").map((char, keyIdx) => (
                <Kbd key={keyIdx}>{char}</Kbd>
              ))}
            </Heading>
          </Tooltip>
        ) : (
          <Flex></Flex>
        )}
      </Flex>
      {/* MIDDLE COLUMN */}
      <Flex
        alignItems="center"
        width={!isMobileDevice ? "34%" : "78%"}
        justifyContent="center"
      >
        <Flex direction="column">
          {!!asyncSongbook?.result && currentSongbook ? (
            <>
              {revealing ? (
                <Heading textAlign="center">Up next</Heading>
              ) : (
                <>
                  <Text
                    as="h2"
                    display="inline-block"
                    fontSize="2xl"
                    align="center"
                  >
                    <HStack spacing="8px" justifyContent="center">
                      {!isPreviewing &&
                        currentSongbook?.current_song_entry?.is_flagged && (
                          <WarningTwoIcon />
                        )}{" "}
                      <Link
                        fontWeight="bold"
                        target="_blank"
                        rel="noopener noreferrer"
                        href={
                          isPreviewing
                            ? undefined
                            : currentSongbook.current_song_entry?.song.url
                        }
                      >
                        "
                        {isPreviewing && previewCatalogEntry
                          ? previewCatalogEntry.title
                          : currentSongbook.current_song_entry?.song.title}
                        " by{" "}
                        {isPreviewing && previewCatalogEntry
                          ? previewCatalogEntry.artist
                          : currentSongbook.current_song_entry?.song.artist}
                      </Link>
                      {!isPreviewing && (
                        <SpotifyPlayModal
                          spotify_ID={
                            asyncSongbook?.result?.data?.current_song_entry
                              ?.song?.spotify_ID
                          }
                          timerControls={timerControls}
                        />
                      )}
                      {!isPreviewing &&
                        currentSongbook?.current_song_entry?.likes_count > 0 &&
                        currentSongbook?.is_songbook_owner && (
                          <HStack spacing="4px">
                            <Icon
                              as={BsSuitHeartFill}
                              color="red"
                              size="16px"
                              animation={
                                shouldAnimateHeart
                                  ? `${animationKeyframes} 1s ease-in-out`
                                  : ""
                              }
                              onAnimationEnd={() =>
                                setShouldAnimateHeart(false)
                              }
                            />
                            <Text fontSize="16px">
                              {currentSongbook.current_song_entry.likes_count ||
                                0}
                            </Text>
                          </HStack>
                        )}
                    </HStack>
                  </Text>
                  {!isPreviewing &&
                    currentSongbook.current_song_entry?.requester && (
                      <Requester
                        user={currentSongbook.current_song_entry.requester}
                      />
                    )}
                </>
              )}
              <Flex direction="row" justifyContent="center" alignItems="center">
                {asyncSongbook?.result?.data?.is_noodle_mode && (
                  <Button
                    mr="20px"
                    size="xs"
                    colorScheme="blue"
                    isDisabled={effectivePosition <= 1}
                    onClick={handlePreviousClick}
                  >
                    <FaFastBackward />
                  </Button>
                )}
                <Box
                  onClick={handleSongbookClick}
                  cursor={
                    currentSongbook.is_songbook_owner ? "pointer" : "default"
                  }
                  textAlign="center"
                  fontSize="1.5xl"
                >
                  {isHost ? (
                    <QueueUpdates
                      key={currentSongbook.session_key}
                      book={currentSongbook}
                      running={!!timerControls.clock?.deadline && !isPreviewing}
                    >
                      {progress}
                    </QueueUpdates>
                  ) : (
                    progress
                  )}
                </Box>
                <SongbookList
                  isListOpen={isListOpen}
                  onListClose={onListClose}
                  onNavigate={asyncSongbook.execute}
                  sessionKey={asyncSongbook?.result?.data?.session_key}
                />
                {asyncSongbook?.result?.data?.is_noodle_mode && (
                  <Button
                    ml="20px"
                    size="xs"
                    colorScheme="blue"
                    isDisabled={
                      effectivePosition >= currentSongbook.total_songs
                    }
                    onClick={handleNextClick}
                  >
                    <FaFastForward />
                  </Button>
                )}
              </Flex>
            </>
          ) : (
            <Skeleton
              isLoaded={!!asyncSongbook?.result}
              flex="1"
              height="2rem"
            />
          )}
        </Flex>
      </Flex>
      {/* RIGHT COLUMN */}
      <Flex
        width={!isMobileDevice ? "33%" : "10%"}
        justifyContent="space-between"
      >
        <Flex flex="1" alignItems="center" justifyContent="flex-end" pr="4">
          {isHost && showTotals && timerControls.clock && (
            <SessionTotals clock={timerControls.clock} />
          )}
        </Flex>
        <Flex justifyContent="center" minW="4rem" mr="3">
          {isHost &&
            (timerControls.clock ? (
              !revealing && <Timer clock={timerControls.clock} />
            ) : (
              <Button
                isDisabled={!currentSongbook.current_song_entry}
                onClick={timerControls.start}
              >
                Start
              </Button>
            ))}
        </Flex>
        {isHost ? (
          currentSongbook?.session_key && (
            <>
              <Flex onClick={onStatsOpen}>
                <MemberAvatarGroup
                  membersList={currentSongbook.membership_set}
                />
              </Flex>
              {isStatsOpen && (
                <StatsModal
                  key={String(timerControls.finished)}
                  finalTotals={timerControls.finalTotals}
                  isOpen={isStatsOpen}
                  onClose={onStatsClose}
                  sessionKey={currentSongbook.session_key}
                  songbookTitle={currentSongbook.title}
                  totalSongs={currentSongbook.total_songs}
                  membersList={currentSongbook.membership_set}
                />
              )}
            </>
          )
        ) : (
          <Flex justifyContent="end"> </Flex>
        )}
        {addSongModalOutlet}
      </Flex>

      {(!asyncSongbook?.result?.data?.is_songbook_owner ||
        isMobileDevice ||
        asyncSongbook?.result?.data?.is_noodle_mode) && (
        <HeartButton asyncSongbook={asyncSongbook} />
      )}

      {(!asyncSongbook?.result?.data?.is_songbook_owner ||
        isMobileDevice ||
        asyncSongbook?.result?.data?.is_noodle_mode) && (
        <Portal>
          <Flex position="fixed" right="10px" bottom="10px">
            <Button
              as={RouterLink}
              to={"add-song"}
              colorScheme="blue"
              {...addIconStyle}
            >
              <AddIcon />
            </Button>
          </Flex>
        </Portal>
      )}
    </Flex>
  );
}
