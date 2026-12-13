import {
  Button,
  Card,
  chakra,
  Container,
  Divider,
  Heading,
  HStack,
  Icon,
  IconButton,
  Input,
  Stack,
  Text,
  useColorMode,
  useDisclosure,
} from "@chakra-ui/react";
import { AxiosResponse } from "axios";
import { useState } from "react";
import { useAsync, UseAsyncReturn } from "react-async-hook";
import {
  MdDarkMode,
  MdLightMode,
  MdArrowBack,
  MdAdd,
  MdEdit,
} from "react-icons/md";
import { Link, useNavigate } from "react-router-dom";
import { User } from "../models";
import AvatarProfileLink from "./AvatarProfileLink";
import { isSongbookActive } from "../helpers/time";
import { getAllSongbooks } from "../services/songs";
import CreateEditSongbook from "./CreateEditSongbook";
import SettingsModal from "./SettingsModal";
import ViewAllSongbooks, { RecentSongbooks } from "./ViewAllSongbooks";
import WishlistForm from "./WishlistForm";

interface WelcomePageProps {
  library?: boolean;
  asyncUser: UseAsyncReturn<false | AxiosResponse<User, any>, never[]>;
}

export default function WelcomePage({
  asyncUser,
  library = false,
}: WelcomePageProps) {
  const [code, setCode] = useState("");

  const profile = useDisclosure();
  const create = useDisclosure();
  const { colorMode, toggleColorMode } = useColorMode();
  const user = asyncUser.result && asyncUser.result.data;
  const greetingName = user && (user.display_name || user.first_name);
  const books = useAsync(getAllSongbooks, []);
  const active = books.result?.filter(
    (b) => !b.is_noodle_mode && isSongbookActive(b)
  );
  const navigate = useNavigate();
  const songbooks = books.result
    ?.filter((book) => book.is_noodle_mode)
    .sort(
      (a, b) =>
        Date.parse(b.last_used_at ?? b.created_at) -
        Date.parse(a.last_used_at ?? a.created_at)
    );

  return (
    <Container maxW={library ? "container.lg" : "3xl"} pb={10}>
      <HStack py={5} justify="space-between">
        <Heading
          fontFamily="Ubuntu Mono, monospace"
          size="md"
          color={colorMode === "light" ? "blue.600" : "blue.200"}
        >
          livepowerhour.com
        </Heading>
        <HStack>
          <IconButton
            aria-label="Toggle dark mode"
            variant="ghost"
            onClick={toggleColorMode}
            icon={colorMode === "light" ? <MdDarkMode /> : <MdLightMode />}
          />
          <AvatarProfileLink asyncUser={asyncUser} onOpen={profile.onOpen} />
        </HStack>
      </HStack>
      <Stack maxW={library ? "100%" : "600px"} mx="auto" spacing={5}>
        {library ? (
          <Button
            as={Link}
            to="/live/"
            alignSelf="start"
            variant="link"
            colorScheme="blue"
            leftIcon={<MdArrowBack />}
          >
            Home
          </Button>
        ) : (
          <>
            <Heading size="lg">
              Welcome
              {greetingName && (
                <>
                  {", "}
                  <chakra.button
                    type="button"
                    aria-label={`Edit profile for ${greetingName}`}
                    aria-haspopup="dialog"
                    onClick={profile.onOpen}
                    color={colorMode === "light" ? "blue.600" : "blue.200"}
                    display="inline-flex"
                    alignItems="center"
                    gap="0.25em"
                    maxW="100%"
                    overflowWrap="anywhere"
                    textAlign="left"
                    rounded="sm"
                    _hover={{ textDecoration: "underline" }}
                    _focusVisible={{ boxShadow: "outline" }}
                  >
                    <span>{greetingName}</span>
                    <Icon
                      as={MdEdit}
                      aria-hidden
                      boxSize="0.6em"
                      flexShrink={0}
                      opacity={0.7}
                    />
                  </chakra.button>
                </>
              )}
            </Heading>
            {active?.map((book) => (
              <Button
                key={book.session_key}
                colorScheme="yellow"
                whiteSpace="normal"
                height="auto"
                py={4}
                onClick={() => navigate("/live/" + book.session_key + "/")}
              >
                Join {book.title} · Live now
              </Button>
            ))}
            <Card
              p={5}
              borderWidth="1px"
              borderColor={
                colorMode === "light" ? "gray.200" : "whiteAlpha.300"
              }
              shadow="sm"
            >
              <Heading as="label" htmlFor="join" size="md" mb={3}>
                Join a sing-along
              </Heading>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (code.length === 4) navigate("/live/" + code + "/");
                }}
              >
                <HStack>
                  <Input
                    id="join"
                    placeholder="4-letter code"
                    autoComplete="off"
                    value={code}
                    onChange={(e) =>
                      setCode(
                        e.target.value
                          .toUpperCase()
                          .replace(/[^A-Z]/g, "")
                          .slice(0, 4)
                      )
                    }
                  />
                  <Button
                    type="submit"
                    px={7}
                    colorScheme="blue"
                    isDisabled={code.length !== 4}
                  >
                    Join
                  </Button>
                </HStack>
              </form>
            </Card>
            <WishlistForm />
            <Divider />
          </>
        )}
        <Stack spacing={3}>
          <HStack justify="space-between">
            <Heading size={library ? "lg" : "md"}>My songbooks</Heading>
            {!library && (
              <Button
                size="sm"
                colorScheme="blue"
                variant="ghost"
                leftIcon={<MdAdd />}
                onClick={create.onOpen}
              >
                New
              </Button>
            )}
          </HStack>
          {books.error ? (
            <Text role="alert">
              Couldn’t load songbooks.{" "}
              <Button onClick={() => books.execute()}>Retry</Button>
            </Text>
          ) : library ? (
            <ViewAllSongbooks
              songbooks={books.result}
              currentUser={user || undefined}
              onOpen={create.onOpen}
            />
          ) : (
            <RecentSongbooks songbooks={songbooks} />
          )}
        </Stack>
      </Stack>
      <CreateEditSongbook
        isOpen={create.isOpen}
        onClose={create.onClose}
        asyncSongbook={null}
        is_noodle_mode={true}
      />
      <SettingsModal
        asyncUser={asyncUser}
        isOpen={profile.isOpen}
        onClose={profile.onClose}
      />
    </Container>
  );
}
