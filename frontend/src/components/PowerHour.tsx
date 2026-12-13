import {
  Box,
  Button,
  Collapse,
  Flex,
  SlideFade,
  Text,
  useColorModeValue,
  useDisclosure,
  useToast,
} from "@chakra-ui/react";
import { ChevronDownIcon, ChevronUpIcon } from "@chakra-ui/icons";
import { useEffect, useRef, useState } from "react";
import { Songbook } from "../models";
import type { Clock } from "../hooks/usePlayback";

function duration(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return [Math.floor(seconds / 60), seconds % 60]
    .map((part) => String(part).padStart(2, "0"))
    .join(":");
}

export function SessionTime({ clock }: { clock: Clock | null }) {
  const [now, setNow] = useState(Date.now);
  const accent = useColorModeValue("teal.700", "teal.200");
  const warning = useColorModeValue("orange.700", "orange.200");
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  return (
    <Box
      textAlign="center"
      whiteSpace="nowrap"
      sx={{ fontVariantNumeric: "tabular-nums" }}
    >
      <Text fontWeight="bold">
        {new Date(now).toLocaleTimeString([], {
          hour: "numeric",
          minute: "2-digit",
        })}
      </Text>
      {clock && (
        <Text fontSize="sm" fontWeight="semibold" color={accent}>
          Runtime {duration((clock.pausedAt ?? now) - clock.startedAt)}
        </Text>
      )}
      {clock && clock.pausedAt !== null && (
        <Text color={warning} fontWeight="bold">
          Paused for {duration(now - clock.pausedAt)}
        </Text>
      )}
    </Box>
  );
}

export function QueueUpdates({
  book,
  running,
  children,
}: {
  book: Songbook;
  running: boolean;
  children: React.ReactNode;
}) {
  const toast = useToast();
  const lastId = useRef<number>();
  useEffect(() => {
    // IDs increase on insertion. Reordering, deletion and repeat syncs are silent.
    const previous = lastId.current;
    for (const entry of book.song_catalog) {
      lastId.current = Math.max(lastId.current ?? 0, entry.id);
      if (previous === undefined || entry.id <= previous) continue;
      const member = book.membership_set.find(
        (m) => m.user.id === entry.requested_by_id
      );
      toast({
        title: (member?.user.first_name || "Someone") + " just added a song!",
        description: entry.title + " • " + entry.artist,
        position: "bottom-right",
        status: "success",
        duration: 4500,
      });
    }
    lastId.current ??= 0;
  }, [book, toast]);

  const slots =
    book.max_active_songs == null
      ? 0
      : book.max_active_songs - book.total_songs;
  const [visible, setVisible] = useState(false);
  const enabled = running && slots > 0;
  useEffect(() => {
    if (!enabled) return;
    let hide: ReturnType<typeof setTimeout>;
    const show = () => {
      setVisible(true);
      hide = setTimeout(() => setVisible(false), 7000);
    };
    const first = setTimeout(show, 10000);
    const interval = setInterval(show, 120000);
    return () => {
      clearTimeout(first);
      clearInterval(interval);
      clearTimeout(hide);
      setVisible(false);
    };
  }, [enabled]);

  if (!enabled || !visible) return <>{children}</>;
  return (
    <SlideFade in>
      <Text
        role="status"
        bg="teal.700"
        color="white"
        px="4"
        rounded="full"
        fontWeight="bold"
      >
        {slots} song {slots === 1 ? "slot left" : "slots left"} • Join with{" "}
        {book.session_key}
      </Text>
    </SlideFade>
  );
}

export function MyStats({ book }: { book: Songbook }) {
  const { isOpen, onToggle } = useDisclosure();
  const mine = book.song_catalog.filter((entry) => entry.is_mine);
  const queued = mine.filter(
    (entry) => entry.position > book.current_song_position
  );
  const share = book.total_songs
    ? Math.round((100 * mine.length) / book.total_songs)
    : 0;
  const background = useColorModeValue("teal.50", "whiteAlpha.100");
  return (
    <Box mx="auto" w="full" maxW="md" textAlign="center">
      <Button
        size="sm"
        variant="ghost"
        colorScheme="teal"
        onClick={onToggle}
        aria-expanded={isOpen}
        rightIcon={isOpen ? <ChevronUpIcon /> : <ChevronDownIcon />}
      >
        My stats
      </Button>
      <Collapse in={isOpen}>
        <Flex bg={background} rounded="lg" py="3" justify="space-evenly">
          {[
            [mine.length, "Songs added"],
            [share + "%", "Of all songs"],
            [queued.length, "Upcoming"],
          ].map(([value, label]) => (
            <Box key={label}>
              <Text fontSize="2xl" fontWeight="bold">
                {value}
              </Text>
              <Text fontSize="sm">{label}</Text>
            </Box>
          ))}
        </Flex>
      </Collapse>
    </Box>
  );
}
