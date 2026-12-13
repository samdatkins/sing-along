import { Flex, Text, useColorModeValue } from "@chakra-ui/react";
import { keyframes } from "@emotion/react";

interface FullScreenPromptProps {
  animate: boolean;
  preparation?: boolean;
  text: string;
}

export default function FullScreenPrompt({
  animate,
  preparation = false,
  text,
}: FullScreenPromptProps) {
  const animationKeyframes = keyframes`
  from { transform: scale(3) }
  to { transform: scale(1) rotate(360deg) }
`;

  return (
    <Flex
      position="absolute"
      top={preparation ? ["8rem", "8rem", "7rem"] : ["10rem", "10rem", "7rem"]}
      left="0"
      right="0"
      direction="column"
      align="center"
      pointerEvents="none"
      opacity={preparation ? 1 : 0.6}
      px={3}
    >
      <Text
        textAlign="center"
        animation={animate ? `${animationKeyframes} 1.6s ease-in` : ""}
        fontSize={
          !preparation
            ? `min(24rem, 40vh, ${125 / Math.max(5, text.length)}vw)`
            : "24rem"
        }
        fontWeight="extrabold"
        color={useColorModeValue("blackAlpha.500", "whiteAlpha.500")}
        lineHeight="100%"
      >
        {text}
      </Text>
    </Flex>
  );
}
