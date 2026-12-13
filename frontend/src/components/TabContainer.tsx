import { Box, SkeletonText } from "@chakra-ui/react";
import { AxiosResponse } from "axios";
import { UseAsyncReturn } from "react-async-hook";
import { ApplicationState, Songbook, User } from "../models";

import type { Countdown } from "../hooks/useRequesterCountdown";
import { Requester } from "./Requester";
import ActionPrompt from "./ActionPrompt";
import TabDisplay, { useBumpAnimation } from "./TabDisplay";

interface TabsProps {
  countdown?: Countdown;
  asyncSongbook: UseAsyncReturn<AxiosResponse<Songbook, any>, never[]>;
  applicationState: ApplicationState;
  firstColDispIndex: number;
  asyncUser: UseAsyncReturn<false | AxiosResponse<User, any>, never[]>;
  fontScale: number;
  columnsOnScreen: number;
  isPreviewing?: boolean;
  bumpDirection?: "left" | "right" | null;
  bumpKey?: number;
  clearBump?: () => void;
}

function TabContainer({
  countdown,
  asyncSongbook,
  applicationState,
  firstColDispIndex,
  columnsOnScreen,
  asyncUser,
  fontScale,
  isPreviewing = false,
  bumpDirection,
  bumpKey,
  clearBump,
}: TabsProps) {
  const tab = asyncSongbook.result?.data?.current_song_entry?.song?.content;
  const showSkeleton = !asyncSongbook?.result || isPreviewing;
  const bumpRef = useBumpAnimation(bumpDirection, bumpKey, clearBump);

  return (
    <>
      {(applicationState === ApplicationState.ActionPrompt || countdown) && (
        <ActionPrompt
          text={asyncSongbook.result?.data.action_verb || "DANCE"}
          animate={applicationState === ApplicationState.ActionPrompt}
        />
      )}
      {applicationState === ApplicationState.PrepForSong && (
        <ActionPrompt text="¡GET READY!" animate={false} preparation />
      )}
      <Box
        ref={bumpRef}
        position="relative"
        p="1rem 1rem 0 1rem"
        width="100%"
        height="100%"
        overflow={countdown ? "auto" : "hidden"}
      >
        <SkeletonText noOfLines={80} isLoaded={!showSkeleton} spacing="4" />
        {!isPreviewing && (
          <TabDisplay
            tab={tab}
            firstColDispIndex={firstColDispIndex}
            columnsOnScreen={columnsOnScreen}
            asyncUser={asyncUser}
            fontScale={fontScale}
            defaultTranspose={
              asyncSongbook?.result?.data?.current_song_entry?.song?.transpose
            }
          />
        )}
      </Box>
      {countdown && <Requester user={countdown.requester} featured />}
    </>
  );
}

export default TabContainer;
