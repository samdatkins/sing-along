import { act, create, ReactTestRenderer } from "react-test-renderer";
import { useTimeDisplay } from "./useTimeDisplay";

let display: ReturnType<typeof useTimeDisplay>;
let root: ReactTestRenderer;

function Host() {
  display = useTimeDisplay();
  return null;
}

afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
});

it("remembers the countdown-only and fully hidden layouts", () => {
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: storage.get.bind(storage),
    setItem: storage.set.bind(storage),
  });
  act(() => {
    root = create(<Host />);
  });
  expect(display.visible).toEqual(["clock", "totals", "countdown"]);
  for (const selection of [["countdown"], []]) {
    act(() => display.update(selection));
    act(() => root.unmount());
    act(() => {
      root = create(<Host />);
    });
    expect(display.visible).toEqual(selection);
  }
});

it("allows changes even when browser storage is unavailable", () => {
  vi.stubGlobal("localStorage", undefined);
  act(() => {
    root = create(<Host />);
  });
  act(() => display.update(["clock"]));
  expect(display.visible).toEqual(["clock"]);
});
