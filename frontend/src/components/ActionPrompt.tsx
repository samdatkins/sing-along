import { Flex, Text, useColorModeValue } from "@chakra-ui/react";
import { keyframes } from "@emotion/react";

import { Requester } from "./Requester";
import type { Countdown } from "../hooks/useRequesterCountdown";

interface FullScreenPromptProps {
  countdown?: Countdown;
  animate: boolean;
  text: string;
}

export default function FullScreenPrompt({
  countdown,
  animate,
  text,
}: FullScreenPromptProps) {
  const animationKeyframes = keyframes`
  from { transform: scale(3) }
  to { transform: scale(1) rotate(360deg) }
`;

  return (
    <Flex
      position="absolute"
      top={["8rem", "8rem", "7rem"]}
      left="0"
      right="0"
      direction="column"
      align="center"
      pointerEvents="none"
      zIndex={1}
      gap={4}
      px={3}
    >
      <Text
        textAlign="center"
        animation={animate ? `${animationKeyframes} 1.6s ease-in` : ""}
        fontSize={
          animate || countdown
            ? `min(24rem, 40vh, ${125 / Math.max(5, text.length)}vw)`
            : "24rem"
        }
        fontWeight="extrabold"
        color={useColorModeValue("blackAlpha.500", "whiteAlpha.500")}
        lineHeight="100%"
      >
        {text}
      </Text>
      {countdown && (
        <Requester user={countdown.requester} seconds={countdown.seconds} />
      )}
    </Flex>
  );
}
