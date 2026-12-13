import axios from "axios";
import { getAllSongbooks, getRecommendations } from "./songs";

it("skips recommendations outside a session and uses the session detail route once joined", async () => {
  const get = vi.spyOn(axios, "get").mockResolvedValue({ data: [] });
  try {
    await getRecommendations();
    await getRecommendations("");
    expect(get).not.toHaveBeenCalled();

    await getRecommendations("SING");
    expect(get).toHaveBeenCalledExactlyOnceWith("/api/recommendations/SING/");
  } finally {
    get.mockRestore();
  }
});

it("loads history beyond the first 100 songbooks using DRF offsets", async () => {
  const page = Array.from({ length: 100 }, (_, id) => ({ id }));
  const get = vi
    .spyOn(axios, "get")
    .mockResolvedValueOnce({ data: { next: "?offset=100", results: page } })
    .mockResolvedValueOnce({ data: { next: null, results: [{ id: 100 }] } });
  try {
    expect(await getAllSongbooks()).toEqual([...page, { id: 100 }]);
    expect(get).toHaveBeenLastCalledWith("/api/songbooks/", {
      params: { offset: 100 },
    });
  } finally {
    get.mockRestore();
  }
});
