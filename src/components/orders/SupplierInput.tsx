"use client";

import { authFetch } from "@/lib/auth-fetch";
import { supplierKey, uniqueSuppliers } from "@/utils/orders.utils";
import { Autocomplete, AutocompleteItem } from "@heroui/react";
import { ComponentProps, useEffect, useState } from "react";

/**
 * The order's supplier, suggesting the ones already used so the same one isn't written two ways.
 * Keeps its own text while she types; the order and the Proveedores list get it on leaving the field.
 */
export default function SupplierInput({
  value, onCommit, placeholder = "Proveedor", ...props
}: Pick<ComponentProps<typeof Autocomplete>, "className" | "inputProps" | "placeholder"> & { value: string; onCommit: (name: string) => void }) {
  const [text, setText] = useState(value);
  const [names, setNames] = useState<string[]>([]);

  useEffect(() => {
    authFetch("/api/suppliers")
      .then((r) => r.json())
      .then((d) => d.success && setNames(d.names))
      .catch(() => {});
  }, []);

  const commit = (raw: string) => {
    const typed = raw.trim();
    const name = names.find((n) => supplierKey(n) === supplierKey(typed)) ?? typed;
    setText(name);
    if (name === value) return;
    onCommit(name);
    if (name.length < 2) return;
    setNames((n) => uniqueSuppliers([...n, name]));
    // Only feeds the suggestions: the order is saved either way.
    authFetch("/api/suppliers", { method: "POST", body: JSON.stringify({ name }) }).catch(() => {});
  };

  return (
    <Autocomplete
      {...props}
      aria-label="Proveedor"
      placeholder={placeholder}
      size="sm"
      variant="flat"
      allowsCustomValue
      isClearable={false}
      menuTrigger="focus"
      defaultItems={names.map((name) => ({ name }))}
      inputValue={text}
      onInputChange={setText}
      onSelectionChange={(key) => key != null && commit(String(key))}
      onBlur={() => commit(text)}
    >
      {(item) => <AutocompleteItem key={(item as { name: string }).name}>{(item as { name: string }).name}</AutocompleteItem>}
    </Autocomplete>
  );
}
