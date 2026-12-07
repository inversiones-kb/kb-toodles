"use client";

import { Input } from "@heroui/react";
import { IconSearch } from "@tabler/icons-react";
import { useEffect, useState } from "react";

/**
 * Owns its own text, so typing never re-renders the table; the page is told only after a pause
 * (or when the box is cleared).
 */
export default function SearchBox({ onSearch }: { onSearch: (value: string) => void }) {
  const [text, setText] = useState("");
  useEffect(() => {
    const t = setTimeout(() => onSearch(text), 200);
    return () => clearTimeout(t);
    // onSearch only sets state in the parent: its identity doesn't matter.
  }, [text]);
  return (
    <Input
      aria-label="Buscar producto"
      className="max-sm:col-span-2"
      // 16px: iOS Safari zooms the page when focusing smaller text.
      classNames={{ input: "max-sm:text-base" }}
      placeholder="Buscar por nombre o código"
      startContent={<IconSearch size={16} />}
      value={text}
      onValueChange={setText}
      isClearable
    />
  );
}
