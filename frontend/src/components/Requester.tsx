import { Avatar, Flex, Heading, Text } from "@chakra-ui/react";
import { useEffect, useState } from "react";
import { nameOf, photoOf } from "../helpers/identity";
import { PublicUser, Songbook } from "../models";

export function revealSeconds(book: Songbook | undefined, now: number) {
  if (
    !book?.last_advance_automatic ||
    !book.last_nav_action_taken_at ||
    !book.current_song_entry?.requester ||
    book.is_noodle_mode
  )
    return 0;
  const elapsed = now - Date.parse(book.last_nav_action_taken_at);
  return elapsed >= 0 && elapsed < 3000
    ? Math.ceil((3000 - elapsed) / 1000)
    : 0;
}

export function useReveal(book?: Songbook) {
  const [, tick] = useState(0);
  const seconds = revealSeconds(book, Date.now());
  useEffect(() => {
    if (!seconds) return;
    const interval = setInterval(() => tick((value) => value + 1), 100);
    return () => clearInterval(interval);
  }, [seconds]);
  return seconds;
}

export function Requester({
  user,
  seconds = 0,
}: {
  user: PublicUser;
  seconds?: number;
}) {
  return (
    <Flex
      align="center"
      justify="center"
      direction={seconds ? "column" : "row"}
      gap={seconds ? 4 : 2}
      textAlign="center"
    >
      <Avatar
        size={seconds ? "2xl" : "xs"}
        name={nameOf(user)}
        src={photoOf(user)}
        referrerPolicy="no-referrer"
      />
      <Text fontSize={seconds ? ["2xl", "4xl"] : "sm"} overflowWrap="anywhere">
        Requested by <b>{nameOf(user)}</b>
      </Text>
      {seconds > 0 && <Heading size="4xl">{seconds}</Heading>}
    </Flex>
  );
}
