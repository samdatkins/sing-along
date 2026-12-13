import {
  Tabs,
  TabList,
  Tab,
  TabPanels,
  TabPanel,
  Box,
  Flex,
  FormLabel,
  Modal,
  ModalBody,
  ModalCloseButton,
  ModalContent,
  ModalHeader,
  ModalOverlay,
  Switch,
  Text,
  useColorMode,
} from "@chakra-ui/react";
import ProfileEditor from "./ProfileEditor";
import ProfileStats from "./ProfileStats";
import { AxiosResponse } from "axios";
import { useEffect, useState } from "react";
import { UseAsyncReturn } from "react-async-hook";
import { User } from "../models";
import {
  getShowChordDiagrams,
  setShowChordDiagrams,
} from "../helpers/chordDiagramSettings";
import {
  setUserColumnsDisplay,
  toggleUserChordsDisplay,
} from "../services/songs";

interface SettingsModalProps {
  asyncUser: UseAsyncReturn<false | AxiosResponse<User, any>, never[]>;
  isOpen: boolean;
  onClose: () => void;
}

const SettingModal = ({ asyncUser, isOpen, onClose }: SettingsModalProps) => {
  const user = asyncUser.result && asyncUser.result.data;
  const joinedDate =
    user && user.date_joined
      ? new Date(user?.date_joined)
      : new Date(Date.now());

  useEffect(() => {
    user && setShowingChords(user.userprofile.is_showing_chords);
    user && setColumns(user.userprofile.columns_to_display);
  }, [user]);

  const { colorMode, toggleColorMode } = useColorMode();
  const [showingChords, setShowingChords] = useState<boolean>(false);
  const [columns, setColumns] = useState<number>(1);
  const [showChordDiagrams, setShowChordDiagramsState] =
    useState(getShowChordDiagrams);

  return user ? (
    <Modal isOpen={isOpen} onClose={onClose} scrollBehavior="inside">
      <ModalOverlay />
      <ModalContent>
        <ModalHeader textAlign="center">
          <Text>My profile</Text>
        </ModalHeader>
        <ModalCloseButton />
        <ModalBody>
          <Tabs isFitted isLazy colorScheme="blue">
            <TabList>
              <Tab>Profile</Tab>
              <Tab>Stats</Tab>
              <Tab>Settings</Tab>
            </TabList>
            <TabPanels>
              <TabPanel>
                <ProfileEditor user={user} reload={asyncUser.execute} />
              </TabPanel>
              <TabPanel>
                <ProfileStats />
              </TabPanel>
              <TabPanel>
                <Flex direction="column" alignItems="center">
                  <Text>{user?.email}</Text>
                  <Text mb="1rem">Joined on {joinedDate.toDateString()}</Text>
                  <Flex direction="column" alignItems="space-between">
                    <Flex
                      direction="row"
                      margin="1rem"
                      justifyContent="space-between"
                    >
                      <FormLabel htmlFor="show-chords" mb="0">
                        Chords on Mobile
                      </FormLabel>
                      <Switch
                        id="show-chords"
                        isChecked={showingChords}
                        onChange={async () => {
                          const newChords = !showingChords;
                          setShowingChords(newChords);
                          await toggleUserChordsDisplay(newChords);
                          asyncUser.execute();
                        }}
                      />
                    </Flex>
                    <Flex
                      direction="row"
                      margin="1rem"
                      justifyContent="space-between"
                    >
                      <FormLabel htmlFor="number-of-columns" mb="0">
                        Two Columns
                      </FormLabel>
                      <Switch
                        id="number-of-columns"
                        isChecked={columns > 1 && showingChords}
                        isDisabled={!showingChords}
                        onChange={async () => {
                          let newColumns: number;
                          if (columns > 1) {
                            newColumns = 1;
                          } else {
                            newColumns = 2;
                          }
                          setColumns(newColumns);
                          await setUserColumnsDisplay(newColumns);
                          asyncUser.execute();
                        }}
                      />
                    </Flex>
                    <Flex
                      direction="row"
                      margin="1rem"
                      justifyContent="space-between"
                    >
                      <FormLabel htmlFor="chord-diagrams" mb="0">
                        Chord Diagrams
                      </FormLabel>
                      <Switch
                        id="chord-diagrams"
                        isChecked={showChordDiagrams}
                        onChange={() => {
                          const newVal = !showChordDiagrams;
                          setShowChordDiagramsState(newVal);
                          setShowChordDiagrams(newVal);
                          window.dispatchEvent(new Event("storage"));
                        }}
                      />
                    </Flex>
                    <Flex
                      direction="row"
                      margin="1rem"
                      justifyContent="space-between"
                      mb="2rem"
                    >
                      <FormLabel htmlFor="night-mode" mb="0">
                        Night Mode
                      </FormLabel>
                      <Switch
                        id="night-mode"
                        isChecked={colorMode !== "light"}
                        onChange={() => {
                          toggleColorMode();
                        }}
                      />
                    </Flex>
                  </Flex>
                  <Box mb="1rem">
                    <a href="/logout/">Logout</a>
                  </Box>
                </Flex>
              </TabPanel>
            </TabPanels>
          </Tabs>
        </ModalBody>
      </ModalContent>
    </Modal>
  ) : (
    <></>
  );
};
export default SettingModal;
