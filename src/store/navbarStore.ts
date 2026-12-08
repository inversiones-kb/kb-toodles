import { create } from "zustand";

export const useNavbarStore = create<{
  isCollapsed: boolean;
  setIsCollapsed: (isCollapsed: boolean) => void;
  /** The phone's side menu, also opened from the chat's own header. */
  menuOpen: boolean;
  setMenuOpen: (menuOpen: boolean) => void;
}>((set) => ({
  isCollapsed: false,
  setIsCollapsed: (isCollapsed) => set({ isCollapsed }),
  menuOpen: false,
  setMenuOpen: (menuOpen) => set({ menuOpen }),
}));
