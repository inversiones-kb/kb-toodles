"use client";

import { Button, useDisclosure } from "@heroui/react";
import { IconVideo } from "@tabler/icons-react";
import ShiftVideoModal from "./ShiftVideoModal";

// The button that opens the video of a shift's count (see ShiftVideoModal). The caller shows it only for shifts
// that can have one (shiftHasCamera).
export default function ShiftVideo({ balanceId }: { balanceId: string }) {
  const { isOpen, onOpen, onOpenChange } = useDisclosure();
  return (
    <>
      <Button variant="flat" startContent={<IconVideo size={18} />} onPress={onOpen}>
        Video del cierre
      </Button>
      <ShiftVideoModal balanceId={balanceId} isOpen={isOpen} onOpenChange={onOpenChange} />
    </>
  );
}
