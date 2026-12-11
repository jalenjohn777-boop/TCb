import { create } from "zustand";

const STORAGE_KEY = "tcb:agents-column-open:v1";

function readOpen(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) !== "0";
  } catch {
    return true;
  }
}

interface AgentsColumnState {
  /** What the user chose. It starts open. */
  readonly open: boolean;
  /** Whether the chat has room for the column beside it. */
  readonly fits: boolean;
  readonly setOpen: (open: boolean) => void;
  readonly setFits: (fits: boolean) => void;
}

/** TCb: whether the agents column stands beside the chat. */
export const useAgentsColumnStore = create<AgentsColumnState>((set) => ({
  open: readOpen(),
  fits: false,
  setOpen: (open) => {
    set({ open });
    try {
      window.localStorage.setItem(STORAGE_KEY, open ? "1" : "0");
    } catch {
      // Without storage the choice lasts until the window closes.
    }
  },
  setFits: (fits) => set({ fits }),
}));

export const selectAgentsColumnVisible = (state: AgentsColumnState) => state.open && state.fits;
