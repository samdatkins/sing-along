import {
  Box,
  Button,
  Card,
  Container,
  SimpleGrid,
  Heading,
  HStack,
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
  MdLibraryMusic,
  MdPerson,
  MdAdd,
  MdFavorite,
} from "react-icons/md";
import { useNavigate } from "react-router-dom";
import { User } from "../models";
import AvatarProfileLink from "./AvatarProfileLink";
import { isSongbookActive } from "../helpers/time";
import { getAllSongbooks } from "../services/songs";
import CreateEditSongbook from "./CreateEditSongbook";
import SettingsModal from "./SettingsModal";
import ViewAllSongbooks from "./ViewAllSongbooks";
import WishlistForm from "./WishlistForm";

interface WelcomePageProps {
  asyncUser: UseAsyncReturn<false | AxiosResponse<User, any>, never[]>;
}

export default function WelcomePage({ asyncUser }: WelcomePageProps) {
  const [code, setCode] = useState("");
  const [browse, setBrowse] = useState(false);
  const profile = useDisclosure();
  const create = useDisclosure();
  const { colorMode, toggleColorMode } = useColorMode();
  const user = asyncUser.result && asyncUser.result.data;
  const books = useAsync(getAllSongbooks, []);
  const active = books.result?.filter(
    (b) => !b.is_noodle_mode && isSongbookActive(b)
  );
  const navigate = useNavigate();
  const actions = [
    {
      label: browse ? "Wishlist" : "Songbooks",
      icon: browse ? MdFavorite : MdLibraryMusic,
      open: () => setBrowse(!browse),
    },
    { label: "Create", icon: MdAdd, open: create.onOpen },
    {
      label: "Profile & stats",
      icon: MdPerson,
      open: profile.onOpen,
      disabled: !user,
    },
  ];

  return (
    <Container maxW="3xl" pb={10}>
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
      <Stack maxW="600px" mx="auto" spacing={5}>
        <Heading size="lg" overflowWrap="anywhere">
          Welcome
          {user && (user.display_name || user.first_name)
            ? ", " + (user.display_name || user.first_name)
            : ""}
          !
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
          borderColor={colorMode === "light" ? "gray.200" : "whiteAlpha.300"}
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
        <SimpleGrid columns={3} spacing={2}>
          {actions.map(({ label, icon: Icon, open, disabled }) => (
            <Button
              key={label}
              flexDirection="column"
              gap={1}
              height="auto"
              py={3}
              px={1}
              fontSize={["xs", "sm"]}
              whiteSpace="normal"
              onClick={open}
              isDisabled={disabled}
            >
              <Icon size={21} />
              {label}
            </Button>
          ))}
        </SimpleGrid>
        {books.error && (
          <Text role="alert">
            Couldn’t load songbooks.{" "}
            <Button onClick={() => books.execute()}>Retry</Button>
          </Text>
        )}
        {!browse && (
          <Box>
            <WishlistForm />
          </Box>
        )}
      </Stack>
      {browse && (
        <Box mt={5}>
          <ViewAllSongbooks
            songbooks={books.result?.filter((b) => b.is_noodle_mode)}
          />
        </Box>
      )}
      <CreateEditSongbook
        isOpen={create.isOpen}
        onClose={create.onClose}
        asyncSongbook={null}
        is_noodle_mode={true}
      />
      <SettingsModal
        asyncUser={asyncUser}
        isOpen={profile.isOpen}
        onClose={() => {
          profile.onClose();
          books.execute();
        }}
      />
    </Container>
  );
}
