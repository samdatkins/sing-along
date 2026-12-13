import {
  Avatar,
  Flex,
  IconButton,
  Text,
  Tooltip,
  useColorModeValue,
  useDisclosure,
  useOutsideClick,
} from "@chakra-ui/react";
import { useRef } from "react";
import { nameOf, photoOf } from "../helpers/identity";
import { PublicUser } from "../models";

export function RequesterAvatar({ user }: { user: PublicUser }) {
  const label = `Requested by ${nameOf(user)}`;
  const trigger = useRef<HTMLButtonElement>(null);
  const { isOpen, onOpen, onClose } = useDisclosure();
  useOutsideClick({ ref: trigger, handler: onClose, enabled: isOpen });

  return (
    <Tooltip label={label} hasArrow placement="bottom" isOpen={isOpen}>
      <IconButton
        ref={trigger}
        aria-label={label}
        onFocus={onOpen}
        onBlur={onClose}
        onClick={onOpen}
        onPointerEnter={(event) => {
          if (event.pointerType !== "touch") onOpen();
        }}
        onPointerLeave={(event) => {
          // A tap sends pointerleave as soon as the finger lifts.
          if (event.pointerType !== "touch") onClose();
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") onClose();
        }}
        variant="unstyled"
        size="sm"
        borderRadius="full"
        flexShrink={0}
        icon={
          <Avatar
            size="sm"
            name={nameOf(user)}
            src={photoOf(user)}
            referrerPolicy="no-referrer"
          />
        }
      />
    </Tooltip>
  );
}

export function NextRequester({ user }: { user: PublicUser }) {
  return (
    <Flex
      align="center"
      justify="center"
      bg={useColorModeValue("white", "gray.800")}
      maxW="100%"
      flexShrink={0}
      borderRadius="xl"
      px={[8, 8, 5]}
      py={3}
      gap={4}
      textAlign="center"
    >
      <Avatar
        size={["md", "md", "xl"]}
        name={nameOf(user)}
        src={photoOf(user)}
        referrerPolicy="no-referrer"
      />
      <Text fontSize={["lg", "lg", "3xl"]} overflowWrap="anywhere">
        Next song requested by <b>{nameOf(user)}</b>
      </Text>
    </Flex>
  );
}
