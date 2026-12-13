import { Avatar, Flex, Text, useColorModeValue } from "@chakra-ui/react";
import { nameOf, photoOf } from "../helpers/identity";
import { PublicUser } from "../models";

export function Requester({
  user,
  seconds = 0,
}: {
  user: PublicUser;
  seconds?: number;
}) {
  const background = useColorModeValue("white", "gray.800");
  return (
    <Flex
      align="center"
      justify="center"
      bg={seconds ? background : undefined}
      maxW="100%"
      borderRadius="xl"
      px={seconds ? 5 : 0}
      py={seconds ? 3 : 0}
      gap={seconds ? 4 : 2}
      textAlign="center"
    >
      <Avatar
        size={seconds ? ["md", "md", "xl"] : "xs"}
        name={nameOf(user)}
        src={photoOf(user)}
        referrerPolicy="no-referrer"
      />
      <Text
        fontSize={seconds ? ["lg", "lg", "3xl"] : "sm"}
        overflowWrap="anywhere"
      >
        Requested by <b>{nameOf(user)}</b>
      </Text>
      {seconds > 0 && (
        <Text fontSize={["2xl", "2xl", "5xl"]} fontWeight="bold">
          {seconds}
        </Text>
      )}
    </Flex>
  );
}
