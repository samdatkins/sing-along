import { HamburgerIcon, SettingsIcon } from "@chakra-ui/icons";
import {
  Button,
  Flex,
  Icon,
  IconButton,
  Menu,
  MenuButton,
  MenuItem,
  MenuList,
  MenuItemOption,
  MenuOptionGroup,
  useColorMode,
  useDisclosure,
} from "@chakra-ui/react";
import { FaEye } from "react-icons/fa";
import { AxiosResponse } from "axios";
import React, { useCallback, useEffect, useRef } from "react";
import { UseAsyncReturn } from "react-async-hook";
import { BiSliderAlt } from "react-icons/bi";
import {
  FaEdit,
  FaExclamationTriangle,
  FaExpandAlt,
  FaFastBackward,
  FaFastForward,
  FaHome,
  FaPause,
  FaPlay,
  FaTrash,
  FaUndoAlt,
} from "react-icons/fa";
import { MdOutlineMenuOpen } from "react-icons/md";
import QRCode from "react-qr-code";
import { Link as RouterLink, useNavigate, useParams } from "react-router-dom";
import {
  FONT_SCALE_INCREMENT,
  MAX_FONT_ONE_COLUMN,
  MAX_FONT_SCALE,
  MIN_FONT_SCALE,
  Songbook,
  User,
} from "../models";
import {
  deleteSongbookSong,
  setSongEntryFlagged,
} from "../services/songs";
import { timeLabels, type useTimeDisplay } from "../hooks/useTimeDisplay";
import JumpSearch from "./JumpSearch";

import {
  AlertDialog,
  AlertDialogBody,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogOverlay,
} from "@chakra-ui/react";
import CreateEditSongbook from "./CreateEditSongbook";
import SettingModal from "./SettingsModal";

const PLAIN_ARROW_INITIAL_HOLD_MS = 3000;
const PLAIN_ARROW_REPEAT_MS = 1000;

