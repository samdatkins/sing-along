import { SongbookDetails, SongbookListItem } from "../models";

export function isSongbookActive(
  songbook: SongbookListItem | SongbookDetails | undefined
): boolean {
  return !!songbook?.is_active;
}
