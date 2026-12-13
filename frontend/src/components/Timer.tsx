import type { Clock } from "../hooks/usePlayback";
import { Text, useColorModeValue } from "@chakra-ui/react";
import { keyframes } from "@emotion/react";
import { useEffect, useState } from "react";

const animationKeyframes = keyframes`
0% { transform: scale(1); }
25% { transform: scale(1.5) }
50% { transform: scale(1); }
`;

export default function Timer({ clock }: { clock: Clock }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    setNow(Date.now());
    if (clock.deadline === null) return;
    const interval = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(interval);
  }, [clock]);

  const isLive = clock.deadline !== null;
  const remainingSeconds = Math.ceil(
    (clock.deadline === null
      ? clock.remaining
      : Math.max(0, clock.deadline - now)) / 1000
  );
  const defaultStyle = {};

  const pausedStyle = {
    color: useColorModeValue("blackAlpha.500", "whiteAlpha.500"),
  };

  const alertStyle = {
    color: "tomato",
    // time is calibrated to emulate the hearbeat effect
    animation: `${animationKeyframes} 1s ease-in-out infinite`,
    fontWeight: "extrabold",
  };
  const fontStyles = !isLive
    ? pausedStyle
    : remainingSeconds <= 5
    ? alertStyle
    : defaultStyle;

  return (
    <Text fontSize="3em" {...fontStyles}>
      {remainingSeconds || ""}
    </Text>
  );
}
