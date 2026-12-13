import {
  Avatar,
  Button,
  FormLabel,
  HStack,
  Input,
  Stack,
  Text,
  useToast,
} from "@chakra-ui/react";
import axios from "axios";
import { useEffect, useRef, useState } from "react";
import { nameOf, photoOf } from "../helpers/identity";
import { User } from "../models";

export default function ProfileEditor({
  user,
  reload,
}: {
  user: User;
  reload: () => Promise<unknown>;
}) {
  const [name, setName] = useState(user.display_name || "");
  const [image, setImage] = useState<HTMLImageElement>();
  const [remove, setRemove] = useState(false);
  const [busy, setBusy] = useState(false);
  const [crop, setCrop] = useState({ zoom: 1, x: 0.5, y: 0.5 });
  const canvas = useRef<HTMLCanvasElement>(null);
  const toast = useToast();
  const [error, setError] = useState("");
  const [file, setFile] = useState<File>();

  useEffect(() => {
    setImage(undefined);
    if (!file) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      setCrop({ zoom: 1, x: 0.5, y: 0.5 });
      setImage(img);
      setRemove(false);
    };
    img.onerror = () =>
      setError("Couldn’t open that image. Choose a JPEG, PNG or WebP.");
    img.src = url;
    return () => {
      img.onload = img.onerror = null;
      URL.revokeObjectURL(url);
    };
  }, [file]);

  useEffect(() => {
    if (!image) return;
    const { width, height } = image;
    const size = Math.min(width, height) / crop.zoom;
    canvas.current
      ?.getContext("2d")
      ?.drawImage(
        image,
        (width - size) * crop.x,
        (height - size) * crop.y,
        size,
        size,
        0,
        0,
        256,
        256
      );
  }, [image, crop]);

  async function save() {
    setBusy(true);
    setError("");
    try {
      const data = new FormData();
      data.append("display_name", name.trim());
      if (remove) data.append("remove_photo", "true");
      if (image && canvas.current) {
        const thumb = await new Promise<Blob | null>((resolve) =>
          canvas.current!.toBlob(resolve, "image/png")
        );
        if (!thumb) throw new Error();
        data.append("photo", thumb, "crop.png");
      }
      await axios.patch("/api/user_profiles/", data);
      await reload();
      setName(name.trim());
      setFile(undefined);
      setRemove(false);
      toast({ title: "Profile saved", status: "success" });
    } catch {
      setError("Couldn’t save your profile. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Stack spacing={3} align="center">
      {image ? (
        <>
          <canvas
            ref={canvas}
            width={256}
            height={256}
            style={{ width: 144, height: 144, borderRadius: "50%" }}
            aria-label="Photo preview"
          />
          {(["zoom", "x", "y"] as const).map((key) => (
            <HStack key={key}>
              <FormLabel m={0} width="6rem" htmlFor={key}>
                {{ zoom: "Zoom", x: "Horizontal", y: "Vertical" }[key]}
              </FormLabel>
              <input
                id={key}
                type="range"
                min={key === "zoom" ? 1 : 0}
                max={key === "zoom" ? 4 : 1}
                step=".01"
                value={crop[key]}
                onChange={(e) => setCrop({ ...crop, [key]: +e.target.value })}
              />
            </HStack>
          ))}
        </>
      ) : (
        <Avatar
          size="xl"
          name={nameOf(user)}
          src={remove ? user.social_auth?.[0]?.picture : photoOf(user)}
          referrerPolicy="no-referrer"
        />
      )}
      <HStack>
        <Button
          as="label"
          cursor="pointer"
          size="sm"
          _focusWithin={{ boxShadow: "outline" }}
        >
          Choose photo
          <input
            aria-label="Choose photo"
            style={{ position: "absolute", width: 1, height: 1, opacity: 0 }}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={(e) => {
              const selected = e.target.files?.[0];
              e.target.value = "";
              if (!selected) return;
              if (selected.size > 20 * 1024 * 1024) {
                setError("Choose a photo under 20 MB.");
                return;
              }
              setError("");
              setFile(selected);
            }}
          />
        </Button>
        {(file || user.avatar_url) && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              if (file) setFile(undefined);
              else setRemove(!remove);
              setError("");
            }}
          >
            {file ? "Cancel crop" : remove ? "Undo" : "Remove photo"}
          </Button>
        )}
      </HStack>
      <FormLabel htmlFor="nickname" m={0}>
        Display name
      </FormLabel>
      <Input
        id="nickname"
        maxLength={40}
        value={name}
        placeholder={user.first_name || "Singer"}
        onChange={(e) => setName(e.target.value)}
      />
      <Text fontSize="sm">
        Your name and picture appear with your requests. Leave the name blank to
        use your sign-in name.
      </Text>
      {error && <Text role="alert">{error}</Text>}
      <Button
        colorScheme="blue"
        isLoading={busy}
        isDisabled={
          (!!file && !image) ||
          (!image && !remove && name.trim() === (user.display_name || ""))
        }
        onClick={save}
      >
        Save profile
      </Button>
    </Stack>
  );
}
