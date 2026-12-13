import { Avatar, Flex, Text, useColorModeValue } from "@chakra-ui/react";
import { nameOf, photoOf } from "../helpers/identity";
import { PublicUser } from "../models";

export function Requester({
  user,
  featured = false,
}: {
  user: PublicUser;
  featured?: boolean;
}) {
  const background = useColorModeValue("white", "gray.800");
  return (
    <Flex
      align="center"
      justify="center"
      bg={featured ? background : undefined}
      maxW="100%"
      flexShrink={0}
      borderRadius="xl"
      px={featured ? [8, 8, 5] : 0}
      py={featured ? 3 : 0}
      gap={featured ? 4 : 2}
      textAlign="center"
    >
      <Avatar
        size={featured ? ["md", "md", "xl"] : "xs"}
        name={nameOf(user)}
        src={photoOf(user)}
        referrerPolicy="no-referrer"
      />
      <Text
        fontSize={featured ? ["lg", "lg", "3xl"] : "sm"}
        overflowWrap="anywhere"
      >
        {featured ? "Next song requested by" : "Requested by"}{" "}
        <b>{nameOf(user)}</b>
      </Text>
    </Flex>
  );
}
