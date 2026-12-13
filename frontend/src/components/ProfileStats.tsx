import {
  Box,
  Button,
  Heading,
  HStack,
  SimpleGrid,
  Spinner,
  Stack,
  Text,
} from "@chakra-ui/react";
import axios from "axios";
import { useAsync } from "react-async-hook";
import { isSongbookActive } from "../helpers/time";
import { getAllSongbooks } from "../services/songs";

const metrics = {
  sessions: "Sing-alongs",
  requests: "Requests",
  received: "Hearts received",
  record: "Most requests in one sing-along",
  requested_sessions: "Sessions with requests",
  minutes: "Minutes attended",
  books: "Songbooks created",
  best: "Most hearts on one request",
};
const charts = {
  top_requests: "Most requested",
  top_likes: "Songs you’ve hearted",
  crowd: "Your crowd favorites",
};
type Stats = Record<keyof typeof metrics, number> &
  Record<
    keyof typeof charts,
    { artist: string; title: string; count: number }[]
  > & {
    artist: string | null;
    first: string | null;
    favorites: { title: string; key: string; seconds: number }[];
  };
export default function ProfileStats() {
  const stats = useAsync(
    async () => (await axios.get<Stats>("/api/user_profiles/stats/")).data,
    []
  );
  const books = useAsync(getAllSongbooks, []);
  const data = stats.result;
  const past = books.result
    ?.filter((b) => !b.is_noodle_mode && !isSongbookActive(b))
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  return (
    <Stack spacing={5}>
      {stats.loading && <Spinner />}
      {stats.error && (
        <Text role="alert">
          Couldn’t load stats.{" "}
          <Button onClick={() => stats.execute()}>Retry</Button>
        </Text>
      )}
      {data && (
        <>
          <SimpleGrid columns={2} spacing={3}>
            {(Object.keys(metrics) as (keyof typeof metrics)[])
              .filter((key) => data[key] > 0)
              .map((key) => (
                <Box key={key} p={3} borderWidth="1px" rounded="lg">
                  <Heading size="lg">{data[key]}</Heading>
                  <Text fontSize="sm">{metrics[key]}</Text>
                </Box>
              ))}
          </SimpleGrid>
          {data.first && (
            <Text>
              <b>First request</b>
              <br />
              {data.first}
            </Text>
          )}
          {data.artist && (
            <Text>
              <b>Most requested artist</b>
              <br />
              {data.artist}
            </Text>
          )}
          {(Object.keys(charts) as (keyof typeof charts)[])
            .filter((key) => data[key].length)
            .map((key) => (
              <Stack key={key}>
                <Heading size="md">{charts[key]}</Heading>
                {data[key].map((song) => (
                  <HStack
                    key={song.artist + " · " + song.title}
                    justify="space-between"
                  >
                    <Box>
                      <Text fontWeight="medium">{song.title}</Text>
                      <Text fontSize="sm">{song.artist}</Text>
                    </Box>
                    <Text fontWeight="bold">{song.count}</Text>
                  </HStack>
                ))}
              </Stack>
            ))}
          {!!data.favorites.length && (
            <Stack>
              <Heading size="md">Most played songbooks</Heading>
              {data.favorites.map((b) => (
                <Button
                  as="a"
                  key={b.key}
                  href={"/live/" + b.key + "/"}
                  justifyContent="space-between"
                >
                  <Text isTruncated>{b.title}</Text>
                  <Text ml={2}>
                    {b.seconds < 60 ? "<1" : Math.floor(b.seconds / 60)} min
                  </Text>
                </Button>
              ))}
            </Stack>
          )}
          {(data.minutes > 0 || !!data.favorites.length) && (
            <Text fontSize="xs">
              Time counts while the song screen is visible, starting when
              activity tracking was added.
            </Text>
          )}
        </>
      )}
      {books.error && (
        <Button onClick={() => books.execute()}>Retry loading history</Button>
      )}
      {past && past.length > 0 && (
        <Stack>
          <Heading size="md">Past sing-alongs</Heading>
          {past.map((b) => (
            <Button
              as="a"
              key={b.session_key}
              href={"/live/" + b.session_key + "/"}
              justifyContent="space-between"
            >
              <Text isTruncated>{b.title}</Text>
              <Text fontSize="xs" ml={2}>
                {new Date(b.created_at).toLocaleDateString()}
              </Text>
            </Button>
          ))}
        </Stack>
      )}
      {data &&
        past &&
        !past.length &&
        !data.favorites.length &&
        !data.top_likes.length &&
        !data.sessions &&
        !data.requests &&
        !data.books && (
          <Text>
            Join a sing-along or create a songbook to start your history.
          </Text>
        )}
    </Stack>
  );
}
