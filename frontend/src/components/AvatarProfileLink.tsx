import { nameOf, photoOf } from "../helpers/identity";
import { Avatar, SkeletonCircle, useColorModeValue } from "@chakra-ui/react";
import { AxiosResponse } from "axios";
import { UseAsyncReturn } from "react-async-hook";
import { User } from "../models";

interface UserProfileProps {
  onOpen: () => void;
  asyncUser: UseAsyncReturn<false | AxiosResponse<User, any>, never[]>;
}

export default function AvatarProfileLink({
  asyncUser,
  onOpen,
}: UserProfileProps) {
  const user = asyncUser.result && asyncUser.result.data;
  const avatarBackgroundStyle = {
    color: useColorModeValue("white", "black"),
    bg: useColorModeValue("teal.500", "cyan.300"),
  };
  return user ? (
    <Avatar
      as="button"
      aria-label="My profile"
      onClick={onOpen}
      size="sm"
      referrerPolicy="no-referrer"
      {...avatarBackgroundStyle}
      name={nameOf(user)}
      src={photoOf(user)}
    />
  ) : (
    <SkeletonCircle size="32px" />
  );
}
