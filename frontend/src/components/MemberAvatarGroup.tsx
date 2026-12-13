import { nameOf, photoOf } from "../helpers/identity";
import { Avatar, AvatarGroup, Flex, useColorModeValue } from "@chakra-ui/react";
import { Member } from "../models";

interface MemberAvatarGroupProps {
  membersList: Member[];
}

const MemberAvatarGroup = ({ membersList }: MemberAvatarGroupProps) => {
  const avatarBackgroundStyle = {
    color: useColorModeValue("white", "black"),
    bg: useColorModeValue("teal.500", "cyan.300"),
  };
  return (
    <Flex>
      <AvatarGroup max={6}>
        {membersList?.length &&
          membersList.map((member) => {
            return (
              <Avatar
                {...avatarBackgroundStyle}
                name={nameOf(member.user)}
                referrerPolicy="no-referrer"
                src={photoOf(member.user)}
                key={member.user.id}
              />
            );
          })}
      </AvatarGroup>
    </Flex>
  );
};
export default MemberAvatarGroup;
