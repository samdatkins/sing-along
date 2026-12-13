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

it("remembers hiding and restoring session totals", () => {
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: storage.get.bind(storage),
    setItem: storage.set.bind(storage),
  });
  act(() => {
    root = create(<Host />);
  });
  expect(display.showTotals).toBe(true);
  for (const visible of [false, true]) {
    act(() => display.toggleTotals());
    act(() => root.unmount());
    act(() => {
      root = create(<Host />);
    });
    expect(display.showTotals).toBe(visible);
  }
});

it("allows changes even when browser storage is unavailable", () => {
  vi.stubGlobal("localStorage", undefined);
  act(() => {
    root = create(<Host />);
  });
  act(() => display.toggleTotals());
  expect(display.showTotals).toBe(false);
});