interface HamburgerMenuProps {
  timeDisplay?: ReturnType<typeof useTimeDisplay>;
  isMobileDevice: boolean;
  timerControls: {
    playPauseToggle: () => void;
    refresh: () => void;
  };
  isLive: boolean;
  addSongModalOutlet: React.ReactElement<
    any,
    string | React.JSXElementConstructor<any>
  > | null;
  asyncSongbook: UseAsyncReturn<AxiosResponse<Songbook, any>, never[]>;
  firstColDispIndex: number;
  setFirstColDispIndex: React.Dispatch<React.SetStateAction<number>>;
  totalColumns: number;
  columnsToDisplay: number;
  asyncUser: UseAsyncReturn<false | AxiosResponse<User, any>, never[]>;
  setFontScale: React.Dispatch<React.SetStateAction<number>>;
  fontScale: number;
  navigatePreview: (delta: number) => void;
  isPreviewing: boolean;
  onHelpOpen: () => void;
  effectivePosition: number;
  onBoundaryBump: (direction: "left" | "right") => void;
}
export default function HamburgerMenu({
  isMobileDevice,
  timeDisplay,
  timerControls,
  isLive,
  asyncSongbook,
  addSongModalOutlet,
  firstColDispIndex,
  setFirstColDispIndex,
  totalColumns,
  columnsToDisplay,
  setFontScale,
  fontScale,
  asyncUser,
  navigatePreview,
  isPreviewing,
  onHelpOpen,
  effectivePosition,
  onBoundaryBump,
}: HamburgerMenuProps) {
  const { toggleColorMode } = useColorMode();
  const { isOpen: isJumpSearchOpen, onOpen, onClose } = useDisclosure();
  const {
    isOpen: isSettingsOpen,
    onOpen: onSettingsOpen,
    onClose: onSettingsClose,
  } = useDisclosure();
  const {
    isOpen: isAlertOpen,
    onOpen: onAlertOpen,
    onClose: onAlertClose,
  } = useDisclosure();
  const {
    isOpen: isProfileOpen,
    onOpen: onProfileOpen,
    onClose: onProfileClose,
  } = useDisclosure();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const plainArrowLeftHoldTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const plainArrowLeftRepeatIntervalRef = useRef<ReturnType<
    typeof setInterval
  > | null>(null);
  const plainArrowRightHoldTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const plainArrowRightRepeatIntervalRef = useRef<ReturnType<
    typeof setInterval
  > | null>(null);

  const boundaryPressCountRef = useRef(0);
  const boundaryDirectionRef = useRef<"left" | "right" | null>(null);

  const BOUNDARY_PRESSES_TO_NAV = 5;

  const clearPlainArrowLeftSongNavTimers = () => {
    if (plainArrowLeftHoldTimerRef.current !== null) {
      clearTimeout(plainArrowLeftHoldTimerRef.current);
      plainArrowLeftHoldTimerRef.current = null;
    }
    if (plainArrowLeftRepeatIntervalRef.current !== null) {
      clearInterval(plainArrowLeftRepeatIntervalRef.current);
      plainArrowLeftRepeatIntervalRef.current = null;
    }
  };

  const clearPlainArrowRightSongNavTimers = () => {
    if (plainArrowRightHoldTimerRef.current !== null) {
      clearTimeout(plainArrowRightHoldTimerRef.current);
      plainArrowRightHoldTimerRef.current = null;
    }
    if (plainArrowRightRepeatIntervalRef.current !== null) {
      clearInterval(plainArrowRightRepeatIntervalRef.current);
      plainArrowRightRepeatIntervalRef.current = null;
    }
  };

  const isSongbookOwner = asyncSongbook.result
    ? asyncSongbook.result.data.is_songbook_owner
    : false;
  const user = asyncUser.result && asyncUser.result.data;
  const isStaff = user ? user.is_staff : false;
  const currentSongId =
    asyncSongbook.result?.data?.current_song_entry?.song?.id;
  const { sessionKey } = useParams();
  const addSongUrl = window.location.origin + `/live/${sessionKey}/add-song`;

  const handleFlagSong = async () => {
    await setSongEntryFlagged(
      asyncSongbook?.result?.data?.current_song_entry?.id
    );
    onAlertClose();
    asyncSongbook.execute();
  };
  const performSongNavAction = async (action: "next" | "prev" | "delete") => {
    if (action === "next") {
      navigatePreview(1);
      return;
    } else if (action === "prev") {
      navigatePreview(-1);
      return;
    }

    await deleteSongbookSong(
      asyncSongbook?.result?.data?.current_song_entry?.id
    );
    asyncSongbook.execute();
  };
  // handle what happens on key press
  const handleKeyPress = async (event: KeyboardEvent) => {
    // if the add song drawer is open, ignore all typing
    if (
      addSongModalOutlet ||
      isJumpSearchOpen ||
      isSettingsOpen ||
      !isSongbookOwner
    )
      return;

    if (event.metaKey || event.ctrlKey || event.altKey) {
      if (event.code === "Equal" || event.code === "Minus") {
        const delta =
          event.code === "Equal"
            ? FONT_SCALE_INCREMENT
            : -1 * FONT_SCALE_INCREMENT;
        setFontScale((scale) => {
          const newScale = delta + scale;
          if (newScale < MIN_FONT_SCALE) {
            return MIN_FONT_SCALE;
          } else if (newScale > MAX_FONT_SCALE) {
            return MAX_FONT_SCALE;
          } else {
            return newScale;
          }
        });
        setFirstColDispIndex(0);
      }
      return;
    }

    // Reset boundary press counter for any key that isn't a plain arrow
    if (
      event.code !== "ArrowLeft" &&
      event.code !== "ArrowRight"
    ) {
      boundaryPressCountRef.current = 0;
      boundaryDirectionRef.current = null;
    }

    // This first one is the only one that non-admins are allowed to use
    if (event.code === "Backquote") {
      toggleColorMode();
    } else if (event.code === "Delete") {
      if (!isPreviewing) performSongNavAction("delete");
    } else if (event.key === "!") {
      if (isPreviewing) return;
      await setSongEntryFlagged(
        asyncSongbook?.result?.data?.current_song_entry?.id
      );
      asyncSongbook.execute();
    } else if (event.code === "Space") {
      timerControls.playPauseToggle();
    } else if (event.code === "ArrowLeft" && event.shiftKey) {
      boundaryPressCountRef.current = 0;
      boundaryDirectionRef.current = null;
      navigatePreview(-1);
    } else if (event.code === "ArrowRight" && event.shiftKey) {
      boundaryPressCountRef.current = 0;
      boundaryDirectionRef.current = null;
      navigatePreview(1);
    } else if (event.code === "ArrowLeft" || event.code === "ArrowRight") {
      if (!event.repeat) {
        if (event.code === "ArrowLeft") {
          clearPlainArrowLeftSongNavTimers();
          plainArrowLeftHoldTimerRef.current = setTimeout(() => {
            plainArrowLeftHoldTimerRef.current = null;
            navigatePreview(-1);
            plainArrowLeftRepeatIntervalRef.current = setInterval(() => {
              navigatePreview(-1);
            }, PLAIN_ARROW_REPEAT_MS);
          }, PLAIN_ARROW_INITIAL_HOLD_MS);
        } else {
          clearPlainArrowRightSongNavTimers();
          plainArrowRightHoldTimerRef.current = setTimeout(() => {
            plainArrowRightHoldTimerRef.current = null;
            navigatePreview(1);
            plainArrowRightRepeatIntervalRef.current = setInterval(() => {
              navigatePreview(1);
            }, PLAIN_ARROW_REPEAT_MS);
          }, PLAIN_ARROW_INITIAL_HOLD_MS);
        }
      }
      const absoluteColumnDelta =
        fontScale > MAX_FONT_ONE_COLUMN ? 1 : columnsToDisplay;
      const columnDelta =
        event.code === "ArrowLeft"
          ? -1 * absoluteColumnDelta
          : absoluteColumnDelta;
      if (
        firstColDispIndex + columnDelta >= 0 &&
        firstColDispIndex + columnDelta <= totalColumns - 1
      ) {
        setFirstColDispIndex(firstColDispIndex + columnDelta);
        boundaryPressCountRef.current = 0;
        boundaryDirectionRef.current = null;
      } else if (!event.repeat) {
        const direction: "left" | "right" =
          event.code === "ArrowLeft" ? "left" : "right";
        const totalSongs = asyncSongbook.result?.data?.total_songs ?? 0;
        const atSongBoundary =
          (direction === "left" && effectivePosition <= 1) ||
          (direction === "right" && effectivePosition >= totalSongs);

        onBoundaryBump(direction);

        if (!atSongBoundary) {
          if (boundaryDirectionRef.current === direction) {
            boundaryPressCountRef.current += 1;
          } else {
            boundaryPressCountRef.current = 1;
            boundaryDirectionRef.current = direction;
          }

          if (boundaryPressCountRef.current >= BOUNDARY_PRESSES_TO_NAV) {
            navigatePreview(direction === "left" ? -1 : 1);
            setFirstColDispIndex(0);
            boundaryPressCountRef.current = 0;
            boundaryDirectionRef.current = null;
          }
        }
      }
    } else if (event.code === "KeyR") {
      timerControls.refresh();
    } else if (event.code === "KeyF") {
      alert(`This cancels the tab view truncation AND pauses the timer.`);
    } else if (event.key === "?") {
      onHelpOpen();
    } else if (event.code === "Slash") {
      onOpen();
    } else {
      return;
    }
    event.preventDefault();
  };

  const handleKeyUp = useCallback(
    (event: KeyboardEvent) => {
      if (
        addSongModalOutlet ||
        isJumpSearchOpen ||
        isSettingsOpen ||
        !isSongbookOwner
      ) {
        return;
      }

      if (event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }

      if (event.code === "ArrowLeft" && !event.shiftKey) {
        clearPlainArrowLeftSongNavTimers();
      } else if (event.code === "ArrowRight" && !event.shiftKey) {
        clearPlainArrowRightSongNavTimers();
      }
    },
    [
      addSongModalOutlet,
      isJumpSearchOpen,
      isSettingsOpen,
      isSongbookOwner,
    ]
  );

  useEffect(() => {
    document.addEventListener("keydown", handleKeyPress);
    document.addEventListener("keyup", handleKeyUp);

    return () => {
      document.removeEventListener("keydown", handleKeyPress);
      document.removeEventListener("keyup", handleKeyUp);
    };
  }, [handleKeyPress, handleKeyUp]);

  // Clear hold/repeat timers only on unmount. Do not clear them in the effect above:
  // handleKeyPress changes every render (e.g. songbook poll), and clearing here was
  // cancelling the 3s timeout before it could fire.
  useEffect(() => {
    return () => {
      clearPlainArrowLeftSongNavTimers();
      clearPlainArrowRightSongNavTimers();
    };
  }, []);

  const navigate = useNavigate();

  const handleQRClick = () => {
    navigate(`add-song`);
  };

  return (
    <>
      {isJumpSearchOpen && (
        <JumpSearch
          isOpen={isJumpSearchOpen}
          onClose={onClose}
          asyncSongbook={asyncSongbook}
        />
      )}
      <Menu strategy="fixed">
        <MenuButton
          as={IconButton}
          aria-label="Options"
          icon={<HamburgerIcon />}
          variant="outline"
        />
        <MenuList maxH="calc(100vh - 7rem)" overflowY="auto">
          {isSongbookOwner && !isMobileDevice && (
            <Flex direction="column">
              <Flex justifyContent="space-between" mx="1rem" my=".5rem">
                <Button
                  colorScheme="blue"
                  onClick={() => {
                    performSongNavAction("prev");
                  }}
                >
                  <Icon as={FaFastBackward} />
                </Button>
                <Button
                  colorScheme="blue"
                  onClick={timerControls.playPauseToggle}
                >
                  <Icon as={isLive ? FaPause : FaPlay} />
                </Button>
                <Button
                  colorScheme="blue"
                  onClick={() => {
                    performSongNavAction("next");
                  }}
                >
                  <Icon as={FaFastForward} />
                </Button>
              </Flex>
              <Flex justifyContent="space-between" mx="1rem" my=".5rem">
                <Button
                  colorScheme="gray"
                  aria-label="Restart current song timer"
                  onClick={() => {
                    setFirstColDispIndex(0);
                    timerControls.refresh();
                  }}
                >
                  <Icon as={FaUndoAlt} />
                </Button>
                <Button
                  colorScheme="gray"
                  onClick={() => performSongNavAction("delete")}
                  isDisabled={isPreviewing}
                >
                  <Icon as={FaTrash} />
                </Button>
                <Button
                  colorScheme="gray"
                  onClick={() => {
                    if (!document.fullscreenElement) {
                      document.body.requestFullscreen();
                    } else {
                      document.exitFullscreen();
                    }
                  }}
                >
                  <Icon as={FaExpandAlt} />
                </Button>
              </Flex>
            </Flex>
          )}
          {timeDisplay && (
            <MenuOptionGroup
              title="Show during playback"
              type="checkbox"
              value={timeDisplay.visible}
              onChange={timeDisplay.update}
            >
              {Object.entries(timeLabels).map(([value, label]) => (
                <MenuItemOption
                  key={value}
                  value={value}
                  closeOnSelect={false}
                  onKeyDown={(event) => {
                    if (event.code === "Space") event.stopPropagation();
                  }}
                >
                  {label}
                </MenuItemOption>
              ))}
            </MenuOptionGroup>
          )}
          <RouterLink to="../live/">
            <MenuItem icon={<Icon as={FaHome} />}>Home</MenuItem>
          </RouterLink>
          {isSongbookOwner && (
            <>
              <MenuItem
                onClick={() => {
                  onSettingsOpen();
                }}
                cursor="pointer"
                icon={<Icon as={SettingsIcon} />}
              >
                Songbook Settings
              </MenuItem>
              <CreateEditSongbook
                isOpen={isSettingsOpen}
                onClose={onSettingsClose}
                asyncSongbook={asyncSongbook}
                is_noodle_mode={
                  asyncSongbook.result?.data.is_noodle_mode || false
                }
              />
            </>
          )}
          <MenuItem
            onClick={() => {
              onProfileOpen();
            }}
            cursor="pointer"
            icon={<BiSliderAlt />}
          >
            User Preferences
          </MenuItem>
          <SettingModal
            asyncUser={asyncUser}
            isOpen={isProfileOpen}
            onClose={onProfileClose}
          />
          {asyncSongbook?.result?.data?.is_songbook_owner && (
            <RouterLink to="preview">
              <MenuItem icon={<Icon as={FaEye} />}>Preview Mode</MenuItem>
            </RouterLink>
          )}
          {isStaff && currentSongId && (
            <MenuItem
              as="a"
              href={`/admin/api/song/${currentSongId}/change/`}
              target="_blank"
              rel="noopener noreferrer"
              icon={<Icon as={FaEdit} />}
            >
              Edit Song
            </MenuItem>
          )}
          <MenuItem
            color={"red.600"}
            icon={<Icon as={FaExclamationTriangle} />}
            onClick={onAlertOpen}
            isDisabled={isPreviewing}
          >
            Flag Song
          </MenuItem>
          <AlertDialog
            isOpen={isAlertOpen}
            leastDestructiveRef={cancelRef}
            onClose={onClose}
          >
            <AlertDialogOverlay>
              <AlertDialogContent>
                <AlertDialogHeader fontSize="lg" fontWeight="bold">
                  Proceed to Flag Song?
                </AlertDialogHeader>

                <AlertDialogBody>
                  Flag this song if the tab is inaccurate or there is some other
                  reason to mark it for further review.
                </AlertDialogBody>

                <AlertDialogFooter>
                  <Button ref={cancelRef} onClick={onAlertClose}>
                    Cancel
                  </Button>
                  <Button colorScheme="yellow" onClick={handleFlagSong} ml={3}>
                    Flag Song
                  </Button>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialogOverlay>
          </AlertDialog>
          {isSongbookOwner && (
            <MenuItem
              icon={<Icon as={MdOutlineMenuOpen} boxSize={4} />}
              onClick={onOpen}
            >
              Jump To...
            </MenuItem>
          )}
          <MenuItem onClick={handleQRClick}>
            <Flex
              flexDirection="row"
              width="100%"
              justifyContent="center"
              alignItems="center"
              bgColor="white"
              border="8px solid white"
            >
              <QRCode size={150} value={addSongUrl} />
            </Flex>
          </MenuItem>
        </MenuList>
      </Menu>
    </>
  );
}
